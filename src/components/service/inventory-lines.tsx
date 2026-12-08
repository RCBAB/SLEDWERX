"use client";

import { PackageSearch, X } from "lucide-react";
import { useState } from "react";

import { loadServicePartOptions } from "@/app/garage/parts/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { conditionLabel, formatQuantity, type ServicePartOption } from "@/lib/parts/types";
import { formatUsd } from "@/lib/service/costs";

import { InventoryPicker, withoutChosen, type InventoryChoice } from "./inventory-picker";

/** A part chosen from inventory for a record that isn't saved yet. */
export type InventoryLine = {
  key: string;
  part: ServicePartOption;
  locationId: string;
  location: string;
  quantity: number;
  deduct: boolean;
};

/** The line's name on the record: the condition stays with it, e.g. "Drive belt (Used)". */
export function inventoryLineName(part: ServicePartOption) {
  return part.condition ? `${part.name} (${conditionLabel(part.condition)})` : part.name;
}

/** Lines as service record part lines (partItemSchema), for a hidden "parts" field. */
export function inventoryLinesJson(lines: InventoryLine[]) {
  return JSON.stringify(
    lines.map((l) => ({
      name: inventoryLineName(l.part),
      partNumber: l.part.primaryNumber ?? undefined,
      brand: l.part.manufacturer ?? undefined,
      quantity: l.quantity,
      // D3: the part's price becomes the record's cost once, here; adding stock never was an expense.
      unitCost: l.part.unitPrice ?? undefined,
      partId: l.part.id,
      locationId: l.locationId || undefined,
      deduct: l.deduct,
    })),
  );
}

let lineCounter = 0;

/** A chosen source as a line. */
export function toInventoryLine(choice: InventoryChoice): InventoryLine {
  const where = choice.part.stock.find((s) => (s.locationId ?? "") === choice.locationId);
  lineCounter += 1;
  return {
    key: `line-${lineCounter}`,
    part: choice.part,
    locationId: choice.locationId,
    location: where?.location ?? "Unassigned",
    quantity: Number(choice.quantity.replace(/,/g, "")),
    deduct: choice.deduct,
  };
}

/** Loads the owner's inventory the first time it's needed. */
export function useInventoryOptions() {
  const [parts, setParts] = useState<ServicePartOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function load() {
    if (parts) return parts;
    setLoading(true);
    setError(null);
    const result = await loadServicePartOptions().catch(() => ({ parts: [], error: "Your inventory could not be loaded. Try again." }));
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return null;
    }
    setParts(result.parts);
    return result.parts;
  }
  return { parts, loading, error, load };
}

/**
 * The chosen inventory lines, each removable, and "Add from inventory".
 * Lives inside a form (the hidden "parts" field), while the picker itself is
 * shown by the parent outside the form (forms can't be nested).
 */
export function InventoryLinesSection({
  lines,
  onRemove,
  onAdd,
  loading,
  error,
  big = false,
  title = "Parts from inventory (optional)",
  hint = "Parts you used from your inventory are saved on the service record and deducted when you save. Leave empty to save as usual.",
}: {
  lines: InventoryLine[];
  onRemove: (key: string) => void;
  onAdd: () => void;
  loading: boolean;
  error: string | null;
  big?: boolean;
  title?: string;
  hint?: string;
}) {
  return (
    <fieldset className="space-y-3" data-testid="inventory-lines">
      <legend className="mb-1 text-sm font-medium text-foreground/90">{title}</legend>
      <p className="text-sm text-muted">{hint}</p>
      <input type="hidden" name="parts" value={inventoryLinesJson(lines)} />
      {error ? <Alert tone="error">{error}</Alert> : null}
      {lines.length ? (
        <ul className="space-y-2">
          {lines.map((l) => (
            <li
              key={l.key}
              className="flex items-start justify-between gap-3 rounded-xl border border-sky-400/30 bg-sky-400/5 px-3 py-2"
              data-testid="inventory-line"
            >
              <span className="min-w-0 text-sm">
                <span className="block font-semibold">{inventoryLineName(l.part)}</span>
                <span className="block text-muted">
                  {formatQuantity(l.quantity)} from {l.location}
                  {l.deduct ? " · will be deducted" : " · not deducted"}
                  {l.part.unitPrice != null ? ` · ${formatUsd(l.part.unitPrice)} each` : ""}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onRemove(l.key)}
                className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-white/10 hover:text-foreground"
                aria-label={`Remove ${inventoryLineName(l.part)}`}
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Button type="button" variant="secondary" size={big ? "lg" : "md"} className={cn(big && "h-14")} onClick={onAdd} disabled={loading}>
        <PackageSearch aria-hidden className="size-4" />
        {loading ? "Loading inventory…" : lines.length ? "Add another part" : "Add from inventory"}
      </Button>
    </fieldset>
  );
}

/**
 * State for a completion window with optional inventory lines: the lines, and
 * whether the picker (shown instead of the form, as a sibling) is open.
 */
export function useInventoryLines() {
  const options = useInventoryOptions();
  const [lines, setLines] = useState<InventoryLine[]>([]);
  const [picking, setPicking] = useState(false);
  const [pickSession, setPickSession] = useState(0);
  async function startPicking() {
    const parts = await options.load();
    if (!parts) return;
    setPickSession((n) => n + 1);
    setPicking(true);
  }
  const available = options.parts
    ? withoutChosen(
        options.parts,
        lines.map((l) => ({ partId: l.part.id, locationId: l.locationId, quantity: l.quantity, deduct: l.deduct })),
      )
    : [];
  const picker = picking ? (
    <InventoryPicker
      key={pickSession}
      parts={available}
      onAdd={(choice) => {
        setLines((ls) => [...ls, toInventoryLine(choice)]);
        setPicking(false);
      }}
      onCancel={() => setPicking(false)}
    />
  ) : null;
  return {
    lines,
    picking,
    picker,
    startPicking,
    remove: (key: string) => setLines((ls) => ls.filter((l) => l.key !== key)),
    loading: options.loading,
    error: options.error,
  };
}
