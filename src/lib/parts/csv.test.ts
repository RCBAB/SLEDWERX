import { describe, expect, it } from "vitest";

import { defaultSource, sameShoppingLine, shortageOf, type NeededPart } from "@/lib/issues/parts";
import { resolveDeductionsSchema } from "@/lib/issues/validation";

import { importPayload, mapHeader, parseCsv, planImport, readImport } from "./csv";
import { normalizePartNumber, type InventoryPart, type PartGroup } from "./types";

function record(overrides: Partial<InventoryPart>): InventoryPart {
  return {
    id: "p",
    name: "Part",
    manufacturer: null,
    category: null,
    condition: null,
    unitPrice: null,
    minQuantity: null,
    isUniversal: false,
    notes: null,
    version: 1,
    variantOf: null,
    onHand: 0,
    status: "out",
    primaryNumber: null,
    numbers: [],
    stock: [],
    sledIds: [],
    vehicleFits: [],
    photoUrl: null,
    ...overrides,
  };
}

const belt = record({ id: "belt-new", name: "Drive belt", condition: "new", numbers: [{ id: "n1", number: "417-300-383", kind: "primary", note: null }] });
const beltUsed = record({ id: "belt-used", name: "Drive belt", condition: "used", variantOf: "belt-new", numbers: belt.numbers });
const groups: PartGroup[] = [{ ...belt, members: [belt, beltUsed] }];

describe("CSV reader", () => {
  it("reads quoted cells with commas, quotes and line breaks, CRLF and a byte-order mark", () => {
    const rows = parseCsv('﻿name,notes\r\n"Belt, drive","He said ""new""\nsecond line"\r\n\r\nPlug,\n');
    expect(rows).toEqual([
      ["name", "notes"],
      ["Belt, drive", 'He said "new"\nsecond line'],
      ["Plug", ""],
    ]);
  });

  it("accepts tab- and semicolon-separated files", () => {
    expect(parseCsv("name\tqty\nBelt\t2")).toEqual([["name", "qty"], ["Belt", "2"]]);
    expect(parseCsv("name;qty\nBelt;2")).toEqual([["name", "qty"], ["Belt", "2"]]);
  });

  it("maps header names loosely and reports the others", () => {
    const { columns, ignored } = mapHeader(["Part Name", "Part #", "Qty", "Storage Location", "Colour"]);
    expect(columns).toMatchObject({ name: 0, partNumber: 1, quantity: 2, location: 3 });
    expect(ignored).toEqual(["Colour"]);
  });
});

describe("validating an import", () => {
  it("needs a name column and at least one row, and at most 500", () => {
    expect(readImport("").error).toMatch(/empty/);
    expect(readImport("qty\n2").error).toMatch(/name/);
    expect(readImport("name\n").error).toMatch(/no parts/);
    expect(readImport(`name\n${"Belt\n".repeat(501)}`).error).toMatch(/500/);
  });

  it("checks each row: name, condition, numbers and lengths", () => {
    const { rows } = readImport('name,condition,unit_price,quantity,min_quantity\n,used,"$1,299.50",2,\nPlug,mint,abc,-1,1.234\n');
    expect(rows[0]).toMatchObject({ line: 2, condition: "used", unitPrice: 1299.5, quantity: 2, minQuantity: null });
    expect(rows[0].errors).toEqual(["Name is required."]);
    expect(rows[1].errors).toEqual([
      "Condition must be new, used or rebuilt (or blank).",
      "Quantity can't be negative.",
      "Unit price isn't a number.",
    ]);
    expect(rows[1].minQuantity).toBe(1.23);
  });
});

describe("the import plan", () => {
  const csv = "name,part_number,condition,quantity,location\nDrive belt,417300383,used,1,Shelf A\nDrive belt,417 300 383,rebuilt,1,shelf a\nPlug,BR9ECS,,4,Drawer\nPlug 2,br9-ecs,,2,\n";

  it("adds stock to the card's record of the same condition; a missing condition waits for a choice", () => {
    const plan = planImport(readImport(csv).rows, groups, ["Shelf A"]);
    expect(plan.rows.map((r) => r.action)).toEqual([{ kind: "add", partId: "belt-used", partName: "Drive belt" }, { kind: "choose" }, { kind: "new" }, { kind: "new" }]);
    expect(plan.rows[1].match).toMatchObject({ groupId: "belt-new", recordId: null });
    expect(plan.valid).toBe(false);
  });

  it("groups a missing condition under the card, or creates a separate part, only when chosen", () => {
    const rows = readImport(csv).rows;
    const grouped = planImport(rows, groups, [], { 3: "group" });
    expect(grouped.rows[1].action).toEqual({ kind: "group", groupId: "belt-new", partName: "Drive belt" });
    expect(grouped.valid).toBe(true);
    expect(planImport(rows, groups, [], { 3: "new" }).rows[1].action).toEqual({ kind: "new" });
    // "group" means nothing without a matching card: unrelated parts are never grouped.
    expect(planImport(rows, groups, [], { 4: "group" }).rows[2].action).toEqual({ kind: "new" });
  });

  it("flags repeated numbers in the file and lists only new locations (ignoring case)", () => {
    const plan = planImport(readImport(csv).rows, groups, ["Shelf A"]);
    expect(plan.rows.map((r) => r.sameAsLine)).toEqual([null, 2, null, 4]);
    expect(plan.newLocations).toEqual(["Drawer"]);
  });

  it("can create a separate part instead, and is invalid with any row error", () => {
    const rows = readImport(csv).rows;
    expect(planImport(rows, groups, [], { 2: "new" }).rows[0].action).toEqual({ kind: "new" });
    expect(planImport(readImport("name\n\nBelt\n,").rows, groups, []).valid).toBe(true);
    expect(planImport(readImport('name,quantity\nBelt,x').rows, groups, []).valid).toBe(false);
  });

  it("sends existing parts as stock only, new parts with every field", () => {
    const payload = importPayload(planImport(readImport(csv).rows, groups, [], { 3: "group" }));
    expect(payload[0]).toEqual({ part_id: "belt-used", name: "Drive belt", quantity: "1", location: "Shelf A" });
    expect(payload[1]).toEqual({ group_id: "belt-new", name: "Drive belt", condition: "rebuilt", unit_price: "", quantity: "1", location: "shelf a" });
    expect(payload[2]).toMatchObject({ name: "Plug", part_number: "BR9ECS", condition: "", quantity: "4", unit_price: "" });
  });
});

describe("parts needed on an issue", () => {
  const line = (quantity: number, sources: { quantity: number; condition?: "new" | "used" }[]): NeededPart => ({
    id: "l",
    version: 1,
    name: "Belt",
    partNumber: "417300383",
    quantity,
    note: null,
    partId: null,
    createdBy: null,
    availability: {
      status: "partial",
      onHand: sources.reduce((s, x) => s + x.quantity, 0),
      sources: sources.map((s, i) => ({ partId: `p${i}`, name: "Belt", condition: s.condition ?? null, locationId: `l${i}`, location: `L${i}`, quantity: s.quantity })),
    },
    onList: null,
  });

  it("works out the shortage", () => {
    expect(shortageOf(line(3, [{ quantity: 1 }]))).toBe(2);
    expect(shortageOf(line(1, [{ quantity: 4 }]))).toBe(0);
    expect(shortageOf({ quantity: 2, availability: null })).toBe(0);
  });

  it("suggests the first place holding the whole quantity, else the fullest", () => {
    expect(defaultSource(line(2, [{ quantity: 1 }, { quantity: 3 }]))?.partId).toBe("p1");
    expect(defaultSource(line(5, [{ quantity: 1 }, { quantity: 3 }, { quantity: 2 }]))?.partId).toBe("p1");
    expect(defaultSource(line(1, []))).toBeNull();
  });

  it("matches a shopping list item by part, number, then name", () => {
    const n = normalizePartNumber;
    expect(sameShoppingLine({ partId: "a", partNumber: null, name: "x" }, { part_id: "a", normalized_number: null, name: "y" }, n)).toBe(true);
    expect(sameShoppingLine({ partId: null, partNumber: "417-300", name: "x" }, { part_id: null, normalized_number: "417300", name: "y" }, n)).toBe(true);
    expect(sameShoppingLine({ partId: null, partNumber: null, name: "Belt " }, { part_id: null, normalized_number: null, name: "belt" }, n)).toBe(true);
    expect(sameShoppingLine({ partId: null, partNumber: "1", name: "Belt" }, { part_id: null, normalized_number: null, name: "Belt" }, n)).toBe(false);
  });

  it("reads the deductions sent when resolving", () => {
    const id = "6f9c2a52-3c1e-4b8e-9a0f-2d1c3b4a5e6f";
    expect(resolveDeductionsSchema.parse("")).toEqual([]);
    expect(resolveDeductionsSchema.parse(JSON.stringify([{ partId: id, locationId: "", quantity: 1.234 }]))).toEqual([{ partId: id, locationId: undefined, quantity: 1.23 }]);
    expect(resolveDeductionsSchema.safeParse(JSON.stringify([{ partId: id, quantity: 0 }])).success).toBe(false);
    expect(resolveDeductionsSchema.safeParse("{not json").success).toBe(false);
  });
});
