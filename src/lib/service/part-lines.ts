/** Service record part lines, as save_maintenance_entry expects them. */

export type PartInput = {
  id?: string;
  name: string;
  partNumber?: string;
  brand?: string;
  supplier?: string;
  quantity: number;
  unitCost?: number;
  partId?: string;
  locationId?: string;
  deduct?: boolean;
};

/**
 * Part lines as the database expects them. New records may take lines from
 * inventory (part_id) and deduct them; edits never change stock (D4), so the
 * inventory keys are sent only when the record is created.
 */
export function partsForDatabase(parts: PartInput[], { inventory = false } = {}) {
  return parts.map((p) => ({
    ...(p.id ? { id: p.id } : {}),
    name: p.name,
    part_number: p.partNumber ?? null,
    brand: p.brand ?? null,
    supplier: p.supplier ?? null,
    quantity: p.quantity,
    unit_cost: p.unitCost ?? null,
    ...(inventory && p.partId
      ? { part_id: p.partId, ...(p.deduct ? { deduct: true, location_id: p.locationId ?? null } : {}) }
      : {}),
  }));
}
