import { daysToInterval, seasonLabel } from "@/lib/board/describe";
import { checkScheduleSummary, replaceScheduleSummary } from "@/lib/board/tracking";
import type { BoardRow, SeasonKind, TrackingMode } from "@/lib/board/types";
import type { PlanValues } from "@/lib/board/validation";

/**
 * A package task's template settings (Migration 19): the board's schedule
 * columns, without starting points, pause or notes. The same shape as
 * maintenance_plans.source_settings and the preview functions' *_settings.
 */
export type TemplateSettings = {
  tracks: TrackingMode;
  interval_mi: number | null;
  interval_hours: number | null;
  interval_days: number | null;
  season_due_month: number | null;
  season_due_day: number | null;
  season_kind: SeasonKind | null;
  replace_as_needed: boolean;
  inspect_interval_mi: number | null;
  inspect_interval_hours: number | null;
  inspect_interval_days: number | null;
  inspect_season_month: number | null;
  inspect_season_day: number | null;
  inspect_season_kind: SeasonKind | null;
  inspect_each_reading: boolean;
};

export const TEMPLATE_KEYS = [
  "tracks",
  "interval_mi",
  "interval_hours",
  "interval_days",
  "season_due_month",
  "season_due_day",
  "season_kind",
  "replace_as_needed",
  "inspect_interval_mi",
  "inspect_interval_hours",
  "inspect_interval_days",
  "inspect_season_month",
  "inspect_season_day",
  "inspect_season_kind",
  "inspect_each_reading",
] as const satisfies readonly (keyof TemplateSettings)[];

export const EMPTY_TEMPLATE: TemplateSettings = {
  tracks: "replacement",
  interval_mi: null,
  interval_hours: null,
  interval_days: null,
  season_due_month: null,
  season_due_day: null,
  season_kind: null,
  replace_as_needed: false,
  inspect_interval_mi: null,
  inspect_interval_hours: null,
  inspect_interval_days: null,
  inspect_season_month: null,
  inspect_season_day: null,
  inspect_season_kind: null,
  inspect_each_reading: false,
};

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const season = (v: unknown): SeasonKind | null => (v === "season" || v === "preseason" || v === "postseason" ? v : null);

/** Template settings from a database row or a jsonb value (numbers may arrive as strings). */
export function toTemplate(raw: Record<string, unknown> | null | undefined): TemplateSettings {
  const r = raw ?? {};
  return {
    tracks: r.tracks === "inspection" || r.tracks === "both" ? r.tracks : "replacement",
    interval_mi: num(r.interval_mi),
    interval_hours: num(r.interval_hours),
    interval_days: num(r.interval_days),
    season_due_month: num(r.season_due_month),
    season_due_day: num(r.season_due_day),
    season_kind: season(r.season_kind),
    replace_as_needed: Boolean(r.replace_as_needed),
    inspect_interval_mi: num(r.inspect_interval_mi),
    inspect_interval_hours: num(r.inspect_interval_hours),
    inspect_interval_days: num(r.inspect_interval_days),
    inspect_season_month: num(r.inspect_season_month),
    inspect_season_day: num(r.inspect_season_day),
    inspect_season_kind: season(r.inspect_season_kind),
    inspect_each_reading: Boolean(r.inspect_each_reading),
  };
}

/** The template part of a board form's planFrom() result (starting points, pause and notes dropped). */
export function templateFromPlan(plan: PlanValues): TemplateSettings {
  return toTemplate(Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, plan[k as keyof PlanValues]])));
}

export function sameTemplate(a: TemplateSettings, b: TemplateSettings): boolean {
  return TEMPLATE_KEYS.every((k) => a[k] === b[k]);
}

/** Settings that differ from a new task's (Migration 24: a task "has defaults"). */
export function isConfigured(s: TemplateSettings): boolean {
  return !sameTemplate(s, EMPTY_TEMPLATE);
}

export function isScheduled(s: TemplateSettings): boolean {
  return templateSummary(s) !== "Not scheduled";
}

/**
 * A board row carrying only these settings, so the board's own form
 * (ScheduleFields) and descriptions can be reused for package tasks.
 */
export function rowFromTemplate(s: TemplateSettings, name = ""): BoardRow {
  return {
    planId: "",
    taskId: "",
    taskName: name,
    intervalMi: s.interval_mi,
    intervalHours: s.interval_hours,
    intervalDays: s.interval_days,
    seasonMonth: s.season_due_month,
    seasonDay: s.season_due_day,
    paused: false,
    baselineOn: null,
    baselineMi: null,
    baselineHours: null,
    version: 1,
    lastDoneSource: null,
    lastDoneEntryId: null,
    lastDoneOn: null,
    lastDoneMi: null,
    lastDoneHours: null,
    mileageUnknown: false,
    hoursUnknown: false,
    dueOn: null,
    remainingMi: null,
    remainingHours: null,
    remainingDays: null,
    status: "unscheduled",
    tracking: {
      tracks: s.tracks,
      replaceAsNeeded: s.replace_as_needed,
      seasonKind: s.season_kind,
      replaceBaselineKind: null,
      replaceStatus: null,
      inspect: {
        intervalMi: s.inspect_interval_mi,
        intervalHours: s.inspect_interval_hours,
        intervalDays: s.inspect_interval_days,
        seasonMonth: s.inspect_season_month,
        seasonDay: s.inspect_season_day,
        seasonKind: s.inspect_season_kind,
        eachReading: s.inspect_each_reading,
        baselineOn: null,
        baselineMi: null,
        baselineHours: null,
        baselineKind: null,
      },
      inspectStatus: null,
      lastCheckedSource: null,
      lastCheckedOn: null,
      lastCheckedMi: null,
      lastCheckedHours: null,
      lastCheckOutcome: null,
      needsReplacement: false,
      inspectDueOn: null,
      inspectDueMi: null,
      inspectRemainingMi: null,
      inspectRemainingHours: null,
      inspectRemainingDays: null,
      inspectDueOnReading: false,
      itemRank: null,
      componentMi: null,
      componentSince: null,
    },
  };
}

/** "Replace every 2,500 mi or 12 months · Check: every mileage update", or "Not scheduled". */
export function templateSummary(s: TemplateSettings): string {
  const row = rowFromTemplate(s) as BoardRow & { tracking: NonNullable<BoardRow["tracking"]> };
  const replace = replaceScheduleSummary(row);
  const replaceText = replace === "Replace: not scheduled" ? null : replace.replace("Replace: ", "Replace ");
  const check = checkScheduleSummary(row);
  if (s.tracks === "replacement") return replaceText ?? "Not scheduled";
  if (s.tracks === "inspection") return check === "Check: not scheduled" ? "Not scheduled" : check;
  const parts = [check === "Check: not scheduled" ? null : check, replaceText].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not scheduled";
}

// ---------------------------------------------------------------------------
// Side-by-side comparison: only the settings that differ, in plain words.
// ---------------------------------------------------------------------------
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const TRACKS_TEXT: Record<TrackingMode, string> = {
  replacement: "Replacement only",
  inspection: "Inspection only",
  both: "Inspection and replacement",
};
const SEASON_TEXT: Record<SeasonKind, string> = { preseason: "Preseason", postseason: "Postseason", season: "Every season" };

function timeText(days: number | null): string {
  if (days == null) return "—";
  const { every, unit } = daysToInterval(days);
  return `${number.format(every)} ${every === 1 ? unit.slice(0, -1) : unit}`;
}

function seasonText(month: number | null, day: number | null, kind: SeasonKind | null): string {
  if (month == null || day == null) return "—";
  return `${SEASON_TEXT[kind ?? "season"]}, by ${seasonLabel(month, day)}`;
}

const miText = (v: number | null) => (v == null ? "—" : `${number.format(v)} mi`);
const hoursText = (v: number | null) => (v == null ? "—" : `${number.format(v)} hrs`);
const yesNo = (v: boolean) => (v ? "Yes" : "—");

type Line = { label: string; text: (s: TemplateSettings) => string; applies: (s: TemplateSettings) => boolean };
const replaces = (s: TemplateSettings) => s.tracks !== "inspection";
const inspects = (s: TemplateSettings) => s.tracks !== "replacement";
const scheduledReplace = (s: TemplateSettings) => replaces(s) && !(s.tracks === "both" && s.replace_as_needed);

const LINES: Line[] = [
  { label: "What's tracked", text: (s) => TRACKS_TEXT[s.tracks], applies: () => true },
  { label: "Check every (miles)", text: (s) => miText(s.inspect_interval_mi), applies: inspects },
  { label: "Check every (hours)", text: (s) => hoursText(s.inspect_interval_hours), applies: inspects },
  { label: "Check every (time)", text: (s) => timeText(s.inspect_interval_days), applies: inspects },
  {
    label: "Check once a season",
    text: (s) => seasonText(s.inspect_season_month, s.inspect_season_day, s.inspect_season_kind),
    applies: inspects,
  },
  { label: "Check every mileage update", text: (s) => yesNo(s.inspect_each_reading), applies: inspects },
  { label: "Replace as needed", text: (s) => yesNo(s.replace_as_needed), applies: (s) => s.tracks === "both" },
  { label: "Replace every (miles)", text: (s) => miText(s.interval_mi), applies: scheduledReplace },
  { label: "Replace every (hours)", text: (s) => hoursText(s.interval_hours), applies: scheduledReplace },
  { label: "Replace every (time)", text: (s) => timeText(s.interval_days), applies: scheduledReplace },
  {
    label: "Replace once a season",
    text: (s) => seasonText(s.season_due_month, s.season_due_day, s.season_kind),
    applies: scheduledReplace,
  },
];

export type SettingChange = { label: string; current: string; proposed: string };

/** The settings that would change, each as "current → proposed" text ("—" = not set). */
export function settingChanges(current: TemplateSettings, proposed: TemplateSettings): SettingChange[] {
  return LINES.flatMap((line) => {
    const a = line.applies(current) ? line.text(current) : "—";
    const b = line.applies(proposed) ? line.text(proposed) : "—";
    return a === b ? [] : [{ label: line.label, current: a, proposed: b }];
  });
}

