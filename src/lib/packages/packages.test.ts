import { describe, expect, it } from "vitest";

import { planFrom } from "@/lib/board/validation";

import { TEMPLATE_FORM_FIELDS, templateFrom } from "./form";
import {
  actionsFor,
  choiceFor,
  countChoices,
  countsText,
  defaultAction,
  preselectSync,
  resolveStart,
  startError,
  startFor,
  toLinkedRow,
  toPreviewRow,
  type PreviewRow,
  type StartPlan,
} from "./plan";
import { EMPTY_TEMPLATE, settingChanges, templateFromPlan, templateSummary, toTemplate, type TemplateSettings } from "./settings";

const t = (s: Partial<TemplateSettings>): TemplateSettings => ({ ...EMPTY_TEMPLATE, ...s });

describe("template settings form", () => {
  it("parses field for field like the board form (planFrom), without starting points", () => {
    const raw = {
      tracks: "both",
      intervalMi: "2500",
      intervalEvery: "12",
      intervalUnit: "months",
      seasonal: "on",
      seasonKind: "preseason",
      seasonMonth: "12",
      seasonDay: "1",
      inspectMi: "500",
      inspectEachReading: "on",
      // Starting points are ignored for a template.
      baselineOn: "2025-01-01",
      baselineMi: "100",
    };
    const template = templateFrom(raw);
    const plan = planFrom(raw);
    expect(template.success && plan.success).toBe(true);
    if (!template.success || !plan.success) return;
    expect(template.data).toEqual(templateFromPlan(plan.data));
    expect(template.data).toMatchObject({
      tracks: "both",
      interval_mi: 2500,
      interval_days: 360,
      season_due_month: 12,
      season_due_day: 1,
      season_kind: "preseason",
      inspect_interval_mi: 500,
      inspect_each_reading: true,
    });
    expect(Object.keys(template.data)).not.toContain("last_done_on");
  });

  it("uses the board's validation messages", () => {
    const result = templateFrom({ intervalMi: "-3" });
    expect(result.success).toBe(false);
    const leap = templateFrom({ seasonal: "on", seasonMonth: "2", seasonDay: "30" });
    expect(leap.success).toBe(false);
  });

  it("only lists fields the board form has", () => {
    for (const field of TEMPLATE_FORM_FIELDS) expect(field).not.toMatch(/baseline|Start|paused/);
  });

  it("clears the schedule that isn't tracked", () => {
    const result = templateFrom({ tracks: "inspection", intervalMi: "1000", inspectEvery: "1", inspectUnit: "months" });
    expect(result.success && result.data).toMatchObject({ tracks: "inspection", interval_mi: null, inspect_interval_days: 30 });
  });
});

describe("summaries and comparisons", () => {
  it("describes settings in plain words", () => {
    expect(templateSummary(EMPTY_TEMPLATE)).toBe("Not scheduled");
    expect(templateSummary(t({ interval_mi: 2500, interval_days: 360 }))).toBe("Replace every 2,500 mi or 12 months");
    expect(templateSummary(t({ tracks: "inspection", inspect_each_reading: true }))).toBe("Check: every mileage update");
    expect(templateSummary(t({ tracks: "both", replace_as_needed: true, inspect_interval_days: 30 }))).toBe(
      "Check: every 1 month · Replace as needed",
    );
  });

  it("lists only the settings that would change", () => {
    const changes = settingChanges(t({ interval_mi: 2000 }), t({ interval_mi: 2500, interval_days: 365 }));
    expect(changes).toEqual([
      { label: "Replace every (miles)", current: "2,000 mi", proposed: "2,500 mi" },
      { label: "Replace every (time)", current: "—", proposed: "365 days" },
    ]);
    expect(settingChanges(t({ interval_mi: 10 }), t({ interval_mi: 10 }))).toEqual([]);
  });

  it("shows a change of what's tracked with the schedules that appear and disappear", () => {
    const changes = settingChanges(t({ interval_mi: 1000 }), t({ tracks: "inspection", inspect_interval_mi: 500 }));
    expect(changes.map((c) => c.label)).toEqual(["What's tracked", "Check every (miles)", "Replace every (miles)"]);
    expect(changes[2]).toEqual({ label: "Replace every (miles)", current: "1,000 mi", proposed: "—" });
  });

  it("reads jsonb settings with numbers as strings", () => {
    expect(toTemplate({ tracks: "both", interval_mi: "12.5", season_kind: "bogus" })).toMatchObject({
      tracks: "both",
      interval_mi: 12.5,
      season_kind: null,
    });
  });
});

describe("starting points", () => {
  const plan: StartPlan = {
    all: { kind: "tracking" },
    sleds: { s2: { kind: "unknown" } },
    tasks: { "s2:p1": { kind: "known", on: "2025-11-01", mi: "1200" } },
  };

  it("resolves per task, then per snowmobile, then the default", () => {
    expect(resolveStart(plan, "s1", "p1")).toEqual({ kind: "tracking" });
    expect(resolveStart(plan, "s2", "p2")).toEqual({ kind: "unknown" });
    expect(resolveStart(plan, "s2", "p1")).toEqual({ kind: "known", on: "2025-11-01", mi: "1200" });
  });

  it("starts tracking from today with each snowmobile's own meters; inspection follows", () => {
    const start = startFor({ kind: "tracking" }, { odometer: 3400, engineHours: null }, "2026-12-05");
    expect(start.replace).toEqual({ kind: "tracking", on: "2026-12-05", mi: 3400, hours: null });
    expect(start.inspect).toEqual(start.replace);
    expect(startFor({ kind: "known", on: "", mi: "10", hours: " " }, { odometer: 1, engineHours: 1 }, "2026-12-05").replace).toEqual({
      kind: "known",
      on: null,
      mi: 10,
      hours: null,
    });
    expect(startFor({ kind: "unknown" }, { odometer: 1, engineHours: 1 }, "x").replace.on).toBeNull();
  });

  it("refuses future dates and bad numbers", () => {
    expect(startError({ kind: "known", on: "2026-12-06" }, "2026-12-05")).toMatch(/future/);
    expect(startError({ kind: "known", mi: "abc" }, "2026-12-05")).toMatch(/miles/);
    expect(startError({ kind: "known", hours: "-1" }, "2026-12-05")).toMatch(/engine hours/);
    expect(startError({ kind: "known", on: "2026-12-05", mi: "0" }, "2026-12-05")).toBeNull();
    expect(startError({ kind: "tracking" }, "2026-12-05")).toBeNull();
  });
});

describe("preview choices", () => {
  const row = (over: Partial<PreviewRow>): PreviewRow =>
    toPreviewRow({
      sled_id: "s1",
      package_task_id: "pt1",
      task_id: "t1",
      task_name: "Oil",
      item_position: 0,
      item_version: 3,
      outcome: "new",
      proposed_settings: { interval_mi: 1000 },
      ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v])),
    });

  it("adds what's new and skips everything else by default", () => {
    expect(defaultAction("new")).toBe("add");
    expect(defaultAction("on_board")).toBe("skip");
    expect(defaultAction("same_name")).toBe("skip");
    expect(defaultAction("recently_deleted")).toBe("skip");
    expect(actionsFor("recently_deleted").map((a) => a.value)).toEqual(["skip", "restore_previous", "restore_package"]);
  });

  it("builds the request for each action with the versions from the preview", () => {
    const start = () => startFor({ kind: "tracking" }, { odometer: 5, engineHours: 2 }, "2026-12-05");
    expect(choiceFor(row({}), "add", start)).toEqual({
      sled_id: "s1",
      package_task_id: "pt1",
      item_version: 3,
      action: "add",
      start: start(),
    });
    const onBoard = toPreviewRow({ sled_id: "s1", package_task_id: "pt1", item_version: 3, outcome: "on_board", plan_id: "p9", plan_version: 7 });
    expect(choiceFor(onBoard, "update", start)).toMatchObject({ action: "update", plan_id: "p9", plan_version: 7, item_version: 3 });
    const deleted = toPreviewRow({ sled_id: "s1", package_task_id: "pt1", item_version: 3, outcome: "recently_deleted", deleted_plan_id: "d1", deleted_plan_version: 4 });
    expect(choiceFor(deleted, "restore_previous", start)).toMatchObject({ plan_id: "d1", plan_version: 4 });
    expect(choiceFor(deleted, "skip", start)).not.toHaveProperty("plan_id");
  });

  it("counts what will happen", () => {
    const counts = countChoices(["add", "add", "update", "sync", "restore_package", "skip"]);
    expect(counts).toEqual({ added: 2, updated: 2, restored: 1, skipped: 1 });
    expect(countsText(counts)).toBe("2 added · 2 updated · 1 restored · 1 skipped");
    expect(countsText(countChoices([]))).toBe("Nothing to do");
  });
});

describe("synchronize", () => {
  const linked = (over: Record<string, unknown>) =>
    toLinkedRow({ sled_id: "s1", plan_id: "p1", plan_version: 2, item_version: 5, current_settings: {}, status: "out_of_date", ...over });

  it("preselects out-of-date items unless changed on that snowmobile", () => {
    expect(preselectSync(linked({}))).toBe(true);
    expect(preselectSync(linked({ customized: true }))).toBe(false);
    expect(preselectSync(linked({ status: "in_sync" }))).toBe(false);
    expect(preselectSync(linked({ status: "not_in_package" }))).toBe(false);
  });
});
