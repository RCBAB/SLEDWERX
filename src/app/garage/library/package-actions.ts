"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { getBoard } from "@/lib/board/queries";
import { TEMPLATE_FORM_FIELDS, templateFrom } from "@/lib/packages/form";
import type { Choice, PreviewRow } from "@/lib/packages/plan";
import { toPreviewRow } from "@/lib/packages/plan";
import { libraryDefaults, previewSync, type SyncPreview } from "@/lib/packages/queries";
import { templateSummary, toTemplate, type TemplateSettings } from "@/lib/packages/settings";
import { packageNameSchema } from "@/lib/service/validation";
import { sledErrorMessage } from "@/lib/sleds/errors";
import { sledIdSchema } from "@/lib/sleds/validation";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsOf, formValues } from "@/lib/validation/auth";

// Package set-up, apply and synchronize (Migration 19). Everything runs as the
// signed-in user; the package functions check ownership of the package and of
// every snowmobile, and apply or synchronize in one transaction.

export type PackageActionState = {
  error?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string | undefined>;
  ok?: boolean;
  message?: string;
  savedAt?: number;
  /** After changing settings: packages (or the defaults) whose snowmobile boards can now be reviewed in Synchronize. */
  review?: { packageId: string; name: string; isLibrary: boolean }[];
};

type DbError = { code?: string; message?: string } | null;

async function signedIn() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fgarage%2Flibrary");
  return user;
}

const isId = (v: unknown): v is string => sledIdSchema.safeParse(v).success;

/** The package functions' own messages are written for people; anything else is mapped. */
function packageError(error: DbError, what = "package"): string {
  const message = error?.message ?? "";
  if (["PT409", "22023", "42501", "23514", "23505", "P0001"].includes(error?.code ?? "") && /^[A-Z][^\n]{3,200}[.!]$/.test(message)) {
    return message;
  }
  return sledErrorMessage(error, what);
}

// ---------------------------------------------------------------------------
// Template settings: one task, or several at once
// ---------------------------------------------------------------------------
export async function savePackageSettings(_prev: PackageActionState, formData: FormData): Promise<PackageActionState> {
  await signedIn();
  const raw = formValues(formData, TEMPLATE_FORM_FIELDS);
  let items: { id: string; version: number; taskId?: string }[] = [];
  try {
    items = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    items = [];
  }
  items = items.filter((i) => isId(i?.id) && Number.isInteger(i?.version));
  if (!items.length) return { error: "Choose at least one task.", values: raw };

  const parsed = templateFrom(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };

  const supabase = await createClient();
  let saved = 0;
  for (const item of items) {
    const { data, error } = await supabase
      .from("maintenance_package_tasks")
      .update({ ...parsed.data, version: item.version })
      .eq("id", item.id)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      refresh();
      const reason = error?.code === "PT409" ? "it was changed somewhere else. Reload and try again." : packageError(error ?? { code: "42501" }, "package task");
      return {
        error: saved ? `Saved ${saved} of ${items.length}; the next one wasn't saved: ${reason}` : reason.replace(/^it /, "This task "),
        values: raw,
      };
    }
    saved++;
  }
  refresh();
  return {
    ok: true,
    savedAt: Date.now(),
    message: saved === 1 ? "Settings saved." : `Settings saved for ${saved} tasks.`,
    review: await boardsToReview(items.map((i) => i.taskId).filter(isId)),
  };
}

/**
 * Packages (and the defaults) with snowmobile boards linked for these tasks:
 * after a change they may be out of date, and are reviewed in Synchronize.
 * Boards never change without that preview.
 */
async function boardsToReview(taskIds: string[]): Promise<PackageActionState["review"]> {
  if (!taskIds.length) return [];
  const supabase = await createClient();
  const { data: plans } = await supabase
    .from("maintenance_plans")
    .select("source_package_id")
    .in("task_id", taskIds)
    .not("source_package_id", "is", null)
    .is("deleted_at", null);
  const ids = [...new Set((plans ?? []).map((p) => p.source_package_id).filter(isId))];
  if (!ids.length) return [];
  const { data: packages } = await supabase.from("maintenance_packages").select("id, name, is_library").in("id", ids).is("deleted_at", null);
  return (packages ?? [])
    .map((k) => ({ packageId: k.id, name: k.name, isLibrary: k.is_library }))
    .sort((a, b) => Number(b.isLibrary) - Number(a.isLibrary) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Package items back to the task defaults (Migration 24)
// ---------------------------------------------------------------------------
export async function applyDefaultsToPackageTasks(items: { id: string; version: number; taskId: string }[]): Promise<PackageActionState> {
  const user = await signedIn();
  const chosen = items.filter((i) => isId(i?.id) && isId(i?.taskId) && Number.isInteger(i?.version));
  if (!chosen.length) return { error: "Choose at least one task." };
  const defaults = await libraryDefaults(user.id);
  const supabase = await createClient();
  let saved = 0;
  for (const item of chosen) {
    const settings = defaults.get(item.taskId)?.settings;
    if (!settings) continue;
    const { data, error } = await supabase
      .from("maintenance_package_tasks")
      .update({ ...settings, version: item.version })
      .eq("id", item.id)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      refresh();
      const reason = error?.code === "PT409" ? "it was changed somewhere else. Reload and try again." : packageError(error ?? { code: "42501" }, "package task");
      return { error: saved ? `Updated ${saved} of ${chosen.length}; the next one wasn't: ${reason}` : reason.replace(/^it /, "This task ") };
    }
    saved++;
  }
  refresh();
  return {
    ok: true,
    savedAt: Date.now(),
    message: saved === 1 ? "Now uses the task defaults." : `${saved} tasks now use the task defaults.`,
    review: await boardsToReview(chosen.map((i) => i.taskId)),
  };
}

// ---------------------------------------------------------------------------
// Copy package settings into the task defaults (Migration 24)
// ---------------------------------------------------------------------------
export async function copyPackageToLibrary(packageId: string, packageTaskIds: string[], taskIds: string[]): Promise<PackageActionState> {
  await signedIn();
  if (!isId(packageId)) return { error: "This package could not be found." };
  const ids = packageTaskIds.filter(isId);
  if (!ids.length) return { error: "Choose at least one task." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_package_to_library", { p_package_id: packageId, p_package_task_ids: ids });
  if (error || !data?.[0]) return { error: packageError(error) };
  const r = data[0];
  refresh();
  const parts = [r.updated ? `${r.updated} updated` : null, r.unchanged ? `${r.unchanged} already the same` : null].filter(Boolean);
  return { ok: true, savedAt: Date.now(), message: `Copied: ${parts.join(" · ") || "nothing to change"}.`, review: await boardsToReview(taskIds.filter(isId)) };
}

// ---------------------------------------------------------------------------
// Duplicate a package (with every task's settings and order)
// ---------------------------------------------------------------------------
export async function duplicatePackage(_prev: PackageActionState, formData: FormData): Promise<PackageActionState> {
  await signedIn();
  const packageId = formData.get("packageId");
  const parsed = packageNameSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  if (!isId(packageId)) return { error: "This package could not be found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_maintenance_package", { p_package_id: packageId, p_name: parsed.data.name });
  if (error || !data) return { fieldErrors: { name: [packageError(error)] } };
  redirect(`/garage/library/packages/${data}?duplicated=1`);
}

// ---------------------------------------------------------------------------
// Copy configured board items into the package
// ---------------------------------------------------------------------------
export type BoardItemForCopy = { planId: string; taskId: string; taskName: string; summary: string; settings: TemplateSettings };

export async function boardItemsForCopy(sledId: string): Promise<{ items: BoardItemForCopy[] } | { error: string }> {
  await signedIn();
  if (!isId(sledId)) return { error: "Snowmobile not found." };
  try {
    const rows = await getBoard(sledId);
    return {
      items: rows.map((r) => {
        const settings = toTemplate({
            tracks: r.tracking?.tracks ?? "replacement",
            interval_mi: r.intervalMi,
            interval_hours: r.intervalHours,
            interval_days: r.intervalDays,
            season_due_month: r.seasonMonth,
            season_due_day: r.seasonDay,
            season_kind: r.tracking?.seasonKind ?? null,
            replace_as_needed: r.tracking?.replaceAsNeeded ?? false,
            inspect_interval_mi: r.tracking?.inspect.intervalMi ?? null,
            inspect_interval_hours: r.tracking?.inspect.intervalHours ?? null,
            inspect_interval_days: r.tracking?.inspect.intervalDays ?? null,
            inspect_season_month: r.tracking?.inspect.seasonMonth ?? null,
            inspect_season_day: r.tracking?.inspect.seasonDay ?? null,
            inspect_season_kind: r.tracking?.inspect.seasonKind ?? null,
            inspect_each_reading: r.tracking?.inspect.eachReading ?? false,
          });
        return { planId: r.planId, taskId: r.taskId, taskName: r.taskName, summary: templateSummary(settings), settings };
      }),
    };
  } catch {
    return { error: "Could not load that board." };
  }
}

export async function copyBoardToPackage(packageId: string, sledId: string, planIds: string[], taskIds: string[] = []): Promise<PackageActionState> {
  await signedIn();
  if (!isId(packageId) || !isId(sledId)) return { error: "This package could not be found." };
  const ids = planIds.filter(isId);
  if (!ids.length) return { error: "Choose at least one task." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_board_to_package", { p_package_id: packageId, p_sled_id: sledId, p_plan_ids: ids });
  if (error || !data?.[0]) return { error: packageError(error) };
  const r = data[0];
  refresh();
  const parts = [
    r.added ? `${r.added} added` : null,
    r.updated ? `${r.updated} updated` : null,
    r.unchanged ? `${r.unchanged} already the same` : null,
    r.skipped ? `${r.skipped} skipped (snowmobile-only tasks can't be in a package)` : null,
  ].filter(Boolean);
  return {
    ok: true,
    savedAt: Date.now(),
    message: `Copied: ${parts.join(" · ") || "nothing to change"}.`,
    review: await boardsToReview(taskIds.filter(isId)),
  };
}

// ---------------------------------------------------------------------------
// Apply: preview, then the chosen outcomes in one transaction
// ---------------------------------------------------------------------------
export type ApplyResult = { sledId: string; added: number; updated: number; restored: number; skipped: number };
export type RunResult = { results: ApplyResult[] } | { error: string; stale?: boolean };

export async function previewApply(
  packageId: string,
  sledIds: string[],
  packageTaskIds: string[] | null,
): Promise<{ rows: PreviewRow[] } | { error: string }> {
  await signedIn();
  if (!isId(packageId)) return { error: "This package could not be found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("preview_package_application", {
    p_package_id: packageId,
    p_sled_ids: sledIds.filter(isId),
    ...(packageTaskIds ? { p_package_task_ids: packageTaskIds.filter(isId) } : {}),
  });
  if (error) return { error: packageError(error) };
  return { rows: (data ?? []).map((r) => toPreviewRow(r as unknown as Record<string, unknown>)) };
}

async function run(fn: "apply_maintenance_package" | "sync_maintenance_package", packageId: string, choices: Choice[]): Promise<RunResult> {
  await signedIn();
  if (!isId(packageId)) return { error: "This package could not be found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, { p_package_id: packageId, p_choices: choices });
  if (error) return { error: packageError(error), stale: error.code === "PT409" };
  refresh();
  return {
    results: (data ?? []).map((r) => ({ sledId: r.sled_id, added: r.added, updated: r.updated, restored: r.restored, skipped: r.skipped })),
  };
}

export async function applyPackage(packageId: string, choices: Choice[]): Promise<RunResult> {
  return run("apply_maintenance_package", packageId, choices);
}

// ---------------------------------------------------------------------------
// Synchronize
// ---------------------------------------------------------------------------
export async function previewPackageSync(packageId: string, sledIds: string[]): Promise<SyncPreview | { error: string }> {
  await signedIn();
  if (!isId(packageId)) return { error: "This package could not be found." };
  try {
    return await previewSync(packageId, sledIds.filter(isId));
  } catch (e) {
    return { error: packageError(e as DbError) };
  }
}

export async function syncPackage(packageId: string, choices: Choice[]): Promise<RunResult> {
  return run("sync_maintenance_package", packageId, choices);
}
