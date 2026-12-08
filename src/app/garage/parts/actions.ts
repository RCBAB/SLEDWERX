"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getSessionUser } from "@/lib/auth/session";
import {
  isInventoryView,
  MAX_INVENTORY_PHOTOS,
  normalizePartNumber,
  withInventoryView,
  type ShoppingStatus,
} from "@/lib/parts/types";
import { locationSchema, partSchema, receiveSchema, shoppingItemSchema, stockChangeSchema, transferSchema } from "@/lib/parts/validation";
import { sledErrorMessage } from "@/lib/sleds/errors";
import { futureDateError } from "@/lib/sleds/validation";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsOf, formValues } from "@/lib/validation/auth";

// Inventory changes run as the signed-in user. Stock moves only through the
// Migration 20 functions (locked, idempotent, recorded in the history), and
// Row Level Security keeps the inventory private to its owner. The checks
// here only give friendlier messages.

export type PartMatch = { partId: string; partName: string; matchedNumber: string; onHand: number };

export type PartsActionState = {
  error?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string | undefined>;
  ok?: boolean;
  partId?: string;
  savedAt?: number;
  /** Parts with the same number: the user chooses to add stock to one, or create a separate part. */
  matches?: PartMatch[];
  /** An open shopping list item for the same part or number. */
  duplicateOf?: string;
  message?: string;
};

const uuid = z.uuid();
const PHOTO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|webp)$/;

async function signedInUser(next = "/garage/parts") {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

function fail(error: { code?: string; message?: string } | null, subject: string, values?: Record<string, string | undefined>): PartsActionState {
  const message = sledErrorMessage(error ?? { code: "42501" }, subject);
  const fieldErrors = message.startsWith("Not enough stock")
    ? { quantity: [message] }
    : message.startsWith("Choose a different location")
      ? { toLocationId: [message] }
      : undefined;
  return { error: message, fieldErrors, values };
}

function dateCheck(value: string, formData: FormData, field = "occurredOn") {
  const error = futureDateError(value, formData.get("timeZone"));
  return error ? { [field]: [error] } : null;
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------
const PART_FIELDS = [
  "partId",
  "version",
  "idempotencyKey",
  "name",
  "manufacturer",
  "category",
  "condition",
  "unitPrice",
  "minQuantity",
  "isUniversal",
  "notes",
  "numbers",
  "sledIds",
  "vehicleFits",
  "quantity",
  "locationId",
  "allowDuplicate",
  "quick",
] as const;

/** Quick Add and the detailed form: a new part (with starting stock) or changes to one. */
export async function savePart(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, PART_FIELDS);
  const parsed = partSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const supabase = await createClient();

  // Same number already in the inventory: ask first (new parts only).
  if (!input.partId && !input.allowDuplicate && input.numbers.length) {
    const { data } = await supabase.rpc("find_part_matches", { p_numbers: input.numbers.map((n) => n.number) });
    const seen = new Set<string>();
    const matches = (data ?? []).flatMap((m) => {
      if (!m.part_id || seen.has(m.part_id)) return [];
      seen.add(m.part_id);
      return [{ partId: m.part_id, partName: m.part_name ?? "", matchedNumber: m.matched_number ?? "", onHand: Number(m.on_hand ?? 0) }];
    });
    if (matches.length) return { matches, values: raw };
  }

  const { data, error } = await supabase.rpc("save_part", {
    p_key: input.idempotencyKey,
    p_part: {
      ...(input.partId ? { id: input.partId, version: input.version } : {}),
      name: input.name,
      manufacturer: input.manufacturer ?? "",
      category: input.category ?? "",
      condition: input.condition ?? "",
      unit_price: input.unitPrice ?? "",
      min_quantity: input.minQuantity ?? "",
      is_universal: input.isUniversal,
      notes: input.notes ?? "",
    },
    p_numbers: input.numbers.map((n) => ({ number: n.number, kind: n.kind, note: n.note ?? null })),
    p_sled_ids: input.sledIds,
    p_vehicle_fits: input.vehicleFits.map((f) => ({ year_from: f.yearFrom ?? null, year_to: f.yearTo ?? null, make: f.make, model: f.model ?? null })),
    p_initial: !input.partId && input.quantity ? [{ location_id: input.locationId ?? null, quantity: input.quantity }] : undefined,
  });
  if (error || !data) return fail(error, "part", raw);
  refresh();
  return { ok: true, partId: (data as { part_id?: string }).part_id, savedAt: Date.now() };
}

/** Recently Deleted (30 days). The part's stock and history are kept. */
export async function deletePart(partId: string, version: number): Promise<PartsActionState> {
  await signedInUser();
  if (!uuid.safeParse(partId).success || !Number.isInteger(version)) return { error: "Part not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("parts")
    .update({ deleted_at: new Date().toISOString(), version })
    .eq("id", partId)
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error, "part");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

async function restore(table: "parts" | "part_locations", id: string, subject: string): Promise<PartsActionState> {
  await signedInUser();
  if (!uuid.safeParse(id).success) return { error: `This ${subject} could not be found.` };
  const supabase = await createClient();
  const { data: row } = await supabase.from(table).select("version").eq("id", id).maybeSingle();
  if (!row) return { error: `This ${subject} could not be found.` };
  const { data, error } = await supabase
    .from(table)
    .update({ deleted_at: null, version: row.version })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error, subject);
  refresh();
  return { ok: true, savedAt: Date.now() };
}

export async function restorePart(partId: string): Promise<PartsActionState> {
  return restore("parts", partId, "part");
}

// ---------------------------------------------------------------------------
// Stock: Add / Remove / Transfer
// ---------------------------------------------------------------------------
const STOCK_FIELDS = ["partId", "idempotencyKey", "change", "quantity", "locationId", "reason", "notes", "occurredOn"] as const;

export async function changeStock(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, STOCK_FIELDS);
  const parsed = stockChangeSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const dateError = dateCheck(input.occurredOn, formData);
  if (dateError) return { fieldErrors: dateError, values: raw };
  const supabase = await createClient();
  const { error } = await supabase.rpc("adjust_part_stock", {
    p_key: input.idempotencyKey,
    p_part_id: input.partId,
    p_change: input.change,
    p_quantity: input.quantity,
    p_location_id: input.locationId ?? undefined,
    p_reason: input.reason,
    p_notes: input.notes,
    p_occurred_on: input.occurredOn,
  });
  if (error) return fail(error, "part", raw);
  refresh();
  return { ok: true, partId: input.partId, savedAt: Date.now() };
}

const TRANSFER_FIELDS = ["partId", "idempotencyKey", "quantity", "fromLocationId", "toLocationId", "notes", "occurredOn"] as const;

export async function transferStock(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, TRANSFER_FIELDS);
  const parsed = transferSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const dateError = dateCheck(input.occurredOn, formData);
  if (dateError) return { fieldErrors: dateError, values: raw };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_part_stock", {
    p_key: input.idempotencyKey,
    p_part_id: input.partId,
    p_quantity: input.quantity,
    // null = Unassigned (the generated types don't show these as nullable).
    p_from_location_id: (input.fromLocationId ?? null) as string,
    p_to_location_id: (input.toLocationId ?? null) as string,
    p_notes: input.notes,
    p_occurred_on: input.occurredOn,
  });
  if (error) return fail(error, "part", raw);
  refresh();
  return { ok: true, partId: input.partId, savedAt: Date.now() };
}

// ---------------------------------------------------------------------------
// Photos (parts and storage locations, up to 6 each)
// ---------------------------------------------------------------------------
export async function addInventoryPhoto(
  target: { partId: string } | { locationId: string },
  path: string,
  position: number,
): Promise<PartsActionState> {
  const user = await signedInUser();
  const id = "partId" in target ? target.partId : target.locationId;
  if (!uuid.safeParse(id).success) return { error: "Not found." };
  if (!PHOTO_PATH.test(path) || !path.startsWith(`${user.id}/`)) return { error: "That photo can't be used." };
  const supabase = await createClient();
  const { error } = await supabase.from("inventory_photos").insert({
    ...("partId" in target ? { part_id: target.partId } : { location_id: target.locationId }),
    path,
    position: Math.max(0, Math.min(MAX_INVENTORY_PHOTOS * 10, Math.trunc(position) || 0)),
  });
  if (error) return fail(error, "photo");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

export async function removeInventoryPhoto(photoId: string, version: number): Promise<PartsActionState> {
  await signedInUser();
  if (!uuid.safeParse(photoId).success || !Number.isInteger(version)) return { error: "Photo not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inventory_photos")
    .update({ deleted_at: new Date().toISOString(), version })
    .eq("id", photoId)
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error, "photo");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

// ---------------------------------------------------------------------------
// Storage locations
// ---------------------------------------------------------------------------
const LOCATION_FIELDS = ["locationId", "version", "name", "description", "notes"] as const;

export async function saveLocation(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, LOCATION_FIELDS);
  const parsed = locationSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const supabase = await createClient();
  const fields = { name: input.name, description: input.description ?? null, notes: input.notes ?? null };
  const { data, error } = input.locationId
    ? await supabase
        .from("part_locations")
        .update({ ...fields, version: input.version })
        .eq("id", input.locationId)
        .select("id")
        .maybeSingle()
    : await supabase.from("part_locations").insert(fields).select("id").maybeSingle();
  if (error || !data) {
    if (error?.code === "23505") return { fieldErrors: { name: ["You already have a location with that name."] }, values: raw };
    return fail(error, "location", raw);
  }
  refresh();
  return { ok: true, partId: data.id, savedAt: Date.now() };
}

/** Recently Deleted. Refused while the location still holds stock. */
export async function deleteLocation(locationId: string, version: number): Promise<PartsActionState> {
  await signedInUser();
  if (!uuid.safeParse(locationId).success || !Number.isInteger(version)) return { error: "Location not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("part_locations")
    .update({ deleted_at: new Date().toISOString(), version })
    .eq("id", locationId)
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error, "location");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

export async function restoreLocation(locationId: string): Promise<PartsActionState> {
  return restore("part_locations", locationId, "location");
}

// ---------------------------------------------------------------------------
// Shopping list
// ---------------------------------------------------------------------------
const SHOPPING_FIELDS = ["partId", "name", "partNumber", "quantity", "notes", "allowDuplicate"] as const;

/** Adds an item; warns first when an open item is for the same part or number. */
export async function addShoppingItem(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser("/garage/parts/shopping");
  const raw = formValues(formData, SHOPPING_FIELDS);
  const parsed = shoppingItemSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const supabase = await createClient();

  if (!input.allowDuplicate) {
    const { data: open } = await supabase
      .from("shopping_items")
      .select("name, part_id, normalized_number")
      .is("deleted_at", null)
      .in("status", ["need_to_order", "ordered"]);
    const number = input.partNumber ? normalizePartNumber(input.partNumber) : "";
    const same = (open ?? []).find(
      (i) => (input.partId && i.part_id === input.partId) || (number && i.normalized_number === number),
    );
    if (same) return { duplicateOf: same.name, values: raw };
  }

  const { error } = await supabase.from("shopping_items").insert({
    part_id: input.partId ?? null,
    name: input.name,
    part_number: input.partNumber ?? null,
    quantity: input.quantity,
    notes: input.notes ?? null,
  });
  if (error) return fail(error, "shopping list item", raw);
  refresh();
  return { ok: true, savedAt: Date.now(), message: `${input.name} was added to the shopping list.` };
}

/** Mark ordered, cancel, or put back to Need to Order. */
export async function setShoppingStatus(itemId: string, version: number, status: ShoppingStatus): Promise<PartsActionState> {
  await signedInUser("/garage/parts/shopping");
  if (!uuid.safeParse(itemId).success || !Number.isInteger(version)) return { error: "Item not found." };
  if (status === "received") return { error: "Use Receive to record what arrived." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shopping_items")
    .update({ status, version, ...(status === "need_to_order" ? { ordered_on: null } : {}) })
    .eq("id", itemId)
    .in("status", ["need_to_order", "ordered", "cancelled"])
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error ?? { code: "P0002" }, "shopping list item");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

export async function deleteShoppingItem(itemId: string, version: number): Promise<PartsActionState> {
  await signedInUser("/garage/parts/shopping");
  if (!uuid.safeParse(itemId).success || !Number.isInteger(version)) return { error: "Item not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shopping_items")
    .update({ deleted_at: new Date().toISOString(), version })
    .eq("id", itemId)
    .select("id")
    .maybeSingle();
  if (error || !data) return fail(error, "shopping list item");
  refresh();
  return { ok: true, savedAt: Date.now() };
}

const RECEIVE_FIELDS = [
  "itemId",
  "version",
  "idempotencyKey",
  "quantity",
  "mode",
  "target",
  "partId",
  "newPartName",
  "locationId",
  "occurredOn",
] as const;

/**
 * Receive all or part of an item: into stock (an existing part, or a part
 * created here) at a location, or as installed right away (no stock).
 */
export async function receiveShoppingItem(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser("/garage/parts/shopping");
  const raw = formValues(formData, RECEIVE_FIELDS);
  const parsed = receiveSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const dateError = dateCheck(input.occurredOn, formData);
  if (dateError) return { fieldErrors: dateError, values: raw };
  const supabase = await createClient();

  let partId = input.mode === "stock" && input.target === "existing" ? input.partId : undefined;
  if (input.mode === "stock" && input.target === "new") {
    // The same key: a retry finds the part made the first time.
    const { data: item } = await supabase.from("shopping_items").select("part_number").eq("id", input.itemId).maybeSingle();
    const { data, error } = await supabase.rpc("save_part", {
      p_key: input.idempotencyKey,
      p_part: { name: input.newPartName ?? "" },
      p_numbers: item?.part_number ? [{ number: item.part_number, kind: "primary" }] : [],
    });
    if (error || !data) return fail(error, "part", raw);
    partId = (data as { part_id?: string }).part_id;
  }

  const { data, error } = await supabase.rpc("receive_shopping_item", {
    p_key: input.idempotencyKey,
    p_item_id: input.itemId,
    p_version: input.version,
    p_quantity: input.quantity,
    p_mode: input.mode,
    p_part_id: partId,
    p_location_id: input.mode === "stock" ? input.locationId : undefined,
    p_occurred_on: input.occurredOn,
  });
  if (error || !data) {
    const failed = fail(error, "shopping list item", raw);
    if (failed.error?.startsWith("That is more than")) failed.fieldErrors = { quantity: [failed.error] };
    return failed;
  }
  refresh();
  const status = (data as { status?: string }).status;
  return { ok: true, partId, savedAt: Date.now(), message: status === "received" ? "Received in full." : "Partly received; the rest stays on order." };
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

/** Remembers Cards or Compact, beside the other Garage Mode settings (merged). */
export async function saveInventoryView(view: string): Promise<{ ok: boolean }> {
  const user = await getSessionUser();
  if (!user || !isInventoryView(view)) return { ok: false };
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("user_preferences").select("garage_mode").eq("id", user.id).maybeSingle();
  if (readError) return { ok: false };
  const garageMode = withInventoryView(data?.garage_mode, view) as { [key: string]: Json | undefined };
  const { error } = data
    ? await supabase.from("user_preferences").update({ garage_mode: garageMode }).eq("id", user.id)
    : await supabase.from("user_preferences").insert({ id: user.id, garage_mode: garageMode });
  return { ok: !error };
}
