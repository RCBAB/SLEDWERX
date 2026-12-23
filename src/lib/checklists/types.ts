// Trip Checklist (Migrations 22 and 23): shapes and pure helpers shared by the
// server queries, the server actions and the checklist screens.

export type ChecklistKind = "template" | "active";

export type ChecklistSummary = {
  id: string;
  kind: ChecklistKind;
  name: string | null;
  destination: string | null;
  departsOn: string | null;
  sourceTemplateId: string | null;
  sourceTemplateName: string | null;
  total: number;
  done: number;
  createdAt: string;
  /** When an active checklist was finished; null while it is in use. */
  finishedAt: string | null;
};

export type ChecklistCategory = { id: string; name: string; position: number };

export type ChecklistItem = {
  id: string;
  label: string;
  notes: string | null;
  categoryId: string | null;
  position: number;
  checked: boolean;
};

export type ChecklistDetail = {
  id: string;
  kind: ChecklistKind;
  name: string | null;
  destination: string | null;
  departsOn: string | null;
  hideCompleted: boolean;
  finishedAt: string | null;
  sourceTemplateName: string | null;
  categories: ChecklistCategory[];
  items: ChecklistItem[];
};

export const LIMITS = { label: 200, notes: 1000, category: 80, name: 120, destination: 120 } as const;

/** "12 of 30", as numbers, and a whole percentage for the bar. */
export function progressOf(items: { checked: boolean }[]) {
  const total = items.length;
  const done = items.filter((i) => i.checked).length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
}

/** What a checklist is called on screen. */
export function checklistTitle(c: { kind: ChecklistKind; name: string | null; destination?: string | null }) {
  return c.name ?? (c.kind === "active" && c.destination ? c.destination : c.kind === "template" ? "Template" : "Trip checklist");
}

/** Sections in screen order: uncategorised items first, then each category. */
export type Section = { category: ChecklistCategory | null; items: ChecklistItem[] };

export function sectionsOf(categories: ChecklistCategory[], items: ChecklistItem[]): Section[] {
  const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;
  const sorted = [...items].sort(byPosition);
  const known = new Set(categories.map((c) => c.id));
  const loose = sorted.filter((i) => i.categoryId == null || !known.has(i.categoryId));
  const sections: Section[] = loose.length ? [{ category: null, items: loose }] : [];
  for (const category of [...categories].sort(byPosition)) {
    sections.push({ category, items: sorted.filter((i) => i.categoryId === category.id) });
  }
  return sections;
}

/** The checklist's items in screen order (section by section). */
export function screenOrder(categories: ChecklistCategory[], items: ChecklistItem[]) {
  return sectionsOf(categories, items).flatMap((s) => s.items);
}

/** Moves one id up (-1) or down (+1) in a list; unchanged at the ends. */
export function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/**
 * Moves an item within its section, then renumbers every item in screen
 * order, so positions always follow what the screen shows.
 */
export function moveItem(categories: ChecklistCategory[], items: ChecklistItem[], itemId: string, by: -1 | 1): ChecklistItem[] {
  const sections = sectionsOf(categories, items).map((s) => {
    const i = s.items.findIndex((x) => x.id === itemId);
    return i === -1 ? s.items : move(s.items, i, by);
  });
  return sections.flat().map((item, position) => ({ ...item, position }));
}

export function moveCategory(categories: ChecklistCategory[], categoryId: string, by: -1 | 1): ChecklistCategory[] {
  const sorted = [...categories].sort((a, b) => a.position - b.position);
  return move(sorted, sorted.findIndex((c) => c.id === categoryId), by).map((c, position) => ({ ...c, position }));
}

/** Trims text fields; empty optional text is null. */
export function clean(text: string | null | undefined) {
  const t = (text ?? "").trim();
  return t.length ? t : null;
}

/** "Sat, Jan 15, 2027" for a yyyy-mm-dd date, read as a calendar date. */
export function formatDeparture(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

/** Active checklists in use first, then finished ones; each group keeps its order (newest first). */
export function activeFirst<T extends { finishedAt: string | null }>(checklists: T[]): T[] {
  return [...checklists.filter((c) => !c.finishedAt), ...checklists.filter((c) => c.finishedAt)];
}

/** "Finished Dec 28" (with the year when it isn't this year). */
export function formatFinished(iso: string, now = new Date()) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === now.getFullYear();
  return `Finished ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })}`;
}
