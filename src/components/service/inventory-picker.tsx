"use client";

import { PackageSearch } from "lucide-react";
import { useState } from "react";

import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import { CheckboxField, Field, SelectField } from "@/components/ui/field";
import { formatQuantity, normalizePartNumber, type ServicePartOption } from "@/lib/parts/types";

export type InventoryChoice = {
  part: ServicePartOption;
  locationId: string;
  quantity: string;
  deduct: boolean;
};

/**
 * "Add from inventory" when logging a service (the owner's own parts): pick
 * a part, the place it is taken from and the quantity. "Deduct from
 * inventory" is on by default; stock changes only when the service is saved.
 */
export function AddFromInventory({ parts, onAdd }: { parts: ServicePartOption[]; onAdd: (choice: InventoryChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [part, setPart] = useState<ServicePartOption | null>(null);
  const [locationId, setLocationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [deduct, setDeduct] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const n = normalizePartNumber(q);
  const shown = parts.filter((p) => !q || p.name.toLowerCase().includes(q) || (n && normalizePartNumber(p.primaryNumber ?? "").includes(n))).slice(0, 50);
  const onHand = part?.stock.find((s) => (s.locationId ?? "") === locationId)?.quantity ?? 0;

  function choose(p: ServicePartOption) {
    setPart(p);
    setLocationId(p.stock[0]?.locationId ?? "");
    setQuantity("1");
    setDeduct(p.stock.length > 0);
    setError(null);
  }

  function close() {
    setOpen(false);
    setPart(null);
    setQuery("");
  }

  function add() {
    if (!part) return;
    const qty = Number(quantity.replace(/,/g, ""));
    if (!Number.isFinite(qty) || qty <= 0) return setError("Enter a quantity.");
    if (deduct && qty > onHand) return setError(`Only ${formatQuantity(onHand)} on hand there. Choose another place, or don't deduct.`);
    onAdd({ part, locationId, quantity, deduct });
    close();
  }

  return (
    <>
      <Button type="button" variant="secondary" className="mt-3" onClick={() => setOpen(true)}>
        <PackageSearch aria-hidden className="size-4" />
        Add from inventory
      </Button>
      <Sheet open={open} onClose={close} title="Add from inventory" description={part ? part.name : "Choose a part from your inventory."}>
        {!part ? (
          <div className="space-y-3">
            <Field label="Search" name="inventorySearch" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or part number" autoComplete="off" />
            {shown.length ? (
              <ul className="max-h-80 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10" data-testid="inventory-picker">
                {shown.map((p) => {
                  const total = p.stock.reduce((sum, s) => sum + s.quantity, 0);
                  return (
                    <li key={p.id}>
                      <button type="button" onClick={() => choose(p)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/5">
                        <span className="min-w-0">
                          <span className="card-title block font-semibold">{p.name}</span>
                          {p.primaryNumber ? <span className="card-detail block text-muted">{p.primaryNumber}</span> : null}
                        </span>
                        <span className="shrink-0 text-sm tabular-nums text-muted">{formatQuantity(total)} on hand</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">No matching parts.</p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <SelectField label="Take from" name="inventoryLocation" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {part.stock.length ? null : <option value="">Unassigned (0 on hand)</option>}
              {part.stock.map((s) => (
                <option key={s.locationId ?? "unassigned"} value={s.locationId ?? ""}>
                  {s.location} ({formatQuantity(s.quantity)} on hand)
                </option>
              ))}
            </SelectField>
            <Field label="Quantity" name="inventoryQuantity" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} error={error ?? undefined} />
            <CheckboxField
              label="Deduct from inventory"
              name="inventoryDeduct"
              checked={deduct}
              onChange={(e) => setDeduct(e.target.checked)}
              hint="Removed from stock when the service is saved."
            />
            <div className="grid grid-cols-2 gap-3">
              <Button type="button" variant="secondary" size="lg" onClick={() => setPart(null)}>
                Back
              </Button>
              <Button type="button" size="lg" onClick={add}>
                Add part
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
