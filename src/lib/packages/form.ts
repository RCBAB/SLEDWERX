import { z } from "zod";

import { planFrom } from "@/lib/board/validation";

import { templateFromPlan, type TemplateSettings } from "./settings";

/** The board form's schedule fields (starting points and pause are not part of a template). */
export const TEMPLATE_FORM_FIELDS = [
  "intervalMi",
  "intervalHours",
  "intervalEvery",
  "intervalUnit",
  "seasonal",
  "seasonMonth",
  "seasonDay",
  "tracks",
  "replaceAsNeeded",
  "seasonKind",
  "inspectMi",
  "inspectHours",
  "inspectEvery",
  "inspectUnit",
  "inspectSeasonal",
  "inspectSeasonKind",
  "inspectSeasonMonth",
  "inspectSeasonDay",
  "inspectEachReading",
] as const;

/**
 * A package task's settings from the board's schedule form: the same parsing
 * and validation as a Maintenance Board item (planFrom), without starting
 * points, so packages and boards always offer the same options.
 */
export function templateFrom(
  raw: Record<string, string | undefined>,
): { success: true; data: TemplateSettings } | { success: false; error: z.ZodError } {
  const parsed = planFrom({ ...raw, paused: undefined, replaceStart: "unknown", inspectStart: "unknown" });
  if (!parsed.success) return parsed;
  return { success: true, data: templateFromPlan(parsed.data) };
}
