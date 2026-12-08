"use client";

import { useRef } from "react";

import { Badge } from "@/components/packages/flow-parts";
import { SelectField } from "@/components/ui/field";
import { formatQuantity, STOCK_STATUS_LABEL, type LocationOption, type StockLine, type StockStatus } from "@/lib/parts/types";
import { randomUuid } from "@/lib/uuid";

export { Badge };


/**
 * One idempotency key per submission attempt: created on first submit and
 * reused on retries (so a double tap or a retry is saved once), then
 * cleared after a success so the next entry gets a new one.
 */
export function useRequestKey() {
  const key = useRef<string | null>(null);
  return {
    get: () => (key.current ??= randomUuid()),
    reset: () => {
      key.current = null;
    },
  };
}

export function StockBadge({ status }: { status: StockStatus }) {
  if (status === "ok") return <Badge tone="green">{STOCK_STATUS_LABEL.ok}</Badge>;
  return <Badge tone={status === "out" ? "red" : "yellow"}>{STOCK_STATUS_LABEL[status]}</Badge>;
}

/** A storage location picker; "" is Unassigned. With stock, shows what is at each place. */
export function LocationSelect({
  label,
  name,
  locations,
  stock,
  value,
  defaultValue,
  onChange,
  error,
  hint,
  onlyWithStock,
}: {
  label: string;
  name: string;
  locations: LocationOption[];
  stock?: StockLine[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: string;
  hint?: string;
  onlyWithStock?: boolean;
}) {
  const onHand = (id: string | null) => stock?.find((s) => s.locationId === id)?.quantity ?? 0;
  const options = [{ id: "", name: "Unassigned" }, ...locations].filter((l) => !onlyWithStock || onHand(l.id || null) > 0);
  return (
    <SelectField
      label={label}
      name={name}
      value={value}
      defaultValue={value === undefined ? defaultValue : undefined}
      onChange={onChange ? (event) => onChange(event.target.value) : undefined}
      error={error}
      hint={hint}
    >
      {options.map((l) => (
        <option key={l.id || "unassigned"} value={l.id}>
          {l.name}
          {stock ? ` (${formatQuantity(onHand(l.id || null))} on hand)` : ""}
        </option>
      ))}
    </SelectField>
  );
}

/** Remembers the last storage location used on this device (Quick Add). */
export const LAST_LOCATION_KEY = "sledwerx.parts.lastLocation";

export function readLastLocation(): string {
  try {
    return window.localStorage.getItem(LAST_LOCATION_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeLastLocation(value: string) {
  try {
    window.localStorage.setItem(LAST_LOCATION_KEY, value);
  } catch {
    // Private browsing: nothing is remembered.
  }
}
