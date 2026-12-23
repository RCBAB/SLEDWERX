import { describe, expect, it } from "vitest";

import { activeFirst, checklistTitle, clean, formatDeparture, formatFinished, moveCategory, moveItem, progressOf, screenOrder, sectionsOf, type ChecklistItem } from "./types";

const cats = [
  { id: "tools", name: "Tools", position: 1 },
  { id: "gear", name: "Gear", position: 0 },
];
const item = (id: string, position: number, categoryId: string | null, checked = false): ChecklistItem => ({
  id, label: id, notes: null, categoryId, position, checked,
});
const items = [item("helmet", 0, "gear"), item("plugs", 1, "tools"), item("phone", 2, null), item("gloves", 3, "gear", true)];

describe("progressOf", () => {
  it("counts done items and the percentage", () => {
    expect(progressOf(items)).toEqual({ total: 4, done: 1, percent: 25, complete: false });
    expect(progressOf([])).toEqual({ total: 0, done: 0, percent: 0, complete: false });
    expect(progressOf([{ checked: true }]).complete).toBe(true);
  });
});

describe("sectionsOf", () => {
  it("lists uncategorised items first, then categories in order", () => {
    expect(sectionsOf(cats, items).map((s) => [s.category?.name ?? null, s.items.map((i) => i.id)])).toEqual([
      [null, ["phone"]],
      ["Gear", ["helmet", "gloves"]],
      ["Tools", ["plugs"]],
    ]);
  });
  it("treats items of a missing category as uncategorised and keeps empty categories", () => {
    const s = sectionsOf([{ id: "x", name: "Empty", position: 0 }], [item("a", 0, "gone")]);
    expect(s.map((x) => [x.category?.name ?? null, x.items.length])).toEqual([[null, 1], ["Empty", 0]]);
  });
});

describe("moving", () => {
  it("moves an item within its section and renumbers in screen order", () => {
    const moved = moveItem(cats, items, "gloves", -1);
    expect(screenOrder(cats, moved).map((i) => [i.id, i.position])).toEqual([["phone", 0], ["gloves", 1], ["helmet", 2], ["plugs", 3]]);
  });
  it("does nothing at the edge of a section", () => {
    expect(screenOrder(cats, moveItem(cats, items, "helmet", -1)).map((i) => i.id)).toEqual(["phone", "helmet", "gloves", "plugs"]);
  });
  it("moves categories", () => {
    expect(moveCategory(cats, "tools", -1).map((c) => [c.id, c.position])).toEqual([["tools", 0], ["gear", 1]]);
    expect(moveCategory(cats, "tools", 1).map((c) => c.id)).toEqual(["gear", "tools"]);
  });
});

describe("text", () => {
  it("names checklists sensibly", () => {
    expect(checklistTitle({ kind: "active", name: null, destination: "Tug Hill" })).toBe("Tug Hill");
    expect(checklistTitle({ kind: "active", name: null })).toBe("Trip checklist");
    expect(checklistTitle({ kind: "template", name: "Weekend" })).toBe("Weekend");
  });
  it("cleans optional text", () => {
    expect(clean("  a ")).toBe("a");
    expect(clean("   ")).toBeNull();
    expect(clean(undefined)).toBeNull();
  });
  it("formats the departure as a calendar date", () => {
    expect(formatDeparture("2027-01-15")).toBe("Fri, Jan 15, 2027");
  });
});

describe("finished checklists", () => {
  it("lists checklists in use first, then finished ones, each in their order", () => {
    const list = [
      { id: "a", finishedAt: "2026-12-20T10:00:00Z" },
      { id: "b", finishedAt: null },
      { id: "c", finishedAt: "2026-12-21T10:00:00Z" },
      { id: "d", finishedAt: null },
    ];
    expect(activeFirst(list).map((c) => c.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("says when a checklist was finished, with the year only when it differs", () => {
    const now = new Date("2026-12-28T12:00:00");
    expect(formatFinished("2026-12-27T15:00:00", now)).toBe("Finished Dec 27");
    expect(formatFinished("2025-02-03T15:00:00", now)).toBe("Finished Feb 3, 2025");
  });
});
