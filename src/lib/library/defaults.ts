import { isConfigured, sameTemplate, type TemplateSettings } from "@/lib/packages/settings";

/**
 * Task defaults (Item 7g, Migration 24): pure helpers for copying settings
 * into the defaults and for showing which packages follow a change.
 */

/** Copying settings into a task's defaults: what would happen. */
export type CopyStatus = "no_defaults" | "same" | "different" | "not_in_library";

export function copyStatus(current: TemplateSettings | undefined, incoming: TemplateSettings): CopyStatus {
  if (!current) return "not_in_library";
  if (sameTemplate(current, incoming)) return "same";
  return isConfigured(current) ? "different" : "no_defaults";
}

/** Selected at first: tasks without defaults. Tasks with other defaults are kept unless chosen. */
export const preselectCopy = (status: CopyStatus) => status === "no_defaults";
/** Can be chosen: anything that would change. */
export const canCopy = (status: CopyStatus) => status === "no_defaults" || status === "different";

export type PackageItemSettings = { packageName: string; taskId: string; taskName: string; settings: TemplateSettings };
/** One package item: which package, which task. */
export type ImpactItem = { packageName: string; taskName: string };

/**
 * Changing these tasks' defaults, item by item: package items that use the
 * current defaults (they follow the change) and package items with their own
 * settings (never changed). Sorted by package, then task.
 */
export function packageImpact(
  items: PackageItemSettings[],
  defaults: Map<string, TemplateSettings>,
  taskIds: string[],
): { follow: ImpactItem[]; own: ImpactItem[] } {
  const follow: ImpactItem[] = [];
  const own: ImpactItem[] = [];
  for (const item of items) {
    if (!taskIds.includes(item.taskId)) continue;
    const current = defaults.get(item.taskId);
    (current && sameTemplate(item.settings, current) ? follow : own).push({ packageName: item.packageName, taskName: item.taskName });
  }
  const order = (a: ImpactItem, b: ImpactItem) =>
    a.packageName.localeCompare(b.packageName) || a.taskName.localeCompare(b.taskName);
  return { follow: follow.sort(order), own: own.sort(order) };
}

/** A package item next to the task defaults: "defaults" (same), "own" (different), or null when the task has no defaults. */
export function defaultsTag(settings: TemplateSettings, defaults: TemplateSettings | undefined): "defaults" | "own" | null {
  if (!defaults || !isConfigured(defaults)) return null;
  return sameTemplate(settings, defaults) ? "defaults" : "own";
}
