import "server-only";

import { sledName } from "@/lib/sleds/format";
import { PHOTO_URL_TTL } from "@/lib/sleds/constants";
import { createClient } from "@/lib/supabase/server";

import {
  inventoryViewFrom,
  PART_PHOTO_BUCKET,
  type DeletedRow,
  type InventoryPart,
  type InventoryPhoto,
  type InventoryView,
  type LocationOption,
  type NumberKind,
  type OwnedSled,
  type PartCondition,
  type PartDetail,
  type PartTransaction,
  type ServicePartOption,
  type ShoppingItem,
  type ShoppingStatus,
  type StockLine,
  type StockReason,
  type StockStatus,
  type StorageLocation,
  type TransactionKind,
} from "./types";

// Every query runs as the signed-in user: Row Level Security limits the
// inventory to its owner. Nothing here bypasses it.

const PART_COLUMNS =
  "id, name, manufacturer, category, condition, unit_price, min_quantity, is_universal, notes, version, on_hand, stock_status, primary_number, deleted_at";

const RECOVERY_DAYS = 30;
const recoveryCutoff = () => new Date(Date.now() - RECOVERY_DAYS * 24 * 60 * 60 * 1000).toISOString();

type Client = Awaited<ReturnType<typeof createClient>>;

async function signedUrls(supabase: Client, paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data } = await supabase.storage.from(PART_PHOTO_BUCKET).createSignedUrls(paths, PHOTO_URL_TTL);
  for (const item of data ?? []) if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl);
  return urls;
}

async function locationNames(supabase: Client): Promise<Map<string, { name: string; deleted: boolean }>> {
  const { data, error } = await supabase.from("part_locations").select("id, name, deleted_at");
  if (error) throw new Error("Could not load your storage locations.");
  return new Map((data ?? []).map((l) => [l.id, { name: l.name, deleted: l.deleted_at != null }]));
}

function stockLines(
  rows: { part_id: string; location_id: string | null; quantity: number }[],
  names: Map<string, { name: string }>,
): Map<string, StockLine[]> {
  const byPart = new Map<string, StockLine[]>();
  for (const s of rows) {
    const list = byPart.get(s.part_id) ?? [];
    list.push({
      locationId: s.location_id,
      location: s.location_id ? (names.get(s.location_id)?.name ?? "Unknown location") : "Unassigned",
      quantity: Number(s.quantity),
    });
    byPart.set(s.part_id, list);
  }
  for (const list of byPart.values()) {
    list.sort((a, b) => (a.locationId == null ? -1 : b.locationId == null ? 1 : a.location.localeCompare(b.location)));
  }
  return byPart;
}

type PartRow = {
  id: string | null;
  name: string | null;
  manufacturer: string | null;
  category: string | null;
  condition: string | null;
  unit_price: number | null;
  min_quantity: number | null;
  is_universal: boolean | null;
  notes: string | null;
  version: number | null;
  on_hand: number | null;
  stock_status: string | null;
  primary_number: string | null;
  deleted_at: string | null;
};

/** Parts with numbers, stock, compatibility and the first photo. */
async function assembleParts(supabase: Client, rows: PartRow[]): Promise<InventoryPart[]> {
  const ids = rows.flatMap((r) => (r.id ? [r.id] : []));
  if (!ids.length) return [];
  const [numbers, stock, sleds, fits, photos, names] = await Promise.all([
    supabase.from("part_numbers").select("id, part_id, number, kind, note, created_at").in("part_id", ids).is("deleted_at", null).order("created_at"),
    supabase.from("part_stock").select("part_id, location_id, quantity").in("part_id", ids),
    supabase.from("part_sled_fits").select("part_id, fit_sled_id").in("part_id", ids).is("deleted_at", null),
    supabase.from("part_vehicle_fits").select("id, part_id, year_from, year_to, make, model, created_at").in("part_id", ids).is("deleted_at", null).order("created_at"),
    supabase.from("inventory_photos").select("part_id, path, position, created_at").in("part_id", ids).is("deleted_at", null).order("position").order("created_at"),
    locationNames(supabase),
  ]);
  if (numbers.error || stock.error || sleds.error || fits.error || photos.error) throw new Error("Could not load your parts.");

  const firstPhoto = new Map<string, string>();
  for (const p of photos.data ?? []) if (p.part_id && !firstPhoto.has(p.part_id)) firstPhoto.set(p.part_id, p.path);
  const urls = await signedUrls(supabase, [...firstPhoto.values()]);
  const stockByPart = stockLines(stock.data ?? [], names);

  return rows.flatMap((r) => {
    if (!r.id) return [];
    const onHand = Number(r.on_hand ?? 0);
    const photo = firstPhoto.get(r.id);
    return [
      {
        id: r.id,
        name: r.name ?? "",
        manufacturer: r.manufacturer,
        category: r.category,
        condition: (r.condition as PartCondition | null) ?? null,
        unitPrice: r.unit_price == null ? null : Number(r.unit_price),
        minQuantity: r.min_quantity == null ? null : Number(r.min_quantity),
        isUniversal: Boolean(r.is_universal),
        notes: r.notes,
        version: r.version ?? 1,
        onHand,
        status: (r.stock_status as StockStatus | null) ?? "out",
        primaryNumber: r.primary_number,
        numbers: (numbers.data ?? [])
          .filter((n) => n.part_id === r.id)
          .map((n) => ({ id: n.id, number: n.number, kind: n.kind as NumberKind, note: n.note }))
          .sort((a, b) => (a.kind === "primary" ? -1 : b.kind === "primary" ? 1 : 0)),
        stock: stockByPart.get(r.id) ?? [],
        sledIds: (sleds.data ?? []).filter((s) => s.part_id === r.id).map((s) => s.fit_sled_id),
        vehicleFits: (fits.data ?? [])
          .filter((f) => f.part_id === r.id)
          .map((f) => ({ id: f.id, yearFrom: f.year_from, yearTo: f.year_to, make: f.make, model: f.model })),
        photoUrl: photo ? (urls.get(photo) ?? null) : null,
      },
    ];
  });
}

/** The user's own snowmobiles (compatibility can list only these). */
export async function listOwnedSleds(userId: string): Promise<OwnedSled[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sleds")
    .select("id, nickname, make, model, model_year")
    .eq("owner_id", userId)
    .is("deleted_at", null);
  if (error) throw new Error("Could not load your snowmobiles.");
  return (data ?? []).map((s) => ({ id: s.id, name: sledName(s) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Active storage locations, by name. */
export async function listLocationOptions(): Promise<LocationOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("part_locations").select("id, name").is("deleted_at", null).order("name");
  if (error) throw new Error("Could not load your storage locations.");
  return data ?? [];
}

export async function inventoryView(userId: string): Promise<InventoryView> {
  const supabase = await createClient();
  const { data } = await supabase.from("user_preferences").select("garage_mode").eq("id", userId).maybeSingle();
  return inventoryViewFrom(data?.garage_mode);
}

/** All active parts, by name. Search and filters run in the browser. */
export async function listInventory(): Promise<InventoryPart[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("part_inventory").select(PART_COLUMNS).is("deleted_at", null).order("name");
  if (error) throw new Error("Could not load your parts.");
  return assembleParts(supabase, data ?? []);
}

/** Parts and locations in Recently Deleted (30 days). */
export async function listDeletedInventory(): Promise<{ parts: DeletedRow[]; locations: DeletedRow[] }> {
  const supabase = await createClient();
  const cutoff = recoveryCutoff();
  const [parts, locations] = await Promise.all([
    supabase.from("parts").select("id, name, deleted_at").not("deleted_at", "is", null).gte("deleted_at", cutoff).order("deleted_at", { ascending: false }),
    supabase.from("part_locations").select("id, name, deleted_at").not("deleted_at", "is", null).gte("deleted_at", cutoff).order("deleted_at", { ascending: false }),
  ]);
  if (parts.error || locations.error) throw new Error("Could not load Recently Deleted.");
  const rows = (list: { id: string; name: string; deleted_at: string | null }[]) =>
    list.map((r) => ({ id: r.id, name: r.name, deletedAt: r.deleted_at ?? "" }));
  return { parts: rows(parts.data ?? []), locations: rows(locations.data ?? []) };
}

/** One part with photos and stock history, or null. */
export async function getPart(partId: string): Promise<PartDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("part_inventory").select(PART_COLUMNS).eq("id", partId).maybeSingle();
  if (error) throw new Error("Could not load this part.");
  if (!data) return null;
  const [[part], photos, history, names] = await Promise.all([
    assembleParts(supabase, [data]),
    supabase.from("inventory_photos").select("id, path, version, position, created_at").eq("part_id", partId).is("deleted_at", null).order("position").order("created_at"),
    supabase
      .from("part_transactions")
      .select("id, kind, quantity, from_location_id, to_location_id, reason, notes, occurred_on, created_at, entry_id, shopping_item_id")
      .eq("part_id", partId)
      .order("created_at", { ascending: false })
      .limit(200),
    locationNames(supabase),
  ]);
  if (photos.error || history.error || !part) throw new Error("Could not load this part.");

  const entryIds = [...new Set((history.data ?? []).flatMap((h) => (h.entry_id ? [h.entry_id] : [])))];
  const entries = entryIds.length
    ? await supabase.from("maintenance_entries").select("id, sled_id, title").in("id", entryIds)
    : { data: [], error: null };
  const entryById = new Map((entries.data ?? []).map((e) => [e.id, e]));
  const urls = await signedUrls(supabase, (photos.data ?? []).map((p) => p.path));
  const locationLabel = (id: string | null) => (id ? (names.get(id)?.name ?? "Deleted location") : "Unassigned");

  return {
    ...part,
    deletedAt: data.deleted_at,
    photos: (photos.data ?? []).map((p) => ({ id: p.id, path: p.path, url: urls.get(p.path) ?? null, version: p.version })),
    history: (history.data ?? []).map((h): PartTransaction => {
      const entry = h.entry_id ? entryById.get(h.entry_id) : undefined;
      const kind = h.kind as TransactionKind;
      return {
        id: h.id,
        kind,
        quantity: Number(h.quantity),
        from: kind === "remove" || kind === "transfer" || kind === "install" ? locationLabel(h.from_location_id) : null,
        to: kind === "add" || kind === "transfer" || kind === "receive" || kind === "return" ? locationLabel(h.to_location_id) : null,
        reason: h.reason as StockReason | null,
        notes: h.notes,
        occurredOn: h.occurred_on,
        createdAt: h.created_at,
        entry: entry ? { id: entry.id, sledId: entry.sled_id, title: entry.title } : null,
        shoppingItemId: h.shopping_item_id,
      };
    }),
  };
}

/** Storage locations with photos and the parts stored in each, plus Unassigned stock. */
export async function listLocations(): Promise<{ locations: StorageLocation[]; unassigned: StorageLocation["parts"] }> {
  const supabase = await createClient();
  const [locations, stock, parts, photos] = await Promise.all([
    supabase.from("part_locations").select("id, name, description, notes, version").is("deleted_at", null).order("name"),
    supabase.from("part_stock").select("part_id, location_id, quantity"),
    supabase.from("part_inventory").select("id, name, primary_number").is("deleted_at", null),
    supabase.from("inventory_photos").select("id, location_id, path, version, position, created_at").not("location_id", "is", null).is("deleted_at", null).order("position").order("created_at"),
  ]);
  if (locations.error || stock.error || parts.error || photos.error) throw new Error("Could not load your storage locations.");
  const partById = new Map((parts.data ?? []).flatMap((p) => (p.id ? [[p.id, p] as const] : [])));
  const urls = await signedUrls(supabase, (photos.data ?? []).map((p) => p.path));

  const partsAt = (locationId: string | null) =>
    (stock.data ?? [])
      .filter((s) => s.location_id === locationId && partById.has(s.part_id))
      .map((s) => {
        const p = partById.get(s.part_id)!;
        return { partId: s.part_id, name: p.name ?? "", primaryNumber: p.primary_number, quantity: Number(s.quantity) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

  return {
    locations: (locations.data ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      description: l.description,
      notes: l.notes,
      version: l.version,
      photos: (photos.data ?? [])
        .filter((p) => p.location_id === l.id)
        .map((p): InventoryPhoto => ({ id: p.id, path: p.path, url: urls.get(p.path) ?? null, version: p.version })),
      parts: partsAt(l.id),
    })),
    unassigned: partsAt(null),
  };
}

/** The shopping list (not deleted), newest first within each status. */
export async function listShoppingItems(): Promise<ShoppingItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shopping_items")
    .select("id, name, part_number, part_id, quantity, quantity_received, status, notes, ordered_on, received_on, issue_id, plan_id, version, created_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load your shopping list.");
  const rows = data ?? [];
  const partIds = [...new Set(rows.flatMap((r) => (r.part_id ? [r.part_id] : [])))];
  const issueIds = [...new Set(rows.flatMap((r) => (r.issue_id ? [r.issue_id] : [])))];
  const planIds = [...new Set(rows.flatMap((r) => (r.plan_id ? [r.plan_id] : [])))];
  const [parts, issues, plans] = await Promise.all([
    partIds.length ? supabase.from("parts").select("id, name").in("id", partIds) : Promise.resolve({ data: [], error: null }),
    issueIds.length ? supabase.from("sled_issues").select("id, sled_id, title").in("id", issueIds) : Promise.resolve({ data: [], error: null }),
    planIds.length
      ? supabase.from("maintenance_plans").select("id, sled_id, task_id").in("id", planIds)
      : Promise.resolve({ data: [] as { id: string; sled_id: string; task_id: string }[], error: null }),
  ]);
  const taskIds = [...new Set((plans.data ?? []).map((p) => p.task_id))];
  const tasks = taskIds.length ? await supabase.from("maintenance_tasks").select("id, name").in("id", taskIds) : { data: [] };
  const partName = new Map((parts.data ?? []).map((p) => [p.id, p.name]));
  const issueById = new Map((issues.data ?? []).map((i) => [i.id, i]));
  const taskName = new Map((tasks.data ?? []).map((t) => [t.id, t.name]));
  const planById = new Map((plans.data ?? []).map((p) => [p.id, p]));

  return rows.map((r) => {
    const issue = r.issue_id ? issueById.get(r.issue_id) : undefined;
    const plan = r.plan_id ? planById.get(r.plan_id) : undefined;
    return {
      id: r.id,
      name: r.name,
      partNumber: r.part_number,
      partId: r.part_id,
      partName: r.part_id ? (partName.get(r.part_id) ?? null) : null,
      quantity: Number(r.quantity),
      quantityReceived: Number(r.quantity_received),
      status: r.status as ShoppingStatus,
      notes: r.notes,
      orderedOn: r.ordered_on,
      receivedOn: r.received_on,
      issue: issue ? { id: issue.id, sledId: issue.sled_id, title: issue.title } : null,
      plan: plan ? { id: plan.id, sledId: plan.sled_id, name: taskName.get(plan.task_id) ?? "Maintenance task" } : null,
      version: r.version,
    };
  });
}

/** Inventory parts with stock, for "Add from inventory" when logging a service (owner only). */
export async function listServicePartOptions(): Promise<ServicePartOption[]> {
  const supabase = await createClient();
  const [parts, stock, names] = await Promise.all([
    supabase.from("part_inventory").select("id, name, manufacturer, primary_number, unit_price").is("deleted_at", null).order("name"),
    supabase.from("part_stock").select("part_id, location_id, quantity"),
    locationNames(supabase),
  ]);
  if (parts.error || stock.error) throw new Error("Could not load your parts.");
  const byPart = stockLines(stock.data ?? [], names);
  return (parts.data ?? []).flatMap((p) =>
    p.id
      ? [
          {
            id: p.id,
            name: p.name ?? "",
            manufacturer: p.manufacturer,
            primaryNumber: p.primary_number,
            unitPrice: p.unit_price == null ? null : Number(p.unit_price),
            stock: byPart.get(p.id) ?? [],
          },
        ]
      : [],
  );
}

/**
 * Inventory status of service records (owner only; others see no stock
 * history): whether each deducted parts that are still deducted, and whether
 * returned parts can be deducted again.
 */
export async function serviceInventoryStatus(entryIds: string[]): Promise<Map<string, { deducted: number; returned: number }>> {
  const result = new Map<string, { deducted: number; returned: number }>();
  if (!entryIds.length) return result;
  const supabase = await createClient();
  const { data, error } = await supabase.from("part_transactions").select("id, entry_id, kind, reverses_id").in("entry_id", entryIds);
  if (error) return result;
  const reversed = new Set((data ?? []).flatMap((t) => (t.reverses_id ? [t.reverses_id] : [])));
  for (const t of data ?? []) {
    if (!t.entry_id || reversed.has(t.id)) continue;
    const row = result.get(t.entry_id) ?? { deducted: 0, returned: 0 };
    if (t.kind === "install") row.deducted += 1;
    if (t.kind === "return") row.returned += 1;
    result.set(t.entry_id, row);
  }
  return result;
}

export type DeletedServiceRecord = { id: string; title: string; performedOn: string; deletedAt: string; version: number };

/** A sled's service records in Recently Deleted (30 days), as RLS shows them. */
export async function listDeletedServiceRecords(sledId: string): Promise<DeletedServiceRecord[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_entries")
    .select("id, title, performed_on, deleted_at, version")
    .eq("sled_id", sledId)
    .not("deleted_at", "is", null)
    .gte("deleted_at", recoveryCutoff())
    .order("deleted_at", { ascending: false });
  if (error) return [];
  return (data ?? []).map((e) => ({ id: e.id, title: e.title, performedOn: e.performed_on, deletedAt: e.deleted_at ?? "", version: e.version }));
}
