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

export type PackageItemSettings = { packageName: string; taskId: string; settings: TemplateSettings };

/**
 * Changing these tasks' defaults: packages whose items use the current
 * defaults (they follow the change) and packages with their own settings for
 * them (never changed). Names are listed once, in order.
 */
export function packageImpact(
  items: PackageItemSettings[],
  defaults: Map<string, TemplateSettings>,
  taskIds: string[],
): { follow: string[]; own: string[] } {
  const follow = new Set<string>();
  const own = new Set<string>();
  for (const item of items) {
    if (!taskIds.includes(item.taskId)) continue;
    const current = defaults.get(item.taskId);
    if (current && sameTemplate(item.settings, current)) follow.add(item.packageName);
    else own.add(item.packageName);
  }
  return { follow: [...follow].sort(), own: [...own].sort() };
}

/** A package item next to the task defaults: "defaults" (same), "own" (different), or null when the task has no defaults. */
export function defaultsTag(settings: TemplateSettings, defaults: TemplateSettings | undefined): "defaults" | "own" | null {
  if (!defaults || !isConfigured(defaults)) return null;
  return sameTemplate(settings, defaults) ? "defaults" : "own";
}
