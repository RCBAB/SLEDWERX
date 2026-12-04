import { toTemplate, type TemplateSettings } from "./settings";

/**
 * Applying and synchronizing a package: the choices sent to
 * apply_maintenance_package / sync_maintenance_package (Migration 19), the
 * starting point a new board item gets, and the defaults for each outcome.
 * Pure functions, shared by the client flow and the unit tests.
 */

export type StartKind = "tracking" | "known" | "unknown";
/** A starting point choice. `known` may carry a date, miles and hours (all optional). */
export type StartChoice = { kind: StartKind; on?: string; mi?: string; hours?: string };
/** The default for everything, then per snowmobile, then per task on a snowmobile. */
export type StartPlan = {
  all: StartChoice;
  sleds: Record<string, StartChoice | undefined>;
  tasks: Record<string, StartChoice | undefined>;
};
export type Meters = { odometer: number | null; engineHours: number | null };

export const taskKey = (sledId: string, packageTaskId: string) => `${sledId}:${packageTaskId}`;

/** The choice for one task on one snowmobile: per task, else per snowmobile, else the default. */
export function resolveStart(plan: StartPlan, sledId: string, packageTaskId: string): StartChoice {
  return plan.tasks[taskKey(sledId, packageTaskId)] ?? plan.sleds[sledId] ?? plan.all;
}

type DbStart = { kind: StartKind; on: string | null; mi: number | null; hours: number | null };

/**
 * The starting point stored with a new board item. Start tracking now: today
 * with that snowmobile's own current meters. The inspection starting point
 * follows the same choice, as in the board form.
 */
export function startFor(choice: StartChoice, meters: Meters, today: string): { replace: DbStart; inspect: DbStart } {
  const num = (v?: string) => (v == null || v.trim() === "" ? null : Number(v));
  const start: DbStart =
    choice.kind === "tracking"
      ? { kind: "tracking", on: today, mi: meters.odometer, hours: meters.engineHours }
      : choice.kind === "known"
        ? { kind: "known", on: choice.on?.trim() || null, mi: num(choice.mi), hours: num(choice.hours) }
        : { kind: "unknown", on: null, mi: null, hours: null };
  return { replace: start, inspect: start };
}

/** A problem with a known starting point, or null. */
export function startError(choice: StartChoice, today: string): string | null {
  if (choice.kind !== "known") return null;
  if (choice.on && today && choice.on > today) return "The starting date can't be in the future.";
  for (const [v, what] of [
    [choice.mi, "miles"],
    [choice.hours, "engine hours"],
  ] as const) {
    if (v != null && v.trim() !== "") {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return `Enter a number of ${what} (0 or more).`;
    }
  }
  return null;
}

export function startLabel(choice: StartChoice): string {
  if (choice.kind === "tracking") return "Start tracking now";
  if (choice.kind === "unknown") return "Unknown";
  const parts = [choice.on || null, choice.mi ? `${choice.mi} mi` : null, choice.hours ? `${choice.hours} hrs` : null].filter(Boolean);
  return parts.length ? `Known: ${parts.join(" · ")}` : "Known";
}

// ---------------------------------------------------------------------------
// Preview rows and choices
// ---------------------------------------------------------------------------
export type Outcome = "new" | "on_board" | "recently_deleted" | "same_name";
export type Action = "add" | "update" | "restore_previous" | "restore_package" | "skip" | "sync";

/** One row of preview_package_application (or an addition in preview_package_sync). */
export type PreviewRow = {
  sledId: string;
  packageTaskId: string;
  taskId: string;
  taskName: string;
  position: number;
  itemVersion: number;
  outcome: Outcome;
  proposed: TemplateSettings;
  planId: string | null;
  planVersion: number | null;
  planSettings: TemplateSettings | null;
  planFromPackageId: string | null;
  customized: boolean;
  deletedPlanId: string | null;
  deletedPlanVersion: number | null;
  deletedPlanSettings: TemplateSettings | null;
  deletedAt: string | null;
  sameNameTask: string | null;
  /** Synchronize only: added to the package since this snowmobile was last synchronized. */
  newlyAdded?: boolean;
};

/** Default choice per outcome: add what's new, skip everything else (approved decisions). */
export function defaultAction(outcome: Outcome): Action {
  return outcome === "new" ? "add" : "skip";
}

/** The choices offered for an outcome, in the order shown. */
export function actionsFor(outcome: Outcome): { value: Action; label: string }[] {
  switch (outcome) {
    case "new":
      return [
        { value: "add", label: "Add" },
        { value: "skip", label: "Skip" },
      ];
    case "on_board":
      return [
        { value: "skip", label: "Skip" },
        { value: "update", label: "Update settings" },
      ];
    case "same_name":
      return [
        { value: "skip", label: "Skip" },
        { value: "add", label: "Add anyway" },
      ];
    case "recently_deleted":
      return [
        { value: "skip", label: "Skip" },
        { value: "restore_previous", label: "Restore previous" },
        { value: "restore_package", label: "Restore with package" },
      ];
  }
}

export type Choice = {
  sled_id: string;
  package_task_id?: string;
  item_version?: number;
  action: Action;
  plan_id?: string;
  plan_version?: number;
  start?: ReturnType<typeof startFor>;
};

/** The request entry for one preview row and its chosen action. */
export function choiceFor(row: PreviewRow, action: Action, start: () => ReturnType<typeof startFor>): Choice {
  const base = { sled_id: row.sledId, package_task_id: row.packageTaskId, item_version: row.itemVersion, action };
  switch (action) {
    case "add":
      return { ...base, start: start() };
    case "update":
      return { ...base, plan_id: row.planId ?? undefined, plan_version: row.planVersion ?? undefined };
    case "restore_previous":
    case "restore_package":
      return { ...base, plan_id: row.deletedPlanId ?? undefined, plan_version: row.deletedPlanVersion ?? undefined };
    default:
      return base;
  }
}

export type Counts = { added: number; updated: number; restored: number; skipped: number };

/** What the chosen actions will do on one snowmobile (shown before confirming). */
export function countChoices(actions: Action[]): Counts {
  const counts: Counts = { added: 0, updated: 0, restored: 0, skipped: 0 };
  for (const a of actions) {
    if (a === "add") counts.added++;
    else if (a === "update" || a === "sync") counts.updated++;
    else if (a === "restore_previous" || a === "restore_package") counts.restored++;
    else counts.skipped++;
  }
  return counts;
}

export function countsText(c: Counts): string {
  const parts = [
    c.added ? `${c.added} added` : null,
    c.updated ? `${c.updated} updated` : null,
    c.restored ? `${c.restored} restored` : null,
    c.skipped ? `${c.skipped} skipped` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing to do";
}

/** Database row (preview_package_application or a sync addition) to PreviewRow. */
export function toPreviewRow(r: Record<string, unknown>): PreviewRow {
  const settingsOrNull = (v: unknown) => (v && typeof v === "object" ? toTemplate(v as Record<string, unknown>) : null);
  return {
    sledId: String(r.sled_id),
    packageTaskId: String(r.package_task_id),
    taskId: String(r.task_id),
    taskName: String(r.task_name ?? ""),
    position: Number(r.item_position ?? 0),
    itemVersion: Number(r.item_version),
    outcome: (r.outcome as Outcome) ?? "new",
    proposed: toTemplate(r.proposed_settings as Record<string, unknown>),
    planId: (r.plan_id as string) ?? null,
    planVersion: r.plan_version == null ? null : Number(r.plan_version),
    planSettings: settingsOrNull(r.plan_settings ?? r.current_settings),
    planFromPackageId: (r.plan_source_package_id as string) ?? null,
    customized: Boolean(r.plan_customized ?? r.customized),
    deletedPlanId: (r.deleted_plan_id as string) ?? null,
    deletedPlanVersion: r.deleted_plan_version == null ? null : Number(r.deleted_plan_version),
    deletedPlanSettings: settingsOrNull(r.deleted_plan_settings),
    deletedAt: (r.deleted_at as string) ?? null,
    sameNameTask: (r.same_name_task_name as string) ?? null,
    newlyAdded: r.newly_added == null ? undefined : Boolean(r.newly_added),
  };
}

// ---------------------------------------------------------------------------
// Synchronize: board items linked to the package
// ---------------------------------------------------------------------------
export type LinkedStatus = "in_sync" | "out_of_date" | "not_in_package";
export type LinkedRow = {
  sledId: string;
  packageTaskId: string | null;
  taskName: string;
  position: number;
  itemVersion: number | null;
  status: LinkedStatus;
  customized: boolean;
  planId: string;
  planVersion: number;
  current: TemplateSettings;
  applied: TemplateSettings | null;
  proposed: TemplateSettings | null;
  syncedAt: string | null;
};

export function toLinkedRow(r: Record<string, unknown>): LinkedRow {
  return {
    sledId: String(r.sled_id),
    packageTaskId: (r.package_task_id as string) ?? null,
    taskName: String(r.task_name ?? ""),
    position: Number(r.item_position ?? 0),
    itemVersion: r.item_version == null ? null : Number(r.item_version),
    status: (r.status as LinkedStatus) ?? "in_sync",
    customized: Boolean(r.customized),
    planId: String(r.plan_id),
    planVersion: Number(r.plan_version),
    current: toTemplate(r.current_settings as Record<string, unknown>),
    applied: r.applied_settings ? toTemplate(r.applied_settings as Record<string, unknown>) : null,
    proposed: r.proposed_settings ? toTemplate(r.proposed_settings as Record<string, unknown>) : null,
    syncedAt: (r.synced_at as string) ?? null,
  };
}

/** Out-of-date items are preselected unless they were changed on that snowmobile. */
export function preselectSync(row: LinkedRow): boolean {
  return row.status === "out_of_date" && !row.customized;
}

export function syncChoice(row: LinkedRow): Choice {
  return {
    sled_id: row.sledId,
    action: "sync",
    plan_id: row.planId,
    plan_version: row.planVersion,
    item_version: row.itemVersion ?? undefined,
  };
}
