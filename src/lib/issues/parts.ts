import type { PartCondition } from "@/lib/parts/types";

/**
 * Parts Needed on an issue (Migration 20, Stage 2). Lines belong to the
 * issue's sled: everyone the sled is shared with sees them. Availability and
 * the shopping list come from the owner's private inventory, so only the
 * owner sees them.
 */

/** Where a matching part is in stock. */
export type NeededSource = {
  partId: string;
  name: string;
  condition: PartCondition | null;
  locationId: string;
  location: string;
  quantity: number;
};

export type NeededStatus = "sufficient" | "partial" | "out";

export type NeededPart = {
  id: string;
  version: number;
  name: string;
  partNumber: string | null;
  quantity: number;
  note: string | null;
  partId: string | null;
  createdBy: string | null;
  /** Owner only: live stock of matching parts (by linked part or part number). */
  availability: { status: NeededStatus; onHand: number; sources: NeededSource[] } | null;
  /** Owner only: an open shopping list item for this line. */
  onList: { status: "need_to_order" | "ordered" | "received"; quantity: number } | null;
};

export type IssueParts = { lines: NeededPart[]; owner: boolean };

export const NEEDED_STATUS_LABEL: Record<NeededStatus, string> = {
  sufficient: "In stock",
  partial: "Not enough",
  out: "Out of stock",
};

/** How many are missing (0 when there's enough). */
export function shortageOf(line: Pick<NeededPart, "quantity" | "availability">): number {
  if (!line.availability) return 0;
  return Math.max(0, Math.round((line.quantity - line.availability.onHand) * 100) / 100);
}

/**
 * The suggested place to take a line's parts from: the first source that
 * holds the whole quantity (sources are New first, fullest first), else the
 * fullest one. Null without stock.
 */
export function defaultSource(line: Pick<NeededPart, "quantity" | "availability">): NeededSource | null {
  const sources = (line.availability?.sources ?? []).filter((s) => s.quantity > 0);
  if (!sources.length) return null;
  return sources.find((s) => s.quantity >= line.quantity) ?? sources.reduce((a, b) => (b.quantity > a.quantity ? b : a));
}

/** The same line on the shopping list: same part, else same number, else same name. */
export function sameShoppingLine(
  line: { partId: string | null; partNumber: string | null; name: string },
  item: { part_id: string | null; normalized_number: string | null; name: string },
  normalize: (n: string) => string,
): boolean {
  if (line.partId && item.part_id === line.partId) return true;
  const number = line.partNumber ? normalize(line.partNumber) : "";
  if (number) return item.normalized_number === number;
  return item.name.trim().toLowerCase() === line.name.trim().toLowerCase();
}
