import { describe, expect, it } from "vitest";

import {
  filterParts,
  formatQuantity,
  inventoryViewFrom,
  NO_FILTERS,
  normalizePartNumber,
  stockStatus,
  vehicleFitLabel,
  withInventoryView,
  type InventoryPart,
} from "./types";
import { partSchema, receiveSchema, stockChangeSchema, transferSchema } from "./validation";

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
