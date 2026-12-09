import { CONDITIONS, normalizePartNumber, type PartCondition, type PartGroup } from "./types";

/**
 * CSV bulk import (D9): a small CSV reader (no new library), validation of
 * every row, and the plan shown before anything is saved: which rows add
 * stock to an existing part, which create parts, likely duplicates and the
 * locations that will be created. Saving is all or nothing (import_parts).
 */

export const MAX_IMPORT_ROWS = 500;

/** Columns, with the header names each accepts (any case, spaces, - or _). */
export const IMPORT_COLUMNS = {
  name: ["name", "partname", "part", "description"],
  partNumber: ["partnumber", "number", "pn", "partno", "sku"],
  manufacturer: ["manufacturer", "brand", "make"],
  category: ["category", "type"],
  condition: ["condition"],
  unitPrice: ["unitprice", "price", "cost", "unitcost"],
  minQuantity: ["minquantity", "minimum", "minqty", "min", "reorderat", "restockat"],
  quantity: ["quantity", "qty", "onhand", "count", "stock"],
  location: ["location", "storagelocation", "storage", "bin", "shelf"],
  notes: ["notes", "note", "comments"],
} as const;

export type ImportField = keyof typeof IMPORT_COLUMNS;

export const IMPORT_TEMPLATE =
  "name,part_number,manufacturer,category,condition,unit_price,min_quantity,quantity,location,notes\n" +
  "Drive belt,417300383,Ski-Doo,Drive,new,129.99,1,2,Shelf A,\n" +
  "Spark plug,BR9ECS,NGK,Engine,new,8.50,4,8,Parts drawer,\n";

/**
 * Reads CSV text into rows of cells (RFC 4180: quoted cells may hold commas,
 * line breaks and doubled quotes). Accepts a byte-order mark, CRLF or LF, and
 * a tab- or semicolon-separated file when its first line has no commas.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes(",") ? "," : firstLine.includes("\t") ? "\t" : firstLine.includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // Blank lines aren't rows.
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// "Part #" reads as "part number".
const headerKey = (h: string) => h.toLowerCase().replace(/#/g, "number").replace(/[\s_\-.()]+/g, "");

/** Which column holds each field; unknown headers are ignored (and reported). */
export function mapHeader(header: string[]): { columns: Partial<Record<ImportField, number>>; ignored: string[] } {
  const columns: Partial<Record<ImportField, number>> = {};
  const ignored: string[] = [];
  header.forEach((h, index) => {
    const key = headerKey(h);
    const field = (Object.keys(IMPORT_COLUMNS) as ImportField[]).find((f) => (IMPORT_COLUMNS[f] as readonly string[]).includes(key));
    if (field && columns[field] === undefined) columns[field] = index;
    else if (h.trim()) ignored.push(h.trim());
  });
  return { columns, ignored };
}

/** One validated row, as import_parts takes it. */
export type ImportRow = {
  /** Line in the file (the header is line 1). */
  line: number;
  name: string;
  partNumber: string;
  manufacturer: string;
  category: string;
  condition: PartCondition | null;
  unitPrice: number | null;
  minQuantity: number | null;
  quantity: number;
  location: string;
  notes: string;
  errors: string[];
};

function amount(value: string, label: string, errors: string[], { money = false } = {}): number | null {
  const text = value.trim().replace(money ? /[$,\s]/g : /[,\s]/g, "");
  if (!text) return null;
  const n = Number(text);
  if (!Number.isFinite(n)) {
    errors.push(`${label} isn't a number.`);
    return null;
  }
  if (n < 0) {
    errors.push(`${label} can't be negative.`);
    return null;
  }
  if (n >= 100_000_000) {
    errors.push(`${label} is too large.`);
    return null;
  }
  return Math.round(n * 100) / 100;
}

function text(value: string, max: number, label: string, errors: string[]): string {
  const t = value.trim();
  if (t.length > max) errors.push(`${label} is longer than ${max} characters.`);
  return t;
}

export type ReadImport = { rows: ImportRow[]; error: string | null; ignored: string[] };

/** Reads and validates a whole file. Nothing here touches the database. */
export function readImport(csv: string): ReadImport {
  const cells = parseCsv(csv);
  if (!cells.length) return { rows: [], error: "The file is empty.", ignored: [] };
  const { columns, ignored } = mapHeader(cells[0]);
  if (columns.name === undefined) {
    return { rows: [], error: "The first line must be a header with at least a “name” column. Download the template to see the columns.", ignored };
  }
  const body = cells.slice(1);
  if (!body.length) return { rows: [], error: "The file has a header but no parts.", ignored };
  if (body.length > MAX_IMPORT_ROWS) return { rows: [], error: `An import can have at most ${MAX_IMPORT_ROWS} parts. Split the file and import it in parts.`, ignored };

  const rows = body.map((r, i) => {
    const get = (f: ImportField) => (columns[f] === undefined ? "" : (r[columns[f]!] ?? ""));
    const errors: string[] = [];
    const name = text(get("name"), 200, "Name", errors);
    if (!name) errors.push("Name is required.");
    const conditionText = get("condition").trim().toLowerCase();
    const condition = conditionText === "" ? null : (CONDITIONS as readonly string[]).includes(conditionText) ? (conditionText as PartCondition) : null;
    if (conditionText && !condition) errors.push("Condition must be new, used or rebuilt (or blank).");
    const quantity = amount(get("quantity"), "Quantity", errors) ?? 0;
    return {
      line: i + 2,
      name,
      partNumber: text(get("partNumber"), 120, "Part number", errors),
      manufacturer: text(get("manufacturer"), 120, "Manufacturer", errors),
      category: text(get("category"), 80, "Category", errors),
      condition,
      unitPrice: amount(get("unitPrice"), "Unit price", errors, { money: true }),
      minQuantity: amount(get("minQuantity"), "Minimum quantity", errors),
      quantity,
      location: text(get("location"), 80, "Location", errors),
      notes: text(get("notes"), 4000, "Notes", errors),
      errors,
    };
  });
  return { rows, error: null, ignored };
}

/** What happens to a row: stock added to an existing part, or a new part. */
export type ImportAction =
  | { kind: "add"; partId: string; partName: string }
  /** A condition the card doesn't have yet, grouped under it (as Quick Add and Detailed Entry offer). */
  | { kind: "group"; groupId: string; partName: string }
  | { kind: "new" }
  /** The number is on a card without this condition: the person chooses group or separate. */
  | { kind: "choose" };

/** Per line: create a separate part, or group a new condition under the matching card. */
export type ImportChoice = "new" | "group";

export type PlannedRow = ImportRow & {
  /** The inventory card with this part number, if any. */
  match: { groupId: string; name: string; recordId: string | null; condition: PartCondition | null } | null;
  /** An earlier row in this file with the same part number (shown as a likely duplicate). */
  sameAsLine: number | null;
  action: ImportAction;
};

export type ImportPlan = { rows: PlannedRow[]; newLocations: string[]; valid: boolean };

/**
 * The plan for valid rows against the current inventory. A part number that
 * is already in the inventory adds stock to that card's record of the same
 * condition (or, if chosen, creates a separate part). When the card has no
 * record of that condition, nothing is assumed: the person chooses to group
 * the condition under that card or to create a separate part, as Quick Add
 * and Detailed Entry offer. Rows without a matching number are new parts;
 * nothing is grouped by name.
 */
export function planImport(
  rows: ImportRow[],
  groups: PartGroup[],
  locationNames: string[],
  choices: Record<number, ImportChoice> = {},
): ImportPlan {
  const byNumber = new Map<string, PartGroup>();
  for (const g of groups) {
    for (const member of g.members) {
      for (const n of member.numbers) {
        const key = normalizePartNumber(n.number);
        if (key && !byNumber.has(key)) byNumber.set(key, g);
      }
    }
  }
  const seen = new Map<string, number>();
  const planned = rows.map((row): PlannedRow => {
    const key = normalizePartNumber(row.partNumber);
    const group = key ? byNumber.get(key) : undefined;
    const record = group?.members.find((m) => (m.condition ?? null) === row.condition) ?? null;
    const sameAsLine = key ? (seen.get(key) ?? null) : null;
    if (key && !seen.has(key)) seen.set(key, row.line);
    const match = group ? { groupId: group.id, name: group.name, recordId: record?.id ?? null, condition: row.condition } : null;
    const choice = choices[row.line];
    let action: ImportAction = { kind: "new" };
    if (match && group) {
      if (choice === "new") action = { kind: "new" };
      else if (match.recordId) action = { kind: "add", partId: match.recordId, partName: group.name };
      else if (choice === "group") action = { kind: "group", groupId: group.id, partName: group.name };
      else action = { kind: "choose" };
    }
    return { ...row, match, sameAsLine, action };
  });
  const known = new Set(locationNames.map((n) => n.trim().toLowerCase()));
  const newLocations: string[] = [];
  for (const row of planned) {
    const name = row.location.trim();
    if (name && !known.has(name.toLowerCase())) {
      known.add(name.toLowerCase());
      newLocations.push(name);
    }
  }
  return {
    rows: planned,
    newLocations,
    valid: planned.length > 0 && planned.every((r) => !r.errors.length && r.action.kind !== "choose"),
  };
}

/**
 * The rows for the import: existing records get stock and location only; a
 * grouped condition names its card and condition (the server creates that
 * condition record first, as Add Stock does); new parts carry every field.
 */
export function importPayload(plan: ImportPlan) {
  return plan.rows.map((r) => {
    if (r.action.kind === "add") return { part_id: r.action.partId, name: r.name, quantity: String(r.quantity), location: r.location };
    if (r.action.kind === "group")
      return {
        group_id: r.action.groupId,
        name: r.name,
        condition: r.condition ?? "",
        unit_price: r.unitPrice == null ? "" : String(r.unitPrice),
        quantity: String(r.quantity),
        location: r.location,
      };
    return {
      name: r.name,
      part_number: r.partNumber,
      manufacturer: r.manufacturer,
      category: r.category,
      condition: r.condition ?? "",
      unit_price: r.unitPrice == null ? "" : String(r.unitPrice),
      min_quantity: r.minQuantity == null ? "" : String(r.minQuantity),
      quantity: String(r.quantity),
      location: r.location,
      notes: r.notes,
    };
  });
}
