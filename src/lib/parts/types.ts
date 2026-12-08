/** Parts Inventory (Migration 20, Stage 1). Shared by server and client code. */

export const PART_PHOTO_BUCKET = "part-photos";
export const MAX_INVENTORY_PHOTOS = 6;

export const CONDITIONS = ["new", "used", "rebuilt"] as const;
export type PartCondition = (typeof CONDITIONS)[number];
export const CONDITION_LABEL: Record<PartCondition, string> = { new: "New", used: "Used", rebuilt: "Rebuilt" };
/** Condition choices when adding stock ("" = not set). */
export const CONDITION_CHOICES = ["new", "used", "rebuilt", ""] as const;
export type ConditionChoice = (typeof CONDITION_CHOICES)[number];
export function conditionLabel(condition: PartCondition | "" | null | undefined): string {
  return condition ? CONDITION_LABEL[condition] : "Not set";
}
/**
 * New first, then not set (usually ordinary stock), Rebuilt and Used: the
 * order shown on cards and offered when logging a service.
 */
export function conditionRank(condition: PartCondition | "" | null | undefined): number {
  return condition === "new" ? 0 : condition === "rebuilt" ? 2 : condition === "used" ? 3 : 1;
}

export const NUMBER_KINDS = ["primary", "alternate", "oem", "aftermarket", "supersedes", "superseded_by"] as const;
export type NumberKind = (typeof NUMBER_KINDS)[number];
export const NUMBER_KIND_LABEL: Record<NumberKind, string> = {
  primary: "Primary",
  alternate: "Alternate",
  oem: "OEM",
  aftermarket: "Aftermarket",
  supersedes: "Supersedes",
  superseded_by: "Superseded by",
};

export const STOCK_STATUSES = ["out", "low", "ok"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];
export const STOCK_STATUS_LABEL: Record<StockStatus, string> = { out: "Out of stock", low: "Low stock", ok: "In stock" };

export const REMOVE_REASONS = ["installed", "sold", "damaged", "correction", "other"] as const;
export const ADD_REASONS = ["purchased", "correction", "other"] as const;
export type StockReason = "purchased" | "installed" | "sold" | "damaged" | "correction" | "other";
export const REASON_LABEL: Record<StockReason, string> = {
  purchased: "Purchased",
  installed: "Installed",
  sold: "Sold",
  damaged: "Damaged",
  correction: "Correction",
  other: "Other",
};

export type TransactionKind = "add" | "remove" | "transfer" | "receive" | "install" | "return";
export const TRANSACTION_LABEL: Record<TransactionKind, string> = {
  add: "Added",
  remove: "Removed",
  transfer: "Moved",
  receive: "Received",
  install: "Used in service",
  return: "Returned",
};

export const SHOPPING_STATUSES = ["need_to_order", "ordered", "received", "cancelled"] as const;
export type ShoppingStatus = (typeof SHOPPING_STATUSES)[number];
export const SHOPPING_STATUS_LABEL: Record<ShoppingStatus, string> = {
  need_to_order: "Need to order",
  ordered: "Ordered",
  received: "Received",
  cancelled: "Cancelled",
};

export const INVENTORY_VIEWS = ["cards", "compact"] as const;
export type InventoryView = (typeof INVENTORY_VIEWS)[number];

export type PartNumber = { id: string; number: string; kind: NumberKind; note: string | null };
export type VehicleFit = { id: string; yearFrom: number | null; yearTo: number | null; make: string; model: string | null };
export type StockLine = { locationId: string | null; location: string; quantity: number };
export type InventoryPhoto = { id: string; path: string; url: string | null; version: number };

/** A part as listed on the inventory page. */
export type InventoryPart = {
  id: string;
  name: string;
  manufacturer: string | null;
  category: string | null;
  condition: PartCondition | null;
  unitPrice: number | null;
  minQuantity: number | null;
  isUniversal: boolean;
  notes: string | null;
  version: number;
  /** Migration 21: the group root this record is another condition of (null = its own root). */
  variantOf: string | null;
  onHand: number;
  status: StockStatus;
  primaryNumber: string | null;
  numbers: PartNumber[];
  stock: StockLine[];
  sledIds: string[];
  vehicleFits: VehicleFit[];
  photoUrl: string | null;
};

/**
 * One inventory card: a part and its other condition records (New, Used,
 * Rebuilt, not set). The shared details are the root's; onHand, stock and
 * status are the group's totals. members: root first, then by condition.
 */
export type PartGroup = InventoryPart & { members: InventoryPart[] };

export type PartTransaction = {
  id: string;
  /** The condition record the change was made to. */
  condition: PartCondition | null;
  kind: TransactionKind;
  quantity: number;
  from: string | null;
  to: string | null;
  reason: StockReason | null;
  notes: string | null;
  occurredOn: string;
  createdAt: string;
  entry: { id: string; sledId: string; title: string } | null;
  shoppingItemId: string | null;
};

export type PartDetail = PartGroup & {
  photos: InventoryPhoto[];
  history: PartTransaction[];
  deletedAt: string | null;
};

export type StorageLocation = {
  id: string;
  name: string;
  description: string | null;
  notes: string | null;
  version: number;
  photos: InventoryPhoto[];
  parts: { partId: string; name: string; primaryNumber: string | null; condition: PartCondition | null; quantity: number }[];
};

export type ShoppingItem = {
  id: string;
  name: string;
  partNumber: string | null;
  partId: string | null;
  partName: string | null;
  quantity: number;
  quantityReceived: number;
  status: ShoppingStatus;
  notes: string | null;
  orderedOn: string | null;
  receivedOn: string | null;
  issue: { id: string; sledId: string; title: string } | null;
  plan: { id: string; sledId: string; name: string } | null;
  /** The snowmobile it is for (chosen, or the issue's or task's), or null for garage inventory. */
  sled: { id: string; name: string } | null;
  /** Chosen directly (not through an issue or task). */
  sledChosen: boolean;
  installedOn: string | null;
  version: number;
};

/** Outstanding parts for a snowmobile (informational; never affects ride readiness). */
export const ORDER_STAGES = ["need_to_order", "on_order", "awaiting_install"] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];
export const ORDER_STAGE_LABEL: Record<OrderStage, string> = {
  need_to_order: "Need to order",
  on_order: "On order",
  awaiting_install: "Received — awaiting installation",
};
export type SledOrder = {
  id: string;
  name: string;
  partNumber: string | null;
  stage: OrderStage;
  /** The quantity relevant to the stage (to order, still to come, or received). */
  quantity: number;
  received: number;
  version: number;
};

/** The outstanding stage of a shopping list item, or null when it isn't outstanding. */
export function orderStage(item: Pick<ShoppingItem, "status" | "quantity" | "quantityReceived" | "installedOn">): { stage: OrderStage; quantity: number } | null {
  if (item.status === "need_to_order") return { stage: "need_to_order", quantity: item.quantity };
  if (item.status === "ordered") return { stage: "on_order", quantity: Math.max(0, item.quantity - item.quantityReceived) };
  if (item.status === "received" && !item.installedOn) return { stage: "awaiting_install", quantity: item.quantityReceived || item.quantity };
  return null;
}

export type OwnedSled = { id: string; name: string };
export type LocationOption = { id: string; name: string };

/** An inventory part offered when logging a service, with its stock by location. */
export type ServicePartOption = {
  id: string;
  /** The inventory card (group root) this condition record belongs to. */
  groupId: string;
  condition: PartCondition | null;
  name: string;
  manufacturer: string | null;
  primaryNumber: string | null;
  unitPrice: number | null;
  stock: StockLine[];
};

/** Recently deleted (restorable) rows. */
export type DeletedRow = { id: string; name: string; deletedAt: string };

export function isInventoryView(value: unknown): value is InventoryView {
  return typeof value === "string" && (INVENTORY_VIEWS as readonly string[]).includes(value);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The inventory view, kept beside the Garage Board layout in user_preferences.garage_mode. */
export function inventoryViewFrom(garageMode: unknown): InventoryView {
  const view = asObject(garageMode).inventoryView;
  return isInventoryView(view) ? view : "cards";
}

export function withInventoryView(garageMode: unknown, view: InventoryView): Record<string, unknown> {
  return { ...asObject(garageMode), inventoryView: view };
}

/** Lower case, without spaces or hyphens (as the database compares part numbers). */
export function normalizePartNumber(value: string): string {
  return value.replace(/[\s-]+/g, "").toLowerCase();
}

/** Quantities are numeric(10,2): show whole numbers without decimals. */
export function formatQuantity(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
}

/** out: nothing on hand; low: a minimum is set and stock is at or below it. */
export function stockStatus(onHand: number, minQuantity: number | null): StockStatus {
  if (onHand <= 0) return "out";
  if (minQuantity != null && onHand <= minQuantity) return "low";
  return "ok";
}

export function vehicleFitLabel(fit: Pick<VehicleFit, "yearFrom" | "yearTo" | "make" | "model">): string {
  const years =
    fit.yearFrom && fit.yearTo
      ? fit.yearFrom === fit.yearTo
        ? `${fit.yearFrom}`
        : `${fit.yearFrom}–${fit.yearTo}`
      : fit.yearFrom
        ? `${fit.yearFrom}+`
        : fit.yearTo
          ? `up to ${fit.yearTo}`
          : "";
  return [years, fit.make, fit.model].filter(Boolean).join(" ");
}

export type InventoryFilters = {
  query: string;
  manufacturer: string;
  category: string;
  /** "" | "universal" | "unassigned" (no compatibility) | "sled:<id>" | "ymm:<label>" */
  fit: string;
  /** "" | "unassigned" | location id */
  location: string;
  condition: string;
  status: string;
};

export const NO_FILTERS: InventoryFilters = {
  query: "",
  manufacturer: "",
  category: "",
  fit: "",
  location: "",
  condition: "",
  status: "",
};

/** Sums stock lines by location (Unassigned first, then by name). */
export function mergeStock(lines: StockLine[]): StockLine[] {
  const byLocation = new Map<string, StockLine>();
  for (const line of lines) {
    const k = line.locationId ?? "";
    const prev = byLocation.get(k);
    byLocation.set(k, prev ? { ...prev, quantity: Math.round((prev.quantity + line.quantity) * 100) / 100 } : { ...line });
  }
  return [...byLocation.values()].sort((a, b) =>
    a.locationId == null ? -1 : b.locationId == null ? 1 : a.location.localeCompare(b.location),
  );
}

/**
 * Inventory cards: each part with its other condition records. Records are
 * grouped only through variantOf (set when stock of another condition is
 * added to a part), never because their numbers match.
 */
export function groupParts(parts: InventoryPart[]): PartGroup[] {
  const ids = new Set(parts.map((p) => p.id));
  const members = new Map<string, InventoryPart[]>();
  for (const p of parts) {
    const root = p.variantOf && ids.has(p.variantOf) ? p.variantOf : p.id;
    members.set(root, [...(members.get(root) ?? []), p]);
  }
  return parts.flatMap((p) => {
    const list = members.get(p.id);
    if (!list) return [];
    return [groupOf(p, list)];
  });
}

/** The card for a root and its records. */
export function groupOf(root: InventoryPart, records: InventoryPart[]): PartGroup {
  const others = records.filter((m) => m.id !== root.id).sort((a, b) => conditionRank(a.condition) - conditionRank(b.condition));
  const all = [root, ...others];
  const onHand = Math.round(all.reduce((sum, m) => sum + m.onHand, 0) * 100) / 100;
  return {
    ...root,
    onHand,
    status: stockStatus(onHand, root.minQuantity),
    stock: mergeStock(all.flatMap((m) => m.stock)),
    members: all,
  };
}

/** The members of a group by condition, for display (only those with stock, unless all are empty). */
export function conditionBreakdown(group: PartGroup): { member: InventoryPart; label: string }[] {
  const sorted = [...group.members].sort((a, b) => conditionRank(a.condition) - conditionRank(b.condition));
  const withStock = sorted.filter((m) => m.onHand > 0);
  return (withStock.length ? withStock : sorted).map((member) => ({ member, label: conditionLabel(member.condition) }));
}

/** Search (name, manufacturer, any part number) and filters, in the browser. */
export function filterParts<T extends InventoryPart & { members?: InventoryPart[] }>(parts: T[], f: InventoryFilters): T[] {
  const q = f.query.trim().toLowerCase();
  const qNumber = normalizePartNumber(q);
  return parts.filter((p) => {
    if (q) {
      const inText = p.name.toLowerCase().includes(q) || (p.manufacturer ?? "").toLowerCase().includes(q);
      const inNumbers = qNumber !== "" && p.numbers.some((n) => normalizePartNumber(n.number).includes(qNumber));
      if (!inText && !inNumbers) return false;
    }
    if (f.manufacturer && (p.manufacturer ?? "") !== f.manufacturer) return false;
    if (f.category && (p.category ?? "") !== f.category) return false;
    if (f.condition && !(p.members ?? [p]).some((m) => (m.condition ?? "") === (f.condition === "unset" ? "" : f.condition))) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.location) {
      const id = f.location === "unassigned" ? null : f.location;
      if (!p.stock.some((s) => s.locationId === id)) return false;
    }
    if (f.fit) {
      if (f.fit === "universal" && !p.isUniversal) return false;
      if (f.fit === "unassigned" && (p.isUniversal || p.sledIds.length || p.vehicleFits.length)) return false;
      if (f.fit.startsWith("sled:") && !p.isUniversal && !p.sledIds.includes(f.fit.slice(5))) return false;
      if (f.fit.startsWith("ymm:") && !p.isUniversal && !p.vehicleFits.some((v) => vehicleFitLabel(v) === f.fit.slice(4)))
        return false;
    }
    return true;
  });
}

export type ConditionStock = { condition: PartCondition | null; stock: StockLine[] };

/**
 * Where to put stock of a condition: the places that already hold that
 * condition (most first), then the places holding the part's other
 * conditions (quantity 0 = none of this condition there).
 */
export function recommendedLocations(records: ConditionStock[], condition: PartCondition | "" | null): StockLine[] {
  const total = (lines: StockLine[]) => {
    const byPlace = new Map<string, StockLine>();
    for (const l of lines) {
      if (l.quantity <= 0) continue;
      const k = l.locationId ?? "";
      const prev = byPlace.get(k);
      byPlace.set(k, { ...l, quantity: (prev?.quantity ?? 0) + l.quantity });
    }
    return [...byPlace.values()].sort((a, b) => b.quantity - a.quantity);
  };
  const wanted = condition ?? "";
  const same = total(records.filter((r) => (r.condition ?? "") === wanted).flatMap((r) => r.stock));
  const other = total(records.filter((r) => (r.condition ?? "") !== wanted).flatMap((r) => r.stock)).filter(
    (l) => !same.some((s) => s.locationId === l.locationId),
  );
  return [...same, ...other.map((l) => ({ ...l, quantity: 0 }))];
}
