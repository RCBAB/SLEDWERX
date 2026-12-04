import "server-only";

import { listSleds } from "@/lib/sleds/queries";
import { sledName } from "@/lib/sleds/format";
import { createClient } from "@/lib/supabase/server";

import { toLinkedRow, toPreviewRow, type LinkedRow, type PreviewRow } from "./plan";
import { TEMPLATE_KEYS, toTemplate, type TemplateSettings } from "./settings";

// Every query runs as the signed-in user: row-level security and the package
// functions' own ownership checks decide what is visible.

export type PackageTask = {
  id: string;
  taskId: string;
  name: string;
  position: number;
  version: number;
  settings: TemplateSettings;
  settingsUpdatedAt: string | null;
};
export type PackageDetail = { id: string; name: string; version: number; tasks: PackageTask[] };
export type OwnedSled = { id: string; name: string; odometer: number | null; engineHours: number | null };

/** One package with its tasks (in order) and their template settings. */
export async function getPackage(userId: string, packageId: string): Promise<PackageDetail | null> {
  const supabase = await createClient();
  const { data: pkg } = await supabase
    .from("maintenance_packages")
    .select("id, name, version")
    .eq("id", packageId)
    .eq("owner_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!pkg) return null;
  const [items, tasks] = await Promise.all([
    supabase
      .from("maintenance_package_tasks")
      .select(`id, task_id, position, version, created_at, settings_updated_at, ${TEMPLATE_KEYS.join(", ")}`)
      .eq("package_id", packageId)
      .is("deleted_at", null)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase.from("maintenance_tasks").select("id, name").eq("owner_id", userId).is("deleted_at", null),
  ]);
  if (items.error || tasks.error) throw new Error("Could not load this package.");
  const taskName = new Map((tasks.data ?? []).map((t) => [t.id, t.name]));
  const rows = (items.data ?? []) as unknown as (Record<string, unknown> & {
    id: string;
    task_id: string;
    position: number;
    version: number;
    settings_updated_at: string | null;
  })[];
  return {
    ...pkg,
    tasks: rows
      .filter((i) => taskName.has(i.task_id))
      .map((i) => ({
        id: i.id,
        taskId: i.task_id,
        name: taskName.get(i.task_id)!,
        position: i.position,
        version: i.version,
        settings: toTemplate(i),
        settingsUpdatedAt: i.settings_updated_at,
      })),
  };
}

/** The user's own snowmobiles (packages apply only to those), with current meters. */
export async function ownedSleds(userId: string): Promise<OwnedSled[]> {
  return (await listSleds())
    .filter((s) => s.ownerId === userId)
    .map((s) => ({
      id: s.id,
      name: sledName(s),
      odometer: s.meters.odometer?.value ?? null,
      engineHours: s.meters.engineHours?.value ?? null,
    }));
}

export type SyncPreview = { linked: LinkedRow[]; additions: PreviewRow[] };

/** preview_package_sync, split into linked board items and package tasks not yet on a board. */
export async function previewSync(packageId: string, sledIds: string[] | null): Promise<SyncPreview> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("preview_package_sync", {
    p_package_id: packageId,
    ...(sledIds ? { p_sled_ids: sledIds } : {}),
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return {
    linked: rows.filter((r) => r.kind === "linked").map(toLinkedRow),
    additions: rows.filter((r) => r.kind === "addition").map(toPreviewRow),
  };
}

/** "Used on N snowmobiles · M out of date" for the package page. */
export async function packageUsage(packageId: string): Promise<{ sleds: string[]; outOfDate: number; additions: number }> {
  try {
    const { linked, additions } = await previewSync(packageId, null);
    return {
      sleds: [...new Set(linked.map((r) => r.sledId))],
      outOfDate: linked.filter((r) => r.status === "out_of_date").length,
      additions: additions.filter((r) => r.outcome !== "on_board").length,
    };
  } catch {
    return { sleds: [], outOfDate: 0, additions: 0 };
  }
}

export type PackageLink = {
  planId: string;
  packageId: string | null;
  packageName: string | null;
  syncedAt: string | null;
  customized: boolean;
  outOfDate: boolean | null;
  status: "in_package" | "not_in_package" | "package_removed" | null;
};

/** Each board item's package source and sync state (task details). Empty before Migration 19. */
export async function packageLinks(sledId: string): Promise<Record<string, PackageLink>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("package_link_status", { p_sled_id: sledId });
  if (error || !data) return {};
  return Object.fromEntries(
    data.map((r) => [
      r.plan_id,
      {
        planId: r.plan_id,
        packageId: r.package_id,
        packageName: r.package_name,
        syncedAt: r.synced_at,
        customized: Boolean(r.customized),
        outOfDate: r.out_of_date,
        status: (r.link_status as PackageLink["status"]) ?? null,
      },
    ]),
  );
}
