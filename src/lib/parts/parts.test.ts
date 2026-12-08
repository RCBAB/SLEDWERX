import { describe, expect, it } from "vitest";

import {
  conditionBreakdown,
  filterParts,
  groupParts,
  orderStage,
  recommendedLocations,
  formatQuantity,
  inventoryViewFrom,
  NO_FILTERS,
  normalizePartNumber,
  stockStatus,
  vehicleFitLabel,
  withInventoryView,
  type InventoryPart,
} from "./types";
import { groupStockSchema, partSchema, receiveSchema, shoppingItemSchema, stockChangeSchema, transferSchema } from "./validation";

const KEY = "6f9c2a52-3c1e-4b8e-9a0f-2d1c3b4a5e6f";
const SLED = "0b7f3f1e-1111-4c2d-8e3f-123456789abc";
const LOC = "2c8a4b6d-2222-4e1f-9a0b-abcdefabcdef";

function part(overrides: Partial<InventoryPart>): InventoryPart {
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

describe("stock status", () => {
  it("is low at or below the minimum, and out at zero", () => {
    expect(stockStatus(0, 2)).toBe("out");
    expect(stockStatus(0, null)).toBe("out");
    expect(stockStatus(2, 2)).toBe("low");
    expect(stockStatus(1.5, 2)).toBe("low");
    expect(stockStatus(3, 2)).toBe("ok");
    expect(stockStatus(1, null)).toBe("ok");
  });
});

describe("formatting", () => {
  it("shows whole quantities without decimals", () => {
    expect(formatQuantity(4)).toBe("4");
    expect(formatQuantity(1.5)).toBe("1.5");
    expect(formatQuantity(0.25)).toBe("0.25");
    expect(formatQuantity(null)).toBe("0");
  });

  it("normalizes part numbers like the database (case, spaces, hyphens)", () => {
    expect(normalizePartNumber("0627-114 AB")).toBe("0627114ab");
  });

  it("labels Year/Make/Model ranges", () => {
    expect(vehicleFitLabel({ yearFrom: 2018, yearTo: 2022, make: "Ski-Doo", model: "Summit" })).toBe("2018–2022 Ski-Doo Summit");
    expect(vehicleFitLabel({ yearFrom: 2020, yearTo: 2020, make: "Polaris", model: null })).toBe("2020 Polaris");
    expect(vehicleFitLabel({ yearFrom: null, yearTo: null, make: "Arctic Cat", model: null })).toBe("Arctic Cat");
  });
});

describe("inventory view preference", () => {
  it("defaults to cards and keeps other Garage Mode settings", () => {
    expect(inventoryViewFrom(null)).toBe("cards");
    expect(inventoryViewFrom({ inventoryView: "bogus" })).toBe("cards");
    expect(inventoryViewFrom({ inventoryView: "compact" })).toBe("compact");
    expect(withInventoryView({ layout: "compact" }, "compact")).toEqual({ layout: "compact", inventoryView: "compact" });
  });
});

describe("search and filters", () => {
  const parts = [
    part({
      id: "belt",
      name: "Drive belt",
      manufacturer: "Gates",
      category: "Drivetrain",
      condition: "new",
      status: "low",
      numbers: [
        { id: "n1", number: "417300391", kind: "primary", note: null },
        { id: "n2", number: "G-22C4588", kind: "aftermarket", note: null },
      ],
      stock: [{ locationId: LOC, location: "Shelf A", quantity: 1 }],
      sledIds: [SLED],
    }),
    part({
      id: "plug",
      name: "Spark plug",
      manufacturer: "NGK",
      condition: "new",
      status: "ok",
      isUniversal: true,
      stock: [{ locationId: null, location: "Unassigned", quantity: 8 }],
    }),
    part({
      id: "carbide",
      name: "Carbides",
      condition: "used",
      vehicleFits: [{ id: "f", yearFrom: 2018, yearTo: 2022, make: "Ski-Doo", model: null }],
    }),
    part({ id: "bolt", name: "Bolt" }),
  ];
  const ids = (f: Partial<typeof NO_FILTERS>) => filterParts(parts, { ...NO_FILTERS, ...f }).map((p) => p.id);

  it("searches names and any part number, ignoring spaces and hyphens", () => {
    expect(ids({ query: "belt" })).toEqual(["belt"]);
    expect(ids({ query: "g22c" })).toEqual(["belt"]);
    expect(ids({ query: "4173 00" })).toEqual(["belt"]);
    expect(ids({ query: "ngk" })).toEqual(["plug"]);
  });

  it("filters by manufacturer, category, condition, status and location", () => {
    expect(ids({ manufacturer: "Gates" })).toEqual(["belt"]);
    expect(ids({ category: "Drivetrain" })).toEqual(["belt"]);
    expect(ids({ condition: "used" })).toEqual(["carbide"]);
    expect(ids({ status: "low" })).toEqual(["belt"]);
    expect(ids({ location: LOC })).toEqual(["belt"]);
    expect(ids({ location: "unassigned" })).toEqual(["plug"]);
  });

  it("filters by compatibility: a snowmobile (universal parts fit too), Y/M/M, universal, unassigned", () => {
    expect(ids({ fit: `sled:${SLED}` })).toEqual(["belt", "plug"]);
    expect(ids({ fit: "ymm:2018–2022 Ski-Doo" })).toEqual(["plug", "carbide"]);
    expect(ids({ fit: "universal" })).toEqual(["plug"]);
    expect(ids({ fit: "unassigned" })).toEqual(["bolt"]);
  });
});

describe("validation", () => {
  it("accepts Quick Add with a primary number and starting stock", () => {
    const parsed = partSchema.safeParse({
      idempotencyKey: KEY,
      name: " Drive belt ",
      numbers: JSON.stringify([{ number: "417300391", kind: "primary" }]),
      quantity: "2",
      locationId: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Drive belt");
      expect(parsed.data.quantity).toBe(2);
      expect(parsed.data.locationId).toBeUndefined();
      expect(parsed.data.allowDuplicate).toBe(false);
    }
  });

  it("refuses two primary numbers and backwards year ranges", () => {
    const two = partSchema.safeParse({
      idempotencyKey: KEY,
      name: "X",
      numbers: JSON.stringify([
        { number: "1", kind: "primary" },
        { number: "2", kind: "primary" },
      ]),
    });
    expect(two.success).toBe(false);
    const years = partSchema.safeParse({
      idempotencyKey: KEY,
      name: "X",
      vehicleFits: JSON.stringify([{ yearFrom: "2022", yearTo: "2018", make: "Polaris" }]),
    });
    expect(years.success).toBe(false);
  });

  it("checks stock changes: positive quantity and a reason that fits the change", () => {
    const base = { partId: KEY, idempotencyKey: KEY, occurredOn: "2026-01-02" };
    expect(stockChangeSchema.safeParse({ ...base, change: "add", quantity: "3", reason: "purchased" }).success).toBe(true);
    expect(stockChangeSchema.safeParse({ ...base, change: "remove", quantity: "1", reason: "damaged" }).success).toBe(true);
    expect(stockChangeSchema.safeParse({ ...base, change: "add", quantity: "1", reason: "damaged" }).success).toBe(false);
    expect(stockChangeSchema.safeParse({ ...base, change: "remove", quantity: "0", reason: "sold" }).success).toBe(false);
  });

  it("refuses a transfer to the same place", () => {
    const base = { partId: KEY, idempotencyKey: KEY, quantity: "1", occurredOn: "2026-01-02" };
    expect(transferSchema.safeParse({ ...base, fromLocationId: "", toLocationId: "" }).success).toBe(false);
    expect(transferSchema.safeParse({ ...base, fromLocationId: "", toLocationId: LOC }).success).toBe(true);
  });

  it("needs a part to receive into stock, but not when installed now", () => {
    const base = { itemId: KEY, version: "1", idempotencyKey: KEY, quantity: "1", occurredOn: "2026-01-02" };
    expect(receiveSchema.safeParse({ ...base, mode: "stock", target: "existing" }).success).toBe(false);
    expect(receiveSchema.safeParse({ ...base, mode: "stock", target: "new", newPartName: "Belt" }).success).toBe(true);
    expect(receiveSchema.safeParse({ ...base, mode: "installed" }).success).toBe(true);
  });
});

describe("condition groups", () => {
  const shelf = { locationId: LOC, location: "Shelf A", quantity: 2 };
  const bin = { locationId: "3d9b5c7e-3333-4f2a-8b1c-fedcbafedcba", location: "Bin 3", quantity: 1 };
  const parts = [
    part({ id: "belt", name: "Drive belt", condition: "new", onHand: 2, minQuantity: 2, stock: [shelf], numbers: [{ id: "n", number: "3211180", kind: "primary", note: null }] }),
    part({ id: "belt-used", name: "Drive belt", condition: "used", variantOf: "belt", onHand: 1, stock: [bin] }),
    // The same number on an unrelated part: not grouped.
    part({ id: "other", name: "Other belt", numbers: [{ id: "m", number: "321-1180", kind: "primary", note: null }] }),
  ];

  it("groups records only through variantOf, with totals", () => {
    const groups = groupParts(parts);
    expect(groups.map((g) => g.id)).toEqual(["belt", "other"]);
    const belt = groups[0];
    expect(belt.onHand).toBe(3);
    expect(belt.status).toBe("ok");
    expect(belt.members.map((m) => m.condition)).toEqual(["new", "used"]);
    expect(belt.stock.map((s) => [s.location, s.quantity])).toEqual([["Bin 3", 1], ["Shelf A", 2]]);
    expect(conditionBreakdown(belt).map((b) => b.label)).toEqual(["New", "Used"]);
  });

  it("filters by condition when any record has it (Cards and Compact use the same list)", () => {
    const groups = groupParts(parts);
    expect(filterParts(groups, { ...NO_FILTERS, condition: "used" }).map((g) => g.id)).toEqual(["belt"]);
    expect(filterParts(groups, { ...NO_FILTERS, condition: "rebuilt" })).toEqual([]);
    expect(filterParts(groups, { ...NO_FILTERS, condition: "unset" }).map((g) => g.id)).toEqual(["other"]);
    expect(filterParts(groups, { ...NO_FILTERS, location: bin.locationId }).map((g) => g.id)).toEqual(["belt"]);
  });

  it("recommends where that condition is stored, then the part's other places", () => {
    const records = [
      { condition: "new" as const, stock: [shelf] },
      { condition: "used" as const, stock: [bin] },
    ];
    expect(recommendedLocations(records, "used").map((l) => [l.location, l.quantity])).toEqual([["Bin 3", 1], ["Shelf A", 0]]);
    expect(recommendedLocations(records, "rebuilt").map((l) => l.location)).toEqual(["Shelf A", "Bin 3"]);
    expect(recommendedLocations([], "new")).toEqual([]);
  });

  it("validates adding stock by condition", () => {
    const base = { groupId: SLED, idempotencyKey: KEY, quantity: "1", reason: "purchased", occurredOn: "2026-01-01" };
    expect(groupStockSchema.safeParse({ ...base, condition: "used" }).success).toBe(true);
    expect(groupStockSchema.safeParse({ ...base, condition: "" }).data?.condition).toBe("");
    expect(groupStockSchema.safeParse({ ...base, condition: "broken" }).success).toBe(false);
    expect(groupStockSchema.safeParse({ ...base, condition: "new", reason: "sold" }).success).toBe(false);
  });
});

describe("shopping list for a snowmobile", () => {
  it("requires the snowmobile only when ordering for one", () => {
    const base = { name: "Carbides", quantity: "2" };
    expect(shoppingItemSchema.safeParse(base).data?.purpose).toBe("inventory");
    expect(shoppingItemSchema.safeParse({ ...base, purpose: "sled" }).success).toBe(false);
    expect(shoppingItemSchema.safeParse({ ...base, purpose: "sled", sledId: SLED }).success).toBe(true);
  });

  it("shows Need to order, On order and Received until installed; never cancelled", () => {
    const item = { quantity: 4, quantityReceived: 0, installedOn: null };
    expect(orderStage({ ...item, status: "need_to_order" })).toEqual({ stage: "need_to_order", quantity: 4 });
    expect(orderStage({ ...item, status: "ordered", quantityReceived: 1 })).toEqual({ stage: "on_order", quantity: 3 });
    expect(orderStage({ ...item, status: "received", quantityReceived: 4 })).toEqual({ stage: "awaiting_install", quantity: 4 });
    expect(orderStage({ ...item, status: "received", quantityReceived: 4, installedOn: "2026-01-02" })).toBeNull();
    expect(orderStage({ ...item, status: "cancelled" })).toBeNull();
  });
});
