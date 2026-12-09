"use server";

import { createHash } from "node:crypto";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getSessionUser } from "@/lib/auth/session";
import {
  conditionRank,
  isInventoryView,
  MAX_INVENTORY_PHOTOS,
  normalizePartNumber,
  withInventoryView,
  type PartCondition,
  type ServicePartOption,
  type ShoppingStatus,
  type StockLine,
} from "@/lib/parts/types";
import {
  groupStockSchema,
  locationSchema,
  partSchema,
  receiveSchema,
  shoppingItemSchema,
  stockChangeSchema,
  transferSchema,
} from "@/lib/parts/validation";
import { listServicePartOptions } from "@/lib/parts/queries";
import { sledErrorMessage } from "@/lib/sleds/errors";
import { futureDateError } from "@/lib/sleds/validation";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsOf, formValues } from "@/lib/validation/auth";

// Inventory changes run as the signed-in user. Stock moves only through the
// Migration 20 functions (locked, idempotent, recorded in the history), and
// Row Level Security keeps the inventory private to its owner. The checks
// here only give friendlier messages.

/** A condition record of a matching part, with its stock by location. */
export type MatchRecord = { id: string; condition: PartCondition | null; onHand: number; stock: StockLine[] };
/** An inventory card with a matching part number (any of its records). */
export type PartMatch = {
  partId: string;
  partName: string;
  matchedNumber: string;
  onHand: number;
  records: MatchRecord[];
};

export type PartsActionState = {
  error?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string | undefined>;
  ok?: boolean;
  partId?: string;
  savedAt?: number;
  /** Parts with the same number: the user chooses to add stock to one, or create a separate part. */
  matches?: PartMatch[];
  /** The part numbers (normalized) the save checked. */
  checked?: string;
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

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Inventory cards with any of these numbers (primary or alternate, ignoring
 * case, spaces and hyphens, as find_part_matches compares them), grouped by
 * card, with each condition's stock by location. Null if the check failed.
 */
async function matchingParts(supabase: Client, numbers: string[], excludeGroupId?: string): Promise<PartMatch[] | null> {
  const wanted = [...new Set(numbers.map((n) => n.trim()).filter((n) => normalizePartNumber(n)))].slice(0, 100);
  if (!wanted.length) return [];
  const { data: found, error } = await supabase.rpc("find_part_matches", { p_numbers: wanted });
  if (error) return null;
  const matchedIds = [...new Set((found ?? []).flatMap((m) => (m.part_id ? [m.part_id] : [])))];
  if (!matchedIds.length) return [];
  const { data: links, error: linkError } = await supabase.from("parts").select("id, variant_of").in("id", matchedIds);
  if (linkError) return null;
  const roots = [...new Set((links ?? []).map((l) => l.variant_of ?? l.id))].filter((id) => id !== excludeGroupId);
  if (!roots.length) return [];
  const list = roots.join(",");
  const [records, stock, locations] = await Promise.all([
    supabase.from("parts").select("id, name, condition, variant_of").is("deleted_at", null).or(`id.in.(${list}),variant_of.in.(${list})`),
    supabase.from("part_stock").select("part_id, location_id, quantity"),
    supabase.from("part_locations").select("id, name"),
  ]);
  if (records.error || stock.error || locations.error) return null;
  const locationName = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const numberOf = new Map((found ?? []).map((m) => [m.part_id, m.matched_number ?? ""]));
  return roots.flatMap((rootId) => {
    const group = (records.data ?? []).filter((r) => r.id === rootId || r.variant_of === rootId);
    const root = group.find((r) => r.id === rootId);
    if (!root) return [];
    const recordsOut = group
      .map((r): MatchRecord => {
        const lines = (stock.data ?? [])
          .filter((st) => st.part_id === r.id && Number(st.quantity) > 0)
          .map((st) => ({
            locationId: st.location_id,
            location: st.location_id ? (locationName.get(st.location_id) ?? "Unknown location") : "Unassigned",
            quantity: Number(st.quantity),
          }))
          .sort((x, y) => y.quantity - x.quantity);
        return {
          id: r.id,
          condition: (r.condition as PartCondition | null) ?? null,
          onHand: lines.reduce((sum, l) => sum + l.quantity, 0),
          stock: lines,
        };
      })
      .sort((x, y) => conditionRank(x.condition) - conditionRank(y.condition));
    const matched = group.map((r) => numberOf.get(r.id)).find(Boolean) ?? "";
    return [
      {
        partId: rootId,
        partName: root.name,
        matchedNumber: matched,
        onHand: Math.round(recordsOut.reduce((sum, r) => sum + r.onHand, 0) * 100) / 100,
        records: recordsOut,
      },
    ];
  });
}

const CHECK_FAILED = "The part number couldn't be checked against your inventory. Try again.";

/** As a number is typed: parts that already have it (never blocks anything). */
export async function checkPartNumbers(numbers: string[], excludeGroupId?: string): Promise<{ matches: PartMatch[]; error?: string }> {
  await signedInUser();
  if (!Array.isArray(numbers) || numbers.some((n) => typeof n !== "string")) return { matches: [] };
  if (excludeGroupId && !uuid.safeParse(excludeGroupId).success) return { matches: [] };
  const supabase = await createClient();
  const matches = await matchingParts(supabase, numbers.slice(0, 50).map((n) => n.slice(0, 120)), excludeGroupId);
  return matches ? { matches } : { matches: [], error: CHECK_FAILED };
}

/**
 * The record of a condition in a part's group: the existing one, or a new
 * record grouped under the part (with its numbers and compatibility). A
 * retry with the same key finds the record made the first time; the
 * database allows one active record per condition, so two requests at once
 * never make two.
 */
async function conditionRecord(
  supabase: Client,
  groupId: string,
  condition: PartCondition | null,
  key: string,
): Promise<{ id: string } | { error: { code?: string; message?: string } | null }> {
  const { data: picked, error: pickError } = await supabase
    .from("parts")
    .select("id, variant_of, deleted_at")
    .eq("id", groupId)
    .maybeSingle();
  if (pickError || !picked) return { error: pickError };
  const rootId = picked.variant_of ?? picked.id;
  const find = async () => {
    const query = supabase.from("parts").select("id, client_request_id").is("deleted_at", null).or(`id.eq.${rootId},variant_of.eq.${rootId}`);
    const { data, error } = await (condition ? query.eq("condition", condition) : query.is("condition", null)).limit(1);
    return { record: data?.[0], error };
  };
  let { record, error } = await find();
  if (error) return { error };
  if (!record) {
    const { data: root, error: rootError } = await supabase
      .from("parts")
      .select("name, manufacturer, category, is_universal, deleted_at")
      .eq("id", rootId)
      .maybeSingle();
    if (rootError || !root) return { error: rootError };
    if (root.deleted_at) return { error: { code: "42501", message: "Restore this part before changing its stock." } };
    const { error: insertError } = await supabase.from("parts").insert({
      name: root.name,
      manufacturer: root.manufacturer,
      category: root.category,
      is_universal: root.is_universal,
      condition,
      variant_of: rootId,
      client_request_id: key,
    });
    // 23505: made by a retry or at the same moment; use that one.
    if (insertError && insertError.code !== "23505") return { error: insertError };
    ({ record, error } = await find());
    if (error || !record) return { error };
  }
  if (record.client_request_id === key) {
    // Made by this request: copy the part's numbers and compatibility (safe to repeat).
    const [{ data: copy }, numbers, sleds, fits] = await Promise.all([
      supabase.from("parts").select("name, manufacturer, category, condition, unit_price, is_universal, version").eq("id", record.id).maybeSingle(),
      supabase.from("part_numbers").select("number, kind, note").eq("part_id", rootId).is("deleted_at", null),
      supabase.from("part_sled_fits").select("fit_sled_id").eq("part_id", rootId).is("deleted_at", null),
      supabase.from("part_vehicle_fits").select("year_from, year_to, make, model").eq("part_id", rootId).is("deleted_at", null),
    ]);
    if (!copy || numbers.error || sleds.error || fits.error) return { error: numbers.error ?? sleds.error ?? fits.error };
    const { error: copyError } = await supabase.rpc("save_part", {
      p_key: key,
      p_part: {
        id: record.id,
        version: copy.version,
        name: copy.name,
        manufacturer: copy.manufacturer ?? "",
        category: copy.category ?? "",
        condition: copy.condition ?? "",
        unit_price: copy.unit_price ?? "",
        min_quantity: "",
        is_universal: copy.is_universal,
        notes: "",
      },
      p_numbers: (numbers.data ?? []).map((n) => ({ number: n.number, kind: n.kind, note: n.note })),
      p_sled_ids: (sleds.data ?? []).map((f) => f.fit_sled_id),
      p_vehicle_fits: (fits.data ?? []).map((f) => ({ year_from: f.year_from, year_to: f.year_to, make: f.make, model: f.model })),
    });
    if (copyError) return { error: copyError };
  }
  return { id: record.id };
}

/** Quick Add and the detailed form: a new part (with starting stock) or changes to one. */
export async function savePart(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, PART_FIELDS);
  const parsed = partSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const supabase = await createClient();

  // The part's other condition records (editing).
  let members: { id: string; condition: string | null; unit_price: number | null; version: number }[] = [];
  if (input.partId) {
    const { data, error } = await supabase
      .from("parts")
      .select("id, condition, unit_price, version")
      .eq("variant_of", input.partId)
      .is("deleted_at", null);
    if (error) return fail(error, "part", raw);
    members = data ?? [];
    const { data: self } = await supabase.from("parts").select("condition").eq("id", input.partId).maybeSingle();
    if (members.length && self && (self.condition ?? undefined) !== input.condition) {
      return { fieldErrors: { condition: ["This part has stock in other conditions. Change its stock by condition instead."] }, values: raw };
    }
  }

  // Same number already in the inventory (another part): ask first. Never merged.
  if (!input.allowDuplicate && input.numbers.length) {
    const matches = await matchingParts(supabase, input.numbers.map((n) => n.number), input.partId);
    if (!matches) return { error: CHECK_FAILED, values: raw };
    if (matches.length) return { matches, values: raw };
  }

  const shared = {
    name: input.name,
    manufacturer: input.manufacturer ?? "",
    category: input.category ?? "",
    is_universal: input.isUniversal,
  };
  const numbers = input.numbers.map((n) => ({ number: n.number, kind: n.kind, note: n.note ?? null }));
  const vehicleFits = input.vehicleFits.map((f) => ({ year_from: f.yearFrom ?? null, year_to: f.yearTo ?? null, make: f.make, model: f.model ?? null }));
  const { data, error } = await supabase.rpc("save_part", {
    p_key: input.idempotencyKey,
    p_part: {
      ...(input.partId ? { id: input.partId, version: input.version } : {}),
      ...shared,
      condition: input.condition ?? "",
      unit_price: input.unitPrice ?? "",
      min_quantity: input.minQuantity ?? "",
      notes: input.notes ?? "",
    },
    p_numbers: numbers,
    p_sled_ids: input.sledIds,
    p_vehicle_fits: vehicleFits,
    p_initial: !input.partId && input.quantity ? [{ location_id: input.locationId ?? null, quantity: input.quantity }] : undefined,
  });
  if (error || !data) return fail(error, "part", raw);

  // The shared details apply to every condition of the part; each keeps its own price.
  const prices = new Map(input.memberPrices.map((m) => [m.id, m.unitPrice]));
  for (const m of members) {
    const { error: memberError } = await supabase.rpc("save_part", {
      p_key: input.idempotencyKey,
      p_part: {
        id: m.id,
        version: m.version,
        ...shared,
        condition: m.condition ?? "",
        unit_price: prices.has(m.id) ? (prices.get(m.id) ?? "") : (m.unit_price ?? ""),
        min_quantity: "",
        notes: "",
      },
      p_numbers: numbers,
      p_sled_ids: input.sledIds,
      p_vehicle_fits: vehicleFits,
    });
    if (memberError) {
      refresh();
      return { ...fail(memberError, "part", raw), error: "The part was saved, but not all of its conditions were updated. Reload the page and save again." };
    }
  }
  refresh();
  return { ok: true, partId: (data as { part_id?: string }).part_id, savedAt: Date.now() };
}

const GROUP_STOCK_FIELDS = ["groupId", "condition", "idempotencyKey", "quantity", "locationId", "reason", "notes", "occurredOn"] as const;

/** Add stock of a condition to a part (from the part page or a duplicate-number warning). */
export async function addGroupStock(_prev: PartsActionState, formData: FormData): Promise<PartsActionState> {
  await signedInUser();
  const raw = formValues(formData, GROUP_STOCK_FIELDS);
  const parsed = groupStockSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const dateError = dateCheck(input.occurredOn, formData);
  if (dateError) return { fieldErrors: dateError, values: raw };
  const supabase = await createClient();
  const record = await conditionRecord(supabase, input.groupId, input.condition || null, input.idempotencyKey);
  if ("error" in record) return fail(record.error, "part", raw);
  const { error } = await supabase.rpc("adjust_part_stock", {
    p_key: input.idempotencyKey,
    p_part_id: record.id,
    p_change: "add",
    p_quantity: input.quantity,
    p_location_id: input.locationId ?? undefined,
    p_reason: input.reason,
    p_notes: input.notes,
    p_occurred_on: input.occurredOn,
  });
  if (error) return fail(error, "part", raw);
  refresh();
  return { ok: true, partId: input.groupId, savedAt: Date.now() };
}

/** Recently Deleted (30 days). The part's stock and history are kept. */
export async function deletePart(partId: string, version: number): Promise<PartsActionState> {
  await signedInUser();
  if (!uuid.safeParse(partId).success || !Number.isInteger(version)) return { error: "Part not found." };
  const supabase = await createClient();
  // Its other condition records go with it (and come back with it).
  const { data: members, error: membersError } = await supabase
    .from("parts")
    .select("id, version")
    .eq("variant_of", partId)
    .is("deleted_at", null);
  if (membersError) return fail(membersError, "part");
  for (const m of members ?? []) {
    const { error: memberError } = await supabase.from("parts").update({ deleted_at: new Date().toISOString(), version: m.version }).eq("id", m.id);
    if (memberError) return fail(memberError, "part");
  }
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
  const result = await restore("parts", partId, "part");
  if (!result.ok) return result;
  const supabase = await createClient();
  const { data: members } = await supabase.from("parts").select("id, version").eq("variant_of", partId).not("deleted_at", "is", null);
  for (const m of members ?? []) {
    // A condition added again since stays; that deleted record stays in Recently Deleted with the part's history.
    await supabase.from("parts").update({ deleted_at: null, version: m.version }).eq("id", m.id);
  }
  refresh();
  return result;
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
const SHOPPING_FIELDS = ["partId", "name", "partNumber", "quantity", "notes", "allowDuplicate", "purpose", "sledId"] as const;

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
    sled_id: input.purpose === "sled" ? (input.sledId ?? null) : null,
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

/** Received parts: installed (no longer outstanding), or back to awaiting installation. */
export async function setShoppingInstalled(itemId: string, version: number, installedOn: string | null): Promise<PartsActionState> {
  await signedInUser("/garage/parts/shopping");
  if (!uuid.safeParse(itemId).success || !Number.isInteger(version)) return { error: "Item not found." };
  if (installedOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(installedOn)) return { error: "Choose a date." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shopping_items")
    .update({ installed_on: installedOn, version })
    .eq("id", itemId)
    .eq("status", "received")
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
  "condition",
  "newPartName",
  "allowDuplicate",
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

  let partId: string | undefined;
  if (input.mode === "stock" && input.target === "existing" && input.partId) {
    // Into the record of the condition that arrived (made when needed).
    const record = await conditionRecord(supabase, input.partId, input.condition || null, input.idempotencyKey);
    if ("error" in record) return fail(record.error, "part", raw);
    partId = record.id;
  }
  if (input.mode === "stock" && input.target === "new") {
    const { data: item } = await supabase.from("shopping_items").select("part_number").eq("id", input.itemId).maybeSingle();
    // The same number already in the inventory: ask first (a retry finds its own part, made with this key).
    if (item?.part_number && !input.allowDuplicate) {
      const { data: own } = await supabase.from("parts").select("id").eq("client_request_id", input.idempotencyKey).maybeSingle();
      const matches = own ? [] : await matchingParts(supabase, [item.part_number]);
      if (!matches) return { error: CHECK_FAILED, values: raw };
      if (matches.length) return { matches, values: raw };
    }
    // The same key: a retry finds the part made the first time.
    const { data, error } = await supabase.rpc("save_part", {
      p_key: input.idempotencyKey,
      p_part: { name: input.newPartName ?? "", condition: input.condition },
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
  const status = (data as { status?: string }).status;
  // Installed right away and nothing more to come: no longer outstanding.
  if (input.mode === "installed" && status === "received") {
    const { data: received } = await supabase.from("shopping_items").select("version, installed_on").eq("id", input.itemId).maybeSingle();
    if (received && !received.installed_on) {
      await supabase.from("shopping_items").update({ installed_on: input.occurredOn, version: received.version }).eq("id", input.itemId);
    }
  }
  refresh();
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

// ---------------------------------------------------------------------------
// Inventory for a completion window (Maintenance Board, Garage Board, issue
// resolve): loaded when it's opened, so the boards don't load the inventory.
// Only the signed-in user's own parts are visible (RLS).
// ---------------------------------------------------------------------------
export async function loadServicePartOptions(): Promise<{ parts: ServicePartOption[]; error?: string }> {
  const user = await getSessionUser();
  if (!user) return { parts: [], error: "Sign in again to use your inventory." };
  try {
    return { parts: await listServicePartOptions() };
  } catch {
    return { parts: [], error: "Your inventory could not be loaded. Try again." };
  }
}

// ---------------------------------------------------------------------------
// CSV import (D9): the browser reads and checks the file and shows the plan;
// this saves it all or nothing, once per key (import_parts).
// ---------------------------------------------------------------------------
const importCell = (max: number) => z.string().max(max).optional();
const importAmount = z.string().regex(/^(\d{1,8}(\.\d{1,2})?)?$/);
const importRowsSchema = z
  .array(
    z.object({
      part_id: z.uuid().optional(),
      // A condition grouped under this inventory card (created before the import).
      group_id: z.uuid().optional(),
      name: z.string().trim().min(1).max(200),
      part_number: importCell(120),
      manufacturer: importCell(120),
      category: importCell(80),
      condition: z.enum(["", "new", "used", "rebuilt"]).optional(),
      unit_price: importAmount.optional(),
      min_quantity: importAmount.optional(),
      quantity: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
      location: importCell(80),
      notes: importCell(4000),
    }),
  )
  .min(1)
  .max(500);

/** A stable key for one grouped condition of one import (so a retry finds the same record). */
function groupKey(key: string, groupId: string, condition: string) {
  const h = createHash("sha256").update(`${key}|import-group|${groupId}|${condition}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function importParts(rowsJson: string, key: string): Promise<{ ok?: boolean; error?: string; created?: number; stocked?: number; locationsCreated?: number; grouped?: number }> {
  await signedInUser("/garage/parts/import");
  if (!z.uuid().safeParse(key).success) return { error: "Reload the page and try again." };
  let rows: unknown;
  try {
    rows = JSON.parse(rowsJson);
  } catch {
    return { error: "The import could not be read. Check the file and try again." };
  }
  const parsed = importRowsSchema.safeParse(rows);
  if (!parsed.success) return { error: "Some rows aren't valid. Check the file and try again." };
  const supabase = await createClient();

  // Conditions grouped under an existing card: their records are made first,
  // exactly as Add Stock makes them (numbers and compatibility copied). If the
  // import then fails, the records this request made are removed again, so
  // an import still changes nothing unless it all succeeds.
  const groupRecords = new Map<string, { id: string; key: string; price?: string }>();
  for (const row of parsed.data) {
    if (!row.group_id || row.part_id) continue;
    const condition = row.condition ?? "";
    const id = `${row.group_id}|${condition}`;
    if (groupRecords.has(id)) continue;
    const recordKey = groupKey(key, row.group_id, condition);
    const record = await conditionRecord(supabase, row.group_id, (condition || null) as PartCondition | null, recordKey);
    if ("error" in record) {
      const left = await removeImportRecords(supabase, [...groupRecords.values()]);
      return importFailure(sledErrorMessage(record.error ?? { code: "42501" }, "import"), left);
    }
    groupRecords.set(id, { id: record.id, key: recordKey, price: row.unit_price || undefined });
  }
  // A new condition record takes the row's unit price.
  for (const r of groupRecords.values()) {
    if (!r.price) continue;
    const { data: made } = await supabase.from("parts").select("version, client_request_id, unit_price").eq("id", r.id).maybeSingle();
    if (made && made.client_request_id === r.key && made.unit_price == null) {
      await supabase.from("parts").update({ unit_price: Number(r.price), version: made.version }).eq("id", r.id);
    }
  }

  const payload = parsed.data.map(({ group_id, ...row }) => {
    if (!group_id || row.part_id) return row;
    const record = groupRecords.get(`${group_id}|${row.condition ?? ""}`)!;
    return { part_id: record.id, name: row.name, quantity: row.quantity, location: row.location };
  });
  const { data, error } = await supabase.rpc("import_parts", { p_key: key, p_rows: payload as Json });
  if (error) {
    const left = await removeImportRecords(supabase, [...groupRecords.values()]);
    return importFailure(sledErrorMessage(error, "import"), left);
  }
  const result = (data ?? {}) as { created?: number; stocked?: number; locations_created?: number; duplicate?: boolean };
  refresh();
  if (result.duplicate) return { ok: true };
  return { ok: true, created: result.created ?? 0, stocked: result.stocked ?? 0, locationsCreated: result.locations_created ?? 0, grouped: groupRecords.size };
}

/**
 * Removes the condition records a failed import made (only records this
 * import made and still empty; tried twice). Returns the cards whose record
 * could not be removed: they hold no stock or history, show as a condition
 * with 0 on the card, and are reused by the next import or Add Stock of that
 * condition (one record per condition), never duplicated.
 */
async function removeImportRecords(supabase: Client, records: { id: string; key: string }[]): Promise<string[]> {
  const left: string[] = [];
  for (const r of records) {
    let removed = false;
    let name = "a part";
    for (let attempt = 0; attempt < 2 && !removed; attempt += 1) {
      const [{ data, error }, { data: stock, error: stockError }] = await Promise.all([
        supabase.from("parts").select("name, version, client_request_id, deleted_at").eq("id", r.id).maybeSingle(),
        supabase.from("part_stock").select("id").eq("part_id", r.id).limit(1),
      ]);
      if (error || stockError) continue;
      if (data) name = data.name;
      // Not made by this import, already removed, or holding stock: leave it alone.
      if (!data || data.client_request_id !== r.key || data.deleted_at || stock?.length) {
        removed = true;
        break;
      }
      const { data: updated, error: updateError } = await supabase
        .from("parts")
        .update({ deleted_at: new Date().toISOString(), version: data.version })
        .eq("id", r.id)
        .select("id")
        .maybeSingle();
      removed = !updateError && Boolean(updated);
    }
    if (!removed) left.push(name);
  }
  return [...new Set(left)];
}

/** The import's error, plus any condition record the cleanup couldn't remove. */
function importFailure(message: string, left: string[]) {
  if (!left.length) return { error: message };
  return {
    error: `${message} Nothing was imported, but an empty condition (0 on hand) could not be removed from ${left.join(", ")}. It holds no stock and is reused if you import or add that condition again.`,
  };
}
