"use client";

import { ArrowLeftRight, Minus, Plus } from "lucide-react";
import { useActionState, useState } from "react";

import { changeStock, transferStock, type PartsActionState } from "@/app/garage/parts/actions";
import { Segmented } from "@/components/board/segmented";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  ADD_REASONS,
  conditionLabel,
  formatQuantity,
  REASON_LABEL,
  REMOVE_REASONS,
  type ConditionChoice,
  type LocationOption,
  type PartGroup,
  type StockLine,
  type StockReason,
} from "@/lib/parts/types";
import { useLocalToday, useTimeZone } from "@/lib/sleds/use-local-today";

import { AddStockForm } from "./add-stock";
import { LocationSelect, useRequestKey } from "./shared";

type Mode = "add" | "remove" | "transfer";
const TITLES: Record<Mode, string> = { add: "Add Stock", remove: "Remove Stock", transfer: "Transfer" };

/**
 * Add Stock / Remove Stock / Transfer buttons, large for the garage. Stock
 * is added, removed and moved by condition (New, Used, Rebuilt, not set).
 */
export function StockActions({ part, locations }: { part: PartGroup; locations: LocationOption[] }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const withStock = part.members.filter((m) => m.stock.some((s) => s.quantity > 0));
  const [memberId, setMemberId] = useState<string | null>(null);
  const member = withStock.find((m) => m.id === memberId) ?? withStock[0];
  const grouped = part.members.length > 1 || part.condition != null;
  const done = (message: string) => {
    setMode(null);
    setNotice(message);
  };
  return (
    <div className="space-y-3">
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Button type="button" size="lg" onClick={() => setMode("add")}>
          <Plus aria-hidden className="size-5" />
          Add
        </Button>
        <Button type="button" size="lg" variant="secondary" onClick={() => setMode("remove")} disabled={!withStock.length}>
          <Minus aria-hidden className="size-5" />
          Remove
        </Button>
        <Button type="button" size="lg" variant="secondary" onClick={() => setMode("transfer")} disabled={!withStock.length}>
          <ArrowLeftRight aria-hidden className="size-5" />
          Transfer
        </Button>
      </div>
      <Sheet open={mode !== null} onClose={() => setMode(null)} title={mode ? TITLES[mode] : ""} description={part.name}>
        {mode === "add" ? (
          <AddStockForm
            groupId={part.id}
            records={part.members}
            locations={locations}
            defaultCondition={(part.condition ?? "") as ConditionChoice}
            onDone={done}
          />
        ) : mode && member ? (
          <div className="space-y-4">
            {grouped ? (
              <Segmented<string>
                legend="Condition"
                name="memberChoice"
                value={member.id}
                onChange={setMemberId}
                big
                options={withStock.map((m) => ({ value: m.id, label: `${conditionLabel(m.condition)} (${formatQuantity(m.onHand)})` }))}
              />
            ) : null}
            {mode === "transfer" ? (
              <TransferForm key={member.id} partId={member.id} stock={member.stock} locations={locations} onDone={done} />
            ) : (
              <ChangeForm key={`${mode}-${member.id}`} change={mode} partId={member.id} stock={member.stock} locations={locations} onDone={done} />
            )}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

function DateAndNotes({ errors, values }: { errors: Partial<Record<string, string[]>>; values?: Record<string, string | undefined> }) {
  const today = useLocalToday();
  return (
    <details className="rounded-xl border border-white/10 p-3 text-sm" open={Boolean(errors.occurredOn || values?.notes)}>
      <summary className="cursor-pointer font-medium">Date and notes</summary>
      <div className="mt-3 space-y-4">
        <Field key={today} label="Date" name="occurredOn" type="date" max={today} defaultValue={values?.occurredOn ?? today} error={errors.occurredOn?.[0]} />
        <TextareaField label="Notes (optional)" name="notes" maxLength={2000} defaultValue={values?.notes ?? ""} error={errors.notes?.[0]} />
      </div>
    </details>
  );
}

function ChangeForm({
  change,
  partId,
  stock,
  locations,
  onDone,
}: {
  change: "add" | "remove";
  partId: string;
  stock: StockLine[];
  locations: LocationOption[];
  onDone: (message: string) => void;
}) {
  const timeZone = useTimeZone();
  const key = useRequestKey();
  const reasons = (change === "add" ? ADD_REASONS : REMOVE_REASONS) as readonly StockReason[];
  const [reason, setReason] = useState<StockReason>(reasons[0]);
  const firstWithStock = stock.find((s) => s.quantity > 0)?.locationId ?? "";
  const [location, setLocation] = useState(change === "remove" ? (firstWithStock ?? "") : "");
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await changeStock(prev, formData);
    if (result.ok) {
      key.reset();
      const where = [{ id: "", name: "Unassigned" }, ...locations].find((l) => l.id === location)?.name ?? "";
      onDone(`${change === "add" ? "Added" : "Removed"} ${formData.get("quantity")} ${change === "add" ? "to" : "from"} ${where}.`);
    }
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="partId" value={partId} />
      <input type="hidden" name="change" value={change} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Quantity" name="quantity" inputMode="decimal" autoComplete="off" defaultValue={state.values?.quantity ?? "1"} error={errors.quantity?.[0]} className="text-lg" />
      <LocationSelect
        label={change === "add" ? "Add to" : "Take from"}
        name="locationId"
        locations={locations}
        stock={stock}
        onlyWithStock={change === "remove"}
        value={location}
        onChange={setLocation}
      />
      <Segmented<StockReason>
        legend="Reason"
        name="reason"
        value={reason}
        onChange={setReason}
        big
        options={reasons.map((r) => ({ value: r, label: REASON_LABEL[r] }))}
        error={errors.reason?.[0]}
      />
      <DateAndNotes errors={errors} values={state.values} />
      <SubmitButton pendingText="Saving…">{change === "add" ? "Add Stock" : "Remove Stock"}</SubmitButton>
    </form>
  );
}

function TransferForm({
  partId,
  stock,
  locations,
  onDone,
}: {
  partId: string;
  stock: StockLine[];
  locations: LocationOption[];
  onDone: (message: string) => void;
}) {
  const timeZone = useTimeZone();
  const key = useRequestKey();
  const withStock = stock.filter((s) => s.quantity > 0);
  const [from, setFrom] = useState(withStock[0]?.locationId ?? "");
  const options = [{ id: "", name: "Unassigned" }, ...locations];
  const [to, setTo] = useState(options.find((o) => o.id !== from)?.id ?? "");
  const onHand = withStock.find((s) => (s.locationId ?? "") === from)?.quantity ?? 0;
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await transferStock(prev, formData);
    if (result.ok) {
      key.reset();
      const name = (id: string) => options.find((o) => o.id === id)?.name ?? "";
      onDone(`Moved ${formData.get("quantity")} from ${name(from)} to ${name(to)}.`);
    }
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="partId" value={partId} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <LocationSelect label="From" name="fromLocationId" locations={locations} stock={stock} onlyWithStock value={from} onChange={setFrom} />
      <LocationSelect label="To" name="toLocationId" locations={locations} value={to} onChange={setTo} error={errors.toLocationId?.[0]} />
      <Field
        label="Quantity"
        name="quantity"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={state.values?.quantity ?? formatQuantity(onHand)}
        key={from}
        hint={`${formatQuantity(onHand)} on hand there.`}
        error={errors.quantity?.[0]}
      />
      <DateAndNotes errors={errors} values={state.values} />
      <SubmitButton pendingText="Moving…">Transfer</SubmitButton>
    </form>
  );
}
