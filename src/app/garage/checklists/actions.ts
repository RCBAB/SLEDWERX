"use server";

import { z } from "zod";

import { getSessionUser } from "@/lib/auth/session";
import { clean, LIMITS } from "@/lib/checklists/types";
import { createClient } from "@/lib/supabase/server";

// Trip Checklist changes run as the signed-in user; Row Level Security keeps
// checklists private to their owner (Migration 22). New rows use ids chosen
// by the browser, so a retried request finds its row instead of adding a
// second one. Every change saves on its own ("last change wins", T6); the
// screens refresh to pick up changes from other devices.

export type ChecklistResult = { ok: true } | { ok: false; error: string };

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.string().max(max * 2).nullish().transform(clean).pipe(z.string().max(max).nullable());
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullish()
  .or(z.literal(""))
  .transform((v) => v || null);

const MESSAGES = [
  "You have reached the limit of 200 checklists.",
  "A checklist can have up to 50 categories.",
  "A checklist can have up to 500 items.",
  "Checklist not found.",
];

function failure(error: { code?: string; message?: string } | null | undefined): ChecklistResult {
  const message = error?.message ?? "";
  const known = MESSAGES.find((m) => message.startsWith(m));
  if (known) return { ok: false, error: message };
  if (error?.code === "23503") return { ok: false, error: "This checklist no longer exists. Reload the page." };
  return { ok: false, error: "That didn't save. Check your connection and try again." };
}

const invalid = (error = "Please check what you entered."): ChecklistResult => ({ ok: false, error });

async function client() {
  const user = await getSessionUser();
  if (!user) return null;
  return createClient();
}

// New categories and items go to the end: the database sets their position
// when it is left out. (It has no column default, so the generated types
// list it as required; undefined is dropped from the request.)
const AT_END = undefined as unknown as number;

/** An insert that may be a retry: an existing row with the same id is success. */
function inserted(error: { code?: string } | null): ChecklistResult {
  if (!error || error.code === "23505") return { ok: true };
  return failure(error);
}

const newChecklistSchema = z.object({
  id: uuid,
  kind: z.enum(["template", "active"]),
  fromId: uuid.nullish(),
  name: optionalText(LIMITS.name),
  destination: optionalText(LIMITS.destination),
  departsOn: date,
});

/** A new checklist or template: blank, or copied from another one (template, trip or duplicate). */
export async function createChecklist(input: z.input<typeof newChecklistSchema>): Promise<ChecklistResult> {
  const parsed = newChecklistSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const v = parsed.data;
  if (v.kind === "template" && !v.name && !v.fromId) return invalid("Give the template a name.");
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");

  if (v.fromId) {
    const { error } = await supabase.rpc("copy_checklist", {
      p_source_id: v.fromId,
      p_new_id: v.id,
      p_kind: v.kind,
      p_name: v.name ?? undefined,
      p_destination: v.kind === "active" ? (v.destination ?? undefined) : undefined,
      p_departs_on: v.kind === "active" ? (v.departsOn ?? undefined) : undefined,
    });
    return error ? failure(error) : { ok: true };
  }
  const { error } = await supabase.from("checklists").insert(
    v.kind === "template"
      ? { id: v.id, kind: "template", name: v.name }
      : { id: v.id, kind: "active", name: v.name, destination: v.destination, departs_on: v.departsOn },
  );
  return inserted(error);
}

const detailsSchema = z.object({
  id: uuid,
  name: optionalText(LIMITS.name).optional(),
  destination: optionalText(LIMITS.destination).optional(),
  departsOn: date.optional(),
  hideCompleted: z.boolean().optional(),
});

/** Name, trip details or the hide-completed switch. */
export async function updateChecklist(input: z.input<typeof detailsSchema>): Promise<ChecklistResult> {
  const parsed = detailsSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const { id, name, destination, departsOn, hideCompleted } = parsed.data;
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const changes: { name?: string | null; destination?: string | null; departs_on?: string | null; hide_completed?: boolean } = {};
  if (name !== undefined) changes.name = name;
  if (destination !== undefined) changes.destination = destination;
  if (departsOn !== undefined) changes.departs_on = departsOn;
  if (hideCompleted !== undefined) changes.hide_completed = hideCompleted;
  const { data, error } = await supabase.from("checklists").update(changes).eq("id", id).select("kind").maybeSingle();
  if (error) return error.code === "23514" ? invalid("A template needs a name.") : failure(error);
  return data ? { ok: true } : invalid("This checklist no longer exists. Reload the page.");
}

/** Permanently removes a checklist or template (T3); copies made from it stay. */
export async function deleteChecklist(id: string): Promise<ChecklistResult> {
  if (!uuid.safeParse(id).success) return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase.rpc("delete_checklist", { p_checklist_id: id });
  return error ? failure(error) : { ok: true };
}

/** Finish an active checklist, or reopen a finished one (Migration 23). */
export async function setChecklistFinished(id: string, finished: boolean): Promise<ChecklistResult> {
  if (!uuid.safeParse(id).success || typeof finished !== "boolean") return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { data, error } = await supabase
    .from("checklists")
    .update({ finished_at: finished ? new Date().toISOString() : null })
    .eq("id", id)
    .eq("kind", "active")
    .select("id")
    .maybeSingle();
  if (error) return failure(error);
  return data ? { ok: true } : invalid("This checklist no longer exists. Reload the page.");
}

/** Unchecks every box (Reset all). A finished checklist becomes active again. */
export async function resetChecklist(id: string): Promise<ChecklistResult> {
  if (!uuid.safeParse(id).success) return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  // Reopen first: if unticking then fails, the checklist is simply back in use.
  const reopened = await supabase.from("checklists").update({ finished_at: null }).eq("id", id).not("finished_at", "is", null);
  if (reopened.error) return failure(reopened.error);
  const { error } = await supabase.from("checklist_items").update({ checked: false }).eq("checklist_id", id).eq("checked", true);
  return error ? failure(error) : { ok: true };
}

const itemSchema = z.object({
  id: uuid,
  checklistId: uuid,
  label: text(LIMITS.label).min(1),
  notes: optionalText(LIMITS.notes),
  categoryId: uuid.nullish(),
});

/** Quick Add, or Add item in Edit mode. */
export async function addItem(input: z.input<typeof itemSchema>): Promise<ChecklistResult> {
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return invalid("Type what to add (up to 200 characters).");
  const v = parsed.data;
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase
    .from("checklist_items")
    .insert({ id: v.id, checklist_id: v.checklistId, label: v.label, notes: v.notes, category_id: v.categoryId ?? null, position: AT_END });
  return inserted(error);
}

const itemChangeSchema = z.object({
  id: uuid,
  label: text(LIMITS.label).min(1).optional(),
  notes: optionalText(LIMITS.notes).optional(),
  categoryId: uuid.nullable().optional(),
  checked: z.boolean().optional(),
});

/** Tick or untick, or edit the label, notes or category. */
export async function updateItem(input: z.input<typeof itemChangeSchema>): Promise<ChecklistResult> {
  const parsed = itemChangeSchema.safeParse(input);
  if (!parsed.success) return invalid("Items need a label (up to 200 characters).");
  const { id, label, notes, categoryId, checked } = parsed.data;
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const changes: { label?: string; notes?: string | null; category_id?: string | null; checked?: boolean } = {};
  if (label !== undefined) changes.label = label;
  if (notes !== undefined) changes.notes = notes;
  if (categoryId !== undefined) changes.category_id = categoryId;
  if (checked !== undefined) changes.checked = checked;
  const { data, error } = await supabase.from("checklist_items").update(changes).eq("id", id).select("id").maybeSingle();
  if (error) return failure(error);
  return data ? { ok: true } : invalid("This item was removed on another device.");
}

export async function deleteItem(id: string): Promise<ChecklistResult> {
  if (!uuid.safeParse(id).success) return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase.rpc("delete_checklist_item", { p_item_id: id });
  return error ? failure(error) : { ok: true };
}

const categorySchema = z.object({ id: uuid, checklistId: uuid, name: text(LIMITS.category).min(1) });

export async function addCategory(input: z.input<typeof categorySchema>): Promise<ChecklistResult> {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return invalid("Name the category (up to 80 characters).");
  const v = parsed.data;
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase.from("checklist_categories").insert({ id: v.id, checklist_id: v.checklistId, name: v.name, position: AT_END });
  return inserted(error);
}

export async function renameCategory(input: { id: string; name: string }): Promise<ChecklistResult> {
  const parsed = z.object({ id: uuid, name: text(LIMITS.category).min(1) }).safeParse(input);
  if (!parsed.success) return invalid("Name the category (up to 80 characters).");
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { data, error } = await supabase
    .from("checklist_categories")
    .update({ name: parsed.data.name })
    .eq("id", parsed.data.id)
    .select("id")
    .maybeSingle();
  if (error) return failure(error);
  return data ? { ok: true } : invalid("This category was removed on another device.");
}

/** T9: keep its items (they become uncategorised) or delete them too. */
export async function deleteCategory(id: string, deleteItems: boolean): Promise<ChecklistResult> {
  if (!uuid.safeParse(id).success) return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase.rpc("delete_checklist_category", { p_category_id: id, p_delete_items: deleteItems });
  return error ? failure(error) : { ok: true };
}

/** Saves the order shown on screen (T7). */
export async function saveOrder(input: { checklistId: string; categoryIds: string[]; itemIds: string[] }): Promise<ChecklistResult> {
  const parsed = z
    .object({ checklistId: uuid, categoryIds: z.array(uuid).max(50), itemIds: z.array(uuid).max(500) })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const supabase = await client();
  if (!supabase) return invalid("Sign in again to continue.");
  const { error } = await supabase.rpc("set_checklist_order", {
    p_checklist_id: parsed.data.checklistId,
    p_category_ids: parsed.data.categoryIds,
    p_item_ids: parsed.data.itemIds,
  });
  return error ? failure(error) : { ok: true };
}
