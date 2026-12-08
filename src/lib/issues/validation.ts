import { z } from "zod";

import { blankToUndefined, optionalText, pastOrToday, requiredText, toNumber } from "@/lib/sleds/validation";

import { PRIORITIES } from "./types";

/** Report or edit an issue. */
export const issueSchema = z.object({
  title: requiredText(200, "Title"),
  description: optionalText(10_000, "Description"),
  priority: z.enum(PRIORITIES, { error: "Choose a priority." }),
  reportedOn: pastOrToday,
  odometer: z.preprocess(
    toNumber,
    z
      .number({ error: "Enter the mileage as a number." })
      .refine(Number.isFinite, { error: "Enter the mileage as a number." })
      .min(0, { error: "Mileage can't be negative." })
      .lt(1_000_000, { error: "That's more miles than SledWerx can store." })
      .transform((n) => Math.round(n * 10) / 10)
      .optional(),
  ),
});

/** Resolve: manually (notes optional) or by linking a completed service on the same sled. */
export const resolveSchema = z
  .object({
    how: z.enum(["manual", "service"], { error: "Choose how it was resolved." }),
    resolvedOn: pastOrToday,
    notes: optionalText(10_000, "Notes"),
    entryId: z.preprocess(blankToUndefined, z.uuid({ error: "Choose a service record." }).optional()),
  })
  .superRefine((value, ctx) => {
    if (value.how === "service" && !value.entryId) {
      ctx.addIssue({ code: "custom", path: ["entryId"], message: "Choose the service record that fixed it." });
    }
  });

const optionalUuid = z.preprocess(blankToUndefined, z.uuid().optional());

/** A Parts Needed line on an issue. */
export const neededPartSchema = z.object({
  name: requiredText(200, "Part name"),
  partNumber: optionalText(120, "Part number"),
  quantity: z.preprocess(
    toNumber,
    z
      .number({ error: "Enter a quantity." })
      .refine(Number.isFinite, { error: "Enter a quantity." })
      .gt(0, { error: "Quantity must be more than 0." })
      .lt(100_000_000, { error: "Quantity is too large." })
      .transform((n) => Math.round(n * 100) / 100)
      .default(1),
  ),
  note: optionalText(500, "Note"),
  // An inventory part (owner only).
  partId: optionalUuid,
});

/** Parts deducted when an issue is resolved manually (owner only; optional). */
export const resolveDeductionsSchema = z.preprocess(
  (value) => {
    if (value == null || value === "") return [];
    try {
      return typeof value === "string" ? JSON.parse(value) : value;
    } catch {
      return null;
    }
  },
  z
    .array(
      z.object({
        partId: z.uuid(),
        locationId: optionalUuid,
        quantity: z
          .number({ error: "Enter a quantity." })
          .gt(0, { error: "Quantities must be more than 0." })
          .lt(100_000_000)
          .transform((n) => Math.round(n * 100) / 100),
      }),
      { error: "The parts to deduct could not be read." },
    )
    .max(100),
);
