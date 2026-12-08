"use client";

import { PackageSearch } from "lucide-react";
import { useState } from "react";

import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CheckboxField, Field } from "@/components/ui/field";
import { conditionLabel, conditionRank, formatQuantity, normalizePartNumber, type ServicePartOption } from "@/lib/parts/types";

export type InventoryChoice = {
  part: ServicePartOption;
  locationId: string;
  quantity: string;
  deduct: boolean;
};

type Group = { id: string; name: string; primaryNumber: string | null; records: ServicePartOption[]; total: number };
type Source = { part: ServicePartOption; locationId: string; location: string; quantity: number };

/** One row per inventory card, its conditions New first. */
function groupOptions(parts: ServicePartOption[]): Group[] {
  const groups = new Map<string, Group>();
  for (const p of parts) {
    const g = groups.get(p.groupId) ?? { id: p.groupId, name: p.name, primaryNumber: p.primaryNumber, records: [], total: 0 };
    g.records.push(p);
    g.total += p.stock.reduce((sum, s) => sum + s.quantity, 0);
    if (p.id === p.groupId) g.primaryNumber = p.primaryNumber;
    groups.set(p.groupId, g);
  }
  for (const g of groups.values()) g.records.sort((a, b) => conditionRank(a.condition) - conditionRank(b.condition));
  return [...groups.values()];
}

/** Every condition and place with stock, New first; or the records with none. */
function sourcesOf(group: Group): Source[] {
  const withStock = group.records.flatMap((part) =>
    part.stock
      .filter((s) => s.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .map((s) => ({ part, locationId: s.locationId ?? "", location: s.location, quantity: s.quantity })),
  );
  return withStock.length ? withStock : group.records.map((part) => ({ part, locationId: "", location: "Unassigned", quantity: 0 }));
}

/**
 * "Add from inventory" when logging a service (the owner's own parts): pick
 * a part, then the condition and place it is taken from (New first; Used and
 * Rebuilt can be chosen), and the quantity. "Deduct from inventory" is on by
 * default; stock changes only when the service is saved.
 */
export function AddFromInventory({ parts, onAdd }: { parts: ServicePartOption[]; onAdd: (choice: InventoryChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<Group | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [deduct, setDeduct] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const n = normalizePartNumber(q);
  const groups = groupOptions(parts);
  const shown = groups
    .filter((g) => !q || g.name.toLowerCase().includes(q) || (n && g.records.some((r) => normalizePartNumber(r.primaryNumber ?? "").includes(n))))
    .slice(0, 50);
  const sources = group ? sourcesOf(group) : [];

  function choose(g: Group) {
    const first = sourcesOf(g)[0] ?? null;
    setGroup(g);
    setSource(first);
    setQuantity("1");
    setDeduct(Boolean(first && first.quantity > 0));
    setError(null);
  }

  function close() {
    setOpen(false);
    setGroup(null);
    setSource(null);
    setQuery("");
  }

  function add() {
    if (!source) return;
    const qty = Number(quantity.replace(/,/g, ""));
    if (!Number.isFinite(qty) || qty <= 0) return setError("Enter a quantity.");
    if (deduct && qty > source.quantity) return setError(`Only ${formatQuantity(source.quantity)} on hand there. Choose another, or don't deduct.`);
    onAdd({ part: source.part, locationId: source.locationId, quantity, deduct });
    close();
  }

  return (
    <>
      <Button type="button" variant="secondary" className="mt-3" onClick={() => setOpen(true)}>
        <PackageSearch aria-hidden className="size-4" />
        Add from inventory
      </Button>
      <Sheet open={open} onClose={close} title="Add from inventory" description={group ? group.name : "Choose a part from your inventory."}>
        {!group ? (
          <div className="space-y-3">
            <Field label="Search" name="inventorySearch" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or part number" autoComplete="off" />
            {shown.length ? (
              <ul className="max-h-80 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10" data-testid="inventory-picker">
                {shown.map((g) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => choose(g)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/5">
                      <span className="min-w-0">
                        <span className="card-title block font-semibold">{g.name}</span>
                        {g.primaryNumber ? <span className="card-detail block text-muted">{g.primaryNumber}</span> : null}
                        {g.records.some((r) => r.condition) ? (
                          <span className="card-detail block text-muted">
                            {g.records.map((r) => `${conditionLabel(r.condition)} ${formatQuantity(r.stock.reduce((sum, s) => sum + s.quantity, 0))}`).join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-sm tabular-nums text-muted">{formatQuantity(g.total)} on hand</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No matching parts.</p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Take from</legend>
              <div className="space-y-2" data-testid="inventory-sources">
                {sources.map((s) => {
                  const selected = source?.part.id === s.part.id && source.locationId === s.locationId;
                  return (
                    <label
                      key={`${s.part.id}-${s.locationId}`}
                      className={cn(
                        "flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2",
                        selected ? "border-accent bg-accent/15" : "border-white/15 bg-black/10 hover:border-white/30",
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="inventorySource"
                          className="size-5 accent-[var(--color-accent)]"
                          checked={selected}
                          onChange={() => {
                            setSource(s);
                            setDeduct(s.quantity > 0);
                            setError(null);
                          }}
                        />
                        <span>
                          <span className="block font-semibold">{conditionLabel(s.part.condition)}</span>
                          <span className="card-detail block text-muted">{s.location}</span>
                        </span>
                      </span>
                      <span className="text-sm tabular-nums">{formatQuantity(s.quantity)} on hand</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <Field label="Quantity" name="inventoryQuantity" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} error={error ?? undefined} />
            <CheckboxField
              label="Deduct from inventory"
              name="inventoryDeduct"
              checked={deduct}
              onChange={(e) => setDeduct(e.target.checked)}
              hint="Removed from stock when the service is saved."
            />
            <div className="grid grid-cols-2 gap-3">
              <Button type="button" variant="secondary" size="lg" onClick={() => setGroup(null)}>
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
