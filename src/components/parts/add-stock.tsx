"use client";

import { useActionState, useState } from "react";

import { addGroupStock, type PartsActionState } from "@/app/garage/parts/actions";
import { Segmented } from "@/components/board/segmented";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/components/ui/cn";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  ADD_REASONS,
  CONDITION_CHOICES,
  conditionLabel,
  formatQuantity,
  REASON_LABEL,
  recommendedLocations,
  type ConditionChoice,
  type ConditionStock,
  type LocationOption,
  type StockReason,
} from "@/lib/parts/types";
import { useLocalToday, useTimeZone } from "@/lib/sleds/use-local-today";

import { LocationSelect, readLastLocation, useRequestKey, writeLastLocation } from "./shared";

/**
 * Add stock to a part in a condition (New, Used, Rebuilt or not set), at a
 * recommended location or any other. The condition's record is created and
 * grouped under the part when it doesn't have one yet.
 */
export function AddStockForm({
  groupId,
  records,
  locations,
  defaultQuantity,
  defaultCondition,
  submitLabel = "Add Stock",
  onDone,
}: {
  groupId: string;
  records: ConditionStock[];
  locations: LocationOption[];
  defaultQuantity?: string;
  defaultCondition?: ConditionChoice;
  submitLabel?: string;
  onDone: (message: string) => void;
}) {
  const today = useLocalToday();
  const timeZone = useTimeZone();
  const key = useRequestKey();
  const [condition, setCondition] = useState<ConditionChoice>(defaultCondition ?? (records[0] ? (records[0].condition ?? "") : "new"));
  const [reason, setReason] = useState<StockReason>("purchased");
  const recommended = recommendedLocations(records, condition);
  const [chosen, setChosen] = useState<string | null>(null);
  const [last] = useState(() => {
    const id = readLastLocation();
    return locations.some((l) => l.id === id) ? id : "";
  });
  const fallback = recommended[0] ? (recommended[0].locationId ?? "") : last;
  const location = chosen ?? fallback;
  const name = (id: string) => [{ id: "", name: "Unassigned" }, ...locations].find((l) => l.id === id)?.name ?? "";

  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await addGroupStock(prev, formData);
    if (result.ok) {
      key.reset();
      writeLastLocation(location);
      onDone(`Added ${formData.get("quantity")} ${conditionLabel(condition || null)} to ${name(location)}.`);
    }
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-4" noValidate data-testid="add-stock-form">
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="timeZone" value={timeZone} />
      <input type="hidden" name="locationId" value={location} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Segmented<ConditionChoice>
        legend="Condition"
        name="condition"
        value={condition}
        onChange={(c) => {
          setCondition(c);
          setChosen(null);
        }}
        big
        options={CONDITION_CHOICES.map((c) => ({ value: c, label: conditionLabel(c || null) }))}
        error={errors.condition?.[0]}
      />
      <Field label="Quantity" name="quantity" inputMode="decimal" autoComplete="off" defaultValue={state.values?.quantity ?? defaultQuantity ?? "1"} error={errors.quantity?.[0]} className="text-lg" />
      <div className="space-y-2">
        {recommended.length ? (
          <div>
            <p className="mb-1.5 text-sm font-medium">Recommended location</p>
            <div className="flex flex-wrap gap-2" data-testid="recommended-locations">
              {recommended.map((l) => {
                const id = l.locationId ?? "";
                return (
                  <button
                    key={id || "unassigned"}
                    type="button"
                    aria-pressed={location === id}
                    onClick={() => setChosen(id)}
                    className={cn(
                      "min-h-11 rounded-xl border px-3 py-2 text-left text-sm",
                      location === id ? "border-accent bg-accent/15 font-semibold" : "border-white/15 bg-black/10 hover:border-white/30",
                    )}
                  >
                    {l.location}
                    <span className="block text-xs text-muted">
                      {l.quantity > 0 ? `${formatQuantity(l.quantity)} ${conditionLabel(condition || null)} here` : "Other conditions here"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <LocationSelect
          label={recommended.length ? "Or choose another location" : "Location"}
          name="locationChoice"
          locations={locations}
          value={location}
          onChange={setChosen}
        />
      </div>
      <Segmented<StockReason>
        legend="Reason"
        name="reason"
        value={reason}
        onChange={setReason}
        options={(ADD_REASONS as readonly StockReason[]).map((r) => ({ value: r, label: REASON_LABEL[r] }))}
        error={errors.reason?.[0]}
      />
      <details className="rounded-xl border border-white/10 p-3 text-sm" open={Boolean(errors.occurredOn || state.values?.notes)}>
        <summary className="cursor-pointer font-medium">Date and notes</summary>
        <div className="mt-3 space-y-4">
          <Field key={today} label="Date" name="occurredOn" type="date" max={today} defaultValue={state.values?.occurredOn ?? today} error={errors.occurredOn?.[0]} />
          <TextareaField label="Notes (optional)" name="notes" maxLength={2000} defaultValue={state.values?.notes ?? ""} error={errors.notes?.[0]} />
        </div>
      </details>
      <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
    </form>
  );
}
