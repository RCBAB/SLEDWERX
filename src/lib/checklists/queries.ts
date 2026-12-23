import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { ChecklistDetail, ChecklistKind, ChecklistSummary } from "./types";

// Checklists are private to their owner (Row Level Security, Migration 22),
// so these queries only ever see the signed-in user's own.

/** Every checklist and template with its progress, newest first. */
export async function listChecklists(): Promise<ChecklistSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("checklists")
    .select("id, kind, name, destination, departs_on, source_template_id, finished_at, created_at, checklist_items(checked)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const names = new Map(data.filter((c) => c.kind === "template").map((c) => [c.id, c.name]));
  return data.map((c) => ({
    id: c.id,
    kind: c.kind as ChecklistKind,
    name: c.name,
    destination: c.destination,
    departsOn: c.departs_on,
    sourceTemplateId: c.source_template_id,
    sourceTemplateName: c.source_template_id ? (names.get(c.source_template_id) ?? null) : null,
    total: c.checklist_items.length,
    done: c.checklist_items.filter((i) => i.checked).length,
    createdAt: c.created_at,
    finishedAt: c.finished_at,
  }));
}

/** One checklist with its categories and items, or null if it isn't the user's (or is gone). */
export async function getChecklist(id: string): Promise<ChecklistDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("checklists")
    .select(
      "id, kind, name, destination, departs_on, hide_completed, finished_at, source:source_template_id(name), " +
        "checklist_categories(id, name, position), checklist_items(id, label, notes, category_id, position, checked)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") return null; // not a uuid
    throw new Error(error.message);
  }
  if (!data) return null;
  const row = data as unknown as {
    id: string;
    kind: ChecklistKind;
    name: string | null;
    destination: string | null;
    departs_on: string | null;
    hide_completed: boolean;
    finished_at: string | null;
    source: { name: string | null } | null;
    checklist_categories: { id: string; name: string; position: number }[];
    checklist_items: { id: string; label: string; notes: string | null; category_id: string | null; position: number; checked: boolean }[];
  };
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    destination: row.destination,
    departsOn: row.departs_on,
    hideCompleted: row.hide_completed,
    finishedAt: row.finished_at,
    sourceTemplateName: row.source?.name ?? null,
    categories: [...row.checklist_categories].sort((a, b) => a.position - b.position),
    items: row.checklist_items
      .map((i) => ({ id: i.id, label: i.label, notes: i.notes, categoryId: i.category_id, position: i.position, checked: i.checked }))
      .sort((a, b) => a.position - b.position),
  };
}
