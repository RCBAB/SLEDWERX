import { z } from "zod";

import { blankToUndefined, checkbox, optionalText, pastOrToday, requiredText, toNumber } from "@/lib/sleds/validation";

import { ADD_REASONS, CONDITIONS, NUMBER_KINDS, REMOVE_REASONS } from "./types";

const uuid = z.uuid({ error: "Unknown item." });
const optionalUuid = z.preprocess(blankToUndefined, uuid.optional());

/** A quantity as stored: more than 0, two decimals. */
export const quantity = z.preprocess(
  toNumber,
  z
    .number({ error: "Enter a quantity." })
    .refine(Number.isFinite, { error: "Enter a quantity." })
    .gt(0, { error: "Quantity must be more than 0." })
    .lt(100_000_000, { error: "Quantity is too large." })
    .transform((n) => Math.round(n * 100) / 100),
);

const optionalAmount = (label: string, max = 100_000_000) =>
  z.preprocess(
    toNumber,
    z
      .number({ error: `Enter a number for ${label}.` })
      .refine(Number.isFinite, { error: `Enter a number for ${label}.` })
      .min(0, { error: `${label} can't be negative.` })
      .lt(max, { error: `${label} is too large.` })
      .transform((n) => Math.round(n * 100) / 100)
      .optional(),
  );

const numberLine = z.object({
  number: requiredText(120, "Part number"),
  kind: z.enum(NUMBER_KINDS),
  note: optionalText(500, "Note"),
});

const year = z.preprocess(
  toNumber,
  z.number({ error: "Enter a year." }).int({ error: "Enter a year." }).min(1950, { error: "Enter a year from 1950." }).max(2100, { error: "Enter a year up to 2100." }).optional(),
);

const vehicleFit = z
  .object({
    yearFrom: year,
    yearTo: year,
    make: requiredText(60, "Make"),
    model: optionalText(80, "Model"),
  })
  .refine((f) => f.yearFrom == null || f.yearTo == null || f.yearFrom <= f.yearTo, {
    error: "The first year must come before the last.",
    path: ["yearTo"],
  });

/** JSON from a hidden form field. */
function jsonList<T extends z.ZodType>(item: T, label: string, max: number) {
  return z.preprocess(
    (value) => {
      if (value == null || value === "") return [];
      if (typeof value !== "string") return value;
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    },
    z.array(item, { error: `The ${label} could not be read.` }).max(max, { error: `At most ${max} ${label}.` }),
  );
}

export const partSchema = z
  .object({
    partId: optionalUuid,
    version: z.preprocess(blankToUndefined, z.preprocess(toNumber, z.number().int().positive()).optional()),
    idempotencyKey: z.uuid({ error: "Reload the page and try again." }),
    name: requiredText(200, "Name"),
    manufacturer: optionalText(120, "Manufacturer"),
    category: optionalText(80, "Category"),
    condition: z.preprocess(blankToUndefined, z.enum(CONDITIONS, { error: "Choose a condition." }).optional()),
    unitPrice: optionalAmount("Unit price"),
    minQuantity: optionalAmount("Minimum quantity"),
    isUniversal: checkbox,
    notes: optionalText(4000, "Notes"),
    numbers: jsonList(numberLine, "part numbers", 50),
    sledIds: jsonList(uuid, "snowmobiles", 100),
    vehicleFits: jsonList(vehicleFit, "Year/Make/Model records", 50),
    // New parts only: the starting stock.
    quantity: z.preprocess(blankToUndefined, quantity.optional()),
    locationId: optionalUuid,
    // Set after the duplicate-number warning: create a separate part anyway.
    allowDuplicate: checkbox,
    // Quick Add sends only the primary number (the rest of the form keeps what is stored).
    quick: checkbox,
    // Editing a part with condition records: each record's unit price.
    memberPrices: jsonList(z.object({ id: uuid, unitPrice: optionalAmount("Unit price") }), "condition prices", 4),
  })
  .superRefine((value, ctx) => {
    if (value.numbers.filter((n) => n.kind === "primary").length > 1) {
      ctx.addIssue({ code: "custom", path: ["numbers"], message: "A part has one primary part number." });
    }
  });
export type PartInput = z.infer<typeof partSchema>;

export const stockChangeSchema = z
  .object({
    partId: uuid,
    idempotencyKey: z.uuid({ error: "Reload the page and try again." }),
    change: z.enum(["add", "remove"]),
    quantity,
    locationId: optionalUuid,
    reason: z.enum([...ADD_REASONS, ...REMOVE_REASONS], { error: "Choose a reason." }),
    notes: optionalText(2000, "Notes"),
    occurredOn: pastOrToday,
  })
  .refine((v) => (v.change === "add" ? (ADD_REASONS as readonly string[]).includes(v.reason) : (REMOVE_REASONS as readonly string[]).includes(v.reason)), {
    error: "Choose a reason.",
    path: ["reason"],
  });

/** Add stock of a condition to a part (its condition record is created when needed). */
export const groupStockSchema = z.object({
  groupId: uuid,
  condition: z.preprocess((v) => v ?? "", z.enum(["", ...CONDITIONS], { error: "Choose a condition." })),
  idempotencyKey: z.uuid({ error: "Reload the page and try again." }),
  quantity,
  locationId: optionalUuid,
  reason: z.enum(ADD_REASONS, { error: "Choose a reason." }),
  notes: optionalText(2000, "Notes"),
  occurredOn: pastOrToday,
});

export const transferSchema = z
  .object({
    partId: uuid,
    idempotencyKey: z.uuid({ error: "Reload the page and try again." }),
    quantity,
    fromLocationId: optionalUuid,
    toLocationId: optionalUuid,
    notes: optionalText(2000, "Notes"),
    occurredOn: pastOrToday,
  })
  .refine((v) => (v.fromLocationId ?? null) !== (v.toLocationId ?? null), {
    error: "Choose a different location to move it to.",
    path: ["toLocationId"],
  });

export const locationSchema = z.object({
  locationId: optionalUuid,
  version: z.preprocess(blankToUndefined, z.preprocess(toNumber, z.number().int().positive()).optional()),
  name: requiredText(80, "Name"),
  description: optionalText(500, "Description"),
  notes: optionalText(2000, "Notes"),
});

export const shoppingItemSchema = z
  .object({
    partId: optionalUuid,
    name: requiredText(200, "Name"),
    partNumber: optionalText(120, "Part number"),
    quantity,
    notes: optionalText(2000, "Notes"),
    allowDuplicate: checkbox,
    // Replenish garage inventory, or for one of the owner's snowmobiles.
    purpose: z.enum(["inventory", "sled"]).default("inventory"),
    sledId: optionalUuid,
  })
  .refine((v) => v.purpose !== "sled" || v.sledId, { error: "Choose the snowmobile.", path: ["sledId"] });

export const receiveSchema = z
  .object({
    itemId: uuid,
    version: z.preprocess(toNumber, z.number().int().positive()),
    idempotencyKey: z.uuid({ error: "Reload the page and try again." }),
    quantity,
    mode: z.enum(["stock", "installed"]),
    // "existing" (partId), or "new" (create a part named newPartName first).
    target: z.enum(["existing", "new"]).default("existing"),
    partId: optionalUuid,
    // Into an existing part: the condition of what arrived.
    condition: z.preprocess((v) => v ?? "new", z.enum(["", ...CONDITIONS], { error: "Choose a condition." })),
    newPartName: optionalText(200, "Part name"),
    // Set after the duplicate-number warning: create a separate part anyway.
    allowDuplicate: checkbox,
    locationId: optionalUuid,
    occurredOn: pastOrToday,
  })
  .superRefine((v, ctx) => {
    if (v.mode !== "stock") return;
    if (v.target === "existing" && !v.partId) {
      ctx.addIssue({ code: "custom", path: ["partId"], message: "Choose the part to add the stock to, or create one." });
    }
    if (v.target === "new" && !v.newPartName) {
      ctx.addIssue({ code: "custom", path: ["newPartName"], message: "Enter a name for the new part." });
    }
  });
