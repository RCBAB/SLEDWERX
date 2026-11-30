/**
 * Suspension setup management (development plan item 4, Migration 15): the
 * small decisions the screens make, kept here so they can be tested on their
 * own. The database enforces every rule; these only choose what to show.
 */

import { configName, equipmentMismatch, type Equipment, type SuspensionRevision, type SuspensionSetting } from "./types";

/** What a deleted setup holds, for Recently Deleted ("Trails 1–6 · whole setup"). */
export function setupDetail(trails: { config_number: number | null; is_draft: boolean }[]): string {
  const numbers = trails.flatMap((t) => (t.is_draft || t.config_number === null ? [] : [t.config_number])).sort((a, b) => a - b);
  const draft = trails.some((t) => t.is_draft);
  const parts: string[] = [];
  if (numbers.length === 1) parts.push(configName(numbers[0]));
  else if (numbers.length > 1) parts.push(`${numbers.length} Trails (${numbers[0]}–${numbers[numbers.length - 1]})`);
  if (draft) parts.push(numbers.length ? "and an initial setup draft" : "Initial setup draft");
  return parts.length ? `${parts.join(" ")} · whole setup` : "Whole setup";
}

/** The display name of a deleted setup: the hidden Quick Tune setup is just "Suspension setup". */
export function setupName(name: string): string {
  return name === "Trail" ? "Suspension setup" : `Setup “${name}”`;
}

/**
 * Deleting the active Trail: which Trails can become active instead (every
 * other Trail, newest first). The first one is preselected.
 */
export function replacementChoices(revisions: SuspensionRevision[], deleting: SuspensionRevision): SuspensionRevision[] {
  return revisions.filter((r) => r.id !== deleting.id).sort((a, b) => b.configNumber - a.configNumber);
}

/** The chosen replacement needs other skis or carbides than the ones installed (ask before switching). */
export function replacementNeedsEquipment(replacement: SuspensionRevision | undefined, installed: Equipment): boolean {
  return Boolean(replacement && equipmentMismatch(replacement.equipment, installed));
}

/** How much of the settings list the initial setup has filled in (blank settings are allowed). */
export function draftProgress(
  values: Record<string, { value: string | null } | undefined>,
  settings: Pick<SuspensionSetting, "id" | "inputMethods">[],
) {
  // Turns only settings take no value in the initial setup: they start counting turns from Trail 1.
  const valued = settings.filter((s) => s.inputMethods !== "turns");
  const filled = valued.filter((s) => {
    const v = values[s.id]?.value;
    return v != null && v.trim() !== "";
  }).length;
  return { filled, total: valued.length, blank: valued.length - filled, turnsOnly: settings.length - valued.length };
}

/** What deleting the whole setup removes (to Recently Deleted) and keeps, for the confirmation. */
export function setupDeletionSummary(revisions: SuspensionRevision[], settings: unknown[]) {
  return {
    trails: revisions.length,
    evaluations: revisions.reduce((n, r) => n + r.feedback.length, 0),
    photos: revisions.reduce((n, r) => n + r.measurementPhotos.length, 0),
    settings: settings.length,
  };
}
