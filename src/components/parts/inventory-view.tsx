"use client";

import { AlertTriangle, Package, Search, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";

import { addShoppingItem, saveInventoryView, type PartsActionState } from "@/app/garage/parts/actions";
import { Segmented } from "@/components/board/segmented";
import { Sheet } from "@/components/board/sheet";
import { cn } from "@/components/ui/cn";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatUsd } from "@/lib/service/costs";
import {
  CONDITION_LABEL,
  CONDITIONS,
  conditionBreakdown,
  filterParts,
  formatQuantity,
  NO_FILTERS,
  STOCK_STATUS_LABEL,
  STOCK_STATUSES,
  vehicleFitLabel,
  type InventoryFilters,
  type InventoryPart,
  type InventoryView as View,
  type PartGroup,
  type LocationOption,
  type OwnedSled,
} from "@/lib/parts/types";

import { StockBadge } from "./shared";
import { card } from "./styles";

const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));

/** The inventory: restock alerts, search, filters, and Cards or Compact. */
export function InventoryView({
  parts,
  locations,
  sleds,
  initialView,
}: {
  parts: PartGroup[];
  locations: LocationOption[];
  sleds: OwnedSled[];
  initialView: View;
}) {
  const [view, setView] = useState<View>(initialView);
  const [filters, setFilters] = useState<InventoryFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [restock, setRestock] = useState<InventoryPart | null>(null);
  const shown = useMemo(() => filterParts(parts, filters), [parts, filters]);
  const alerts = parts.filter((p) => p.status !== "ok" && p.minQuantity != null);
  const set = (change: Partial<InventoryFilters>) => setFilters((f) => ({ ...f, ...change }));
  const active = Object.entries(filters).filter(([k, v]) => k !== "query" && v).length;

  const manufacturers = unique(parts.map((p) => p.manufacturer));
  const categories = unique(parts.map((p) => p.category));
  const ymm = unique(parts.flatMap((p) => p.vehicleFits.map(vehicleFitLabel)));

  return (
    <div className="space-y-6">
      {alerts.length ? (
        <section aria-labelledby="restock-heading" className="rounded-2xl border border-amber-400/30 bg-amber-400/5 p-4" data-testid="restock-alerts">
          <h2 id="restock-heading" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.2em] text-amber-300">
            <AlertTriangle aria-hidden className="size-4" />
            Restock ({alerts.length})
          </h2>
          <ul className="mt-3 divide-y divide-white/10">
            {alerts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <Link href={`/garage/parts/${p.id}`} className="card-title font-semibold underline-offset-4 hover:underline">
                    {p.name}
                  </Link>
                  <span className="card-detail block text-muted">
                    {formatQuantity(p.onHand)} on hand · minimum {formatQuantity(p.minQuantity)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <StockBadge status={p.status} />
                  <Button type="button" variant="secondary" onClick={() => setRestock(p)}>
                    <ShoppingCart aria-hidden className="size-4" />
                    Add to shopping list
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-0 flex-1 basis-64">
          <span className="sr-only">Search parts</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search by name or any part number"
            className="block h-12 w-full rounded-lg border border-white/15 bg-black/30 pl-10 pr-3 text-base placeholder:text-muted focus:outline-2 focus:outline-accent"
          />
        </label>
        <Button type="button" variant="secondary" size="lg" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          Filters{active ? ` (${active})` : ""}
        </Button>
        <div className="w-56">
          <Segmented<View>
            legend="View"
            legendHidden
            name="inventoryView"
            value={view}
            onChange={(next) => {
              setView(next);
              void saveInventoryView(next);
            }}
            options={[
              { value: "cards", label: "Cards" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </div>
      </div>

      {showFilters ? (
        <div className={cn(card, "grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3")} data-testid="inventory-filters">
          <SelectField label="Manufacturer" name="fManufacturer" value={filters.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })}>
            <option value="">Any</option>
            {manufacturers.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </SelectField>
          <SelectField label="Category" name="fCategory" value={filters.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="">Any</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <SelectField label="Fits" name="fFit" value={filters.fit} onChange={(e) => set({ fit: e.target.value })}>
            <option value="">Anything</option>
            {sleds.map((s) => (
              <option key={s.id} value={`sled:${s.id}`}>
                {s.name}
              </option>
            ))}
            {ymm.map((y) => (
              <option key={y} value={`ymm:${y}`}>
                {y}
              </option>
            ))}
            <option value="universal">Universal</option>
            <option value="unassigned">No compatibility set</option>
          </SelectField>
          <SelectField label="Location" name="fLocation" value={filters.location} onChange={(e) => set({ location: e.target.value })}>
            <option value="">Anywhere</option>
            <option value="unassigned">Unassigned</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Condition" name="fCondition" value={filters.condition} onChange={(e) => set({ condition: e.target.value })}>
            <option value="">Any</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
            <option value="unset">Not set</option>
          </SelectField>
          <SelectField label="Stock" name="fStatus" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">Any</option>
            {STOCK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STOCK_STATUS_LABEL[s]}
              </option>
            ))}
          </SelectField>
          {active ? (
            <Button type="button" variant="ghost" onClick={() => setFilters((f) => ({ ...NO_FILTERS, query: f.query }))} className="self-end">
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : null}

      <p className="text-sm text-muted" aria-live="polite">
        {shown.length === parts.length ? `${parts.length} ${parts.length === 1 ? "part" : "parts"}` : `${shown.length} of ${parts.length} parts`}
      </p>

      {!parts.length ? (
        <div className={cn(card, "p-8 text-center")}>
          <Package aria-hidden className="mx-auto size-10 text-muted" />
          <p className="mt-3 text-muted">No parts yet. Use Quick Add to add your first part.</p>
        </div>
      ) : view === "cards" ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="inventory-cards">
          {shown.map((p) => (
            <li key={p.id}>
              <PartCard part={p} condition={filters.condition} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className={cn(card, "divide-y divide-white/10")} data-testid="inventory-compact">
          {shown.map((p) => (
            <li key={p.id}>
              <Link href={`/garage/parts/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-white/5">
                <span className="min-w-0 flex-1">
                  <span className="card-title block truncate font-semibold">{p.name}</span>
                  <span className="card-detail block truncate text-muted">{[p.primaryNumber, p.manufacturer, p.stock.map((s) => s.location).join(", ")].filter(Boolean).join(" · ")}</span>
                  <ConditionSummary group={p} condition={filters.condition} compact />
                </span>
                {p.status !== "ok" ? <StockBadge status={p.status} /> : null}
                <span className="w-14 text-right font-display text-xl font-bold tabular-nums">{formatQuantity(p.onHand)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={restock !== null} onClose={() => setRestock(null)} title="Add to shopping list" description={restock?.name}>
        {restock ? <RestockForm part={restock} onDone={() => setRestock(null)} /> : null}
      </Sheet>
    </div>
  );
}

const matchesCondition = (member: InventoryPart, condition: string) =>
  !condition || (member.condition ?? "") === (condition === "unset" ? "" : condition);

/**
 * New, Used, Rebuilt and not set, each with its quantity (and on cards its
 * locations). With a condition filter, that condition stands out.
 */
function ConditionSummary({ group, condition, compact }: { group: PartGroup; condition: string; compact?: boolean }) {
  const lines = conditionBreakdown(group);
  if (group.members.length < 2 && !group.condition) return null;
  if (compact) {
    return (
      <span className="card-detail block truncate" data-testid="condition-summary">
        {lines.map(({ member, label }, i) => (
          <span key={member.id} className={cn(matchesCondition(member, condition) ? "font-semibold text-foreground" : "text-muted")}>
            {i ? " · " : ""}
            {label} {formatQuantity(member.onHand)}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="block space-y-0.5 pt-1" data-testid="condition-summary">
      {lines.map(({ member, label }) => (
        <span key={member.id} className={cn("card-detail block", matchesCondition(member, condition) ? "" : "opacity-50")}>
          <span className="font-semibold">{label}</span> <span className="tabular-nums">{formatQuantity(member.onHand)}</span>
          {member.stock.length ? <span className="text-muted"> · {member.stock.map((s) => `${s.location} ${formatQuantity(s.quantity)}`).join(", ")}</span> : null}
        </span>
      ))}
    </span>
  );
}

function PartCard({ part, condition }: { part: PartGroup; condition: string }) {
  const grouped = part.members.length > 1 || part.condition;
  return (
    <Link href={`/garage/parts/${part.id}`} className={cn(card, "flex h-full gap-3 p-4 hover:border-white/25")}>
      {part.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
        <img src={part.photoUrl} alt="" className="size-20 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-white/5">
          <Package aria-hidden className="size-8 text-muted" />
        </span>
      )}
      <span className="min-w-0 flex-1 space-y-1">
        <span className="card-title block font-semibold">{part.name}</span>
        {part.primaryNumber ? <span className="card-detail block font-mono text-muted">{part.primaryNumber}</span> : null}
        <span className="card-detail block text-muted">{[part.manufacturer, part.category].filter(Boolean).join(" · ")}</span>
        <span className="flex flex-wrap items-center gap-2 pt-1">
          <span className="font-display text-2xl font-bold tabular-nums">{formatQuantity(part.onHand)}</span>
          <span className="text-sm text-muted">{part.members.length > 1 ? "total on hand" : "on hand"}</span>
          {part.status !== "ok" ? <StockBadge status={part.status} /> : null}
          {part.unitPrice != null && part.members.length < 2 ? <span className="text-sm text-muted">· {formatUsd(part.unitPrice)}</span> : null}
        </span>
        {grouped ? (
          <ConditionSummary group={part} condition={condition} />
        ) : part.stock.length ? (
          <span className="card-detail block text-muted">{part.stock.map((s) => `${s.location} ${formatQuantity(s.quantity)}`).join(" · ")}</span>
        ) : null}
      </span>
    </Link>
  );
}

/** Restock alert → shopping list, with confirmation and a duplicate warning. */
export function RestockForm({ part, onDone }: { part: InventoryPart; onDone: () => void }) {
  const suggested = Math.max(1, (part.minQuantity ?? 0) - part.onHand + 1);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    const result = await addShoppingItem(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="partId" value={part.id} />
      <input type="hidden" name="name" value={part.name} />
      <input type="hidden" name="partNumber" value={part.primaryNumber ?? ""} />
      <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      <p className="text-sm text-muted">
        {formatQuantity(part.onHand)} on hand, minimum {formatQuantity(part.minQuantity)}.
      </p>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.duplicateOf && !allowDuplicate ? (
        <div className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4" role="alert">
          <p>
            “{state.duplicateOf}” is already on your shopping list. <Link href="/garage/parts/shopping" className="font-semibold underline">Open the list</Link>, or add it again.
          </p>
          <Button type="button" variant="secondary" onClick={() => setAllowDuplicate(true)}>
            Add it again
          </Button>
        </div>
      ) : null}
      <Field label="Quantity to order" name="quantity" inputMode="decimal" defaultValue={state.values?.quantity ?? String(suggested)} error={state.fieldErrors?.quantity?.[0]} />
      <SubmitButton pendingText="Adding…">{allowDuplicate ? "Add again to shopping list" : "Add to shopping list"}</SubmitButton>
    </form>
  );
}
