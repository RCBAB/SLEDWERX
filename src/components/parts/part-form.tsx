"use client";

import { Plus, Trash2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";

import { changeStock, savePart, type PartMatch, type PartsActionState } from "@/app/garage/parts/actions";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { CheckboxField, Field, SelectField, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  CONDITION_LABEL,
  CONDITIONS,
  formatQuantity,
  NUMBER_KIND_LABEL,
  NUMBER_KINDS,
  type InventoryPart,
  type LocationOption,
  type NumberKind,
  type OwnedSled,
} from "@/lib/parts/types";
import { useLocalToday, useTimeZone } from "@/lib/sleds/use-local-today";
import { randomUuid } from "@/lib/uuid";

import { LocationSelect, readLastLocation, useRequestKey, writeLastLocation } from "./shared";
import { sectionTitle } from "./styles";

type NumberRow = { key: string; number: string; kind: NumberKind; note: string };
type FitRow = { key: string; yearFrom: string; yearTo: string; make: string; model: string };

/**
 * The duplicate part number warning: add the stock to the part that already
 * has the number, or create a separate part anyway.
 */
function DuplicateWarning({
  matches,
  quantity,
  locationId,
  onSeparate,
  onAdded,
}: {
  matches: PartMatch[];
  quantity?: string;
  locationId?: string;
  onSeparate: () => void;
  onAdded: (partId: string, message: string) => void;
}) {
  const today = useLocalToday();
  const timeZone = useTimeZone();
  const key = useRequestKey();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasQuantity = Boolean(quantity && Number(quantity.replace(/,/g, "")) > 0);

  async function addTo(match: PartMatch) {
    setBusy(match.partId);
    setError(null);
    const data = new FormData();
    data.set("partId", match.partId);
    data.set("idempotencyKey", key.get());
    data.set("change", "add");
    data.set("quantity", quantity ?? "");
    data.set("locationId", locationId ?? "");
    data.set("reason", "purchased");
    data.set("occurredOn", today);
    data.set("timeZone", timeZone);
    const result = await changeStock({}, data);
    setBusy(null);
    if (result.ok) {
      key.reset();
      onAdded(match.partId, `Added ${quantity} to ${match.partName}.`);
    } else setError(result.error ?? "The stock couldn't be added.");
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4" role="alert" data-testid="duplicate-warning">
      <p className="font-semibold">This part number is already in your inventory.</p>
      <ul className="space-y-2">
        {matches.map((m) => (
          <li key={m.partId} className="flex flex-wrap items-center justify-between gap-2">
            <span className="card-detail">
              <Link href={`/garage/parts/${m.partId}`} className="font-semibold underline-offset-4 hover:underline">
                {m.partName}
              </Link>{" "}
              · {m.matchedNumber} · {formatQuantity(m.onHand)} on hand
            </span>
            {hasQuantity ? (
              <Button type="button" size="md" onClick={() => addTo(m)} disabled={busy !== null}>
                {busy === m.partId ? "Adding…" : "Add stock to this part"}
              </Button>
            ) : (
              <ButtonLink href={`/garage/parts/${m.partId}`} variant="secondary">
                Open this part
              </ButtonLink>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className="text-sm text-accent-hot">{error}</p> : null}
      <Button type="button" variant="secondary" onClick={onSeparate} disabled={busy !== null}>
        Create a separate part
      </Button>
    </div>
  );
}

/** Quick Add: name, number, quantity and location, with Save & Add Another. */
export function QuickAddButton({ locations, className }: { locations: LocationOption[]; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="lg" onClick={() => setOpen(true)} className={className}>
        <Zap aria-hidden className="size-4" />
        Quick Add
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Quick Add" description="Add a part and its stock. Add details later.">
        <QuickAddForm locations={locations} onClose={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

function QuickAddForm({ locations, onClose }: { locations: LocationOption[]; onClose: () => void }) {
  const key = useRequestKey();
  const formRef = useRef<HTMLFormElement>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [location, setLocation] = useState(() => {
    const last = readLastLocation();
    return locations.some((l) => l.id === last) ? last : "";
  });
  const [remember, setRemember] = useState(true);
  const next = useRef<"close" | "another">("close");

  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const number = String(formData.get("number") ?? "").trim();
    formData.set("numbers", JSON.stringify(number ? [{ number, kind: "primary" }] : []));
    const result = await savePart(prev, formData);
    if (result.ok) finish(`${formData.get("name")} was added.`);
    return result;
  }, {});

  function finish(message: string) {
    key.reset();
    setAllowDuplicate(false);
    if (remember) writeLastLocation(location);
    if (next.current === "close") {
      onClose();
      return;
    }
    setNotice(message);
    setFormKey((k) => k + 1);
  }

  const errors = state.fieldErrors ?? {};
  const v = state.ok ? undefined : state.values;

  return (
    <form ref={formRef} action={action} className="space-y-4" noValidate key={formKey}>
      <input type="hidden" name="quick" value="on" />
      <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Name" name="name" maxLength={200} autoComplete="off" defaultValue={v?.name ?? ""} error={errors.name?.[0]} placeholder="e.g. Drive belt" />
      <Field label="Part number (optional)" name="number" maxLength={120} autoComplete="off" defaultValue={v?.number ?? ""} error={errors.numbers?.[0]} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity" name="quantity" inputMode="decimal" autoComplete="off" defaultValue={v?.quantity ?? "1"} error={errors.quantity?.[0]} />
        <LocationSelect label="Location" name="locationId" locations={locations} value={location} onChange={setLocation} />
      </div>
      <CheckboxField label="Remember this location" name="rememberLocation" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
      {state.matches?.length && !allowDuplicate ? (
        <DuplicateWarning
          matches={state.matches}
          quantity={state.values?.quantity}
          locationId={location}
          onSeparate={() => {
            setAllowDuplicate(true);
            // The hidden field updates on the next render; submit after it.
            setTimeout(() => formRef.current?.requestSubmit(), 0);
          }}
          onAdded={(_id, message) => finish(message)}
        />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="submit" variant="secondary" size="lg" onClick={() => (next.current = "another")}>
          Save & Add Another
        </Button>
        <Button type="submit" size="lg" onClick={() => (next.current = "close")}>
          Save
        </Button>
      </div>
    </form>
  );
}

/** Detailed Entry (new part) and Edit part. */
export function PartForm({
  part,
  locations,
  sleds,
  categories,
  manufacturers,
}: {
  part?: InventoryPart;
  locations: LocationOption[];
  sleds: OwnedSled[];
  categories: string[];
  manufacturers: string[];
}) {
  const router = useRouter();
  const key = useRequestKey();
  const formRef = useRef<HTMLFormElement>(null);
  const editing = Boolean(part);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [numbers, setNumbers] = useState<NumberRow[]>(() =>
    part?.numbers.length
      ? part.numbers.map((n) => ({ key: n.id, number: n.number, kind: n.kind, note: n.note ?? "" }))
      : [{ key: randomUuid(), number: "", kind: "primary", note: "" }],
  );
  const [fits, setFits] = useState<FitRow[]>(() =>
    (part?.vehicleFits ?? []).map((f) => ({
      key: f.id,
      yearFrom: f.yearFrom?.toString() ?? "",
      yearTo: f.yearTo?.toString() ?? "",
      make: f.make,
      model: f.model ?? "",
    })),
  );
  const [sledIds, setSledIds] = useState<string[]>(part?.sledIds ?? []);
  const [universal, setUniversal] = useState(part?.isUniversal ?? false);
  const [location, setLocation] = useState("");

  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await savePart(prev, formData);
    if (result.ok && result.partId) {
      key.reset();
      router.push(`/garage/parts/${result.partId}?saved=${editing ? "updated" : "added"}`);
    }
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const v = state.values;
  const value = (k: string, fallback: string | number | null | undefined) => v?.[k] ?? (fallback == null ? "" : String(fallback));

  useEffect(() => {
    if (state.error || state.fieldErrors) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [state]);

  const numbersPayload = JSON.stringify(
    numbers.filter((n) => n.number.trim()).map((n) => ({ number: n.number.trim(), kind: n.kind, note: n.note.trim() || undefined })),
  );
  const fitsPayload = JSON.stringify(
    fits
      .filter((f) => f.make.trim() || f.model.trim() || f.yearFrom || f.yearTo)
      .map((f) => ({ yearFrom: f.yearFrom, yearTo: f.yearTo, make: f.make.trim(), model: f.model.trim() })),
  );
  const updateNumber = (k: string, change: Partial<NumberRow>) => setNumbers((rows) => rows.map((r) => (r.key === k ? { ...r, ...change } : r)));
  const updateFit = (k: string, change: Partial<FitRow>) => setFits((rows) => rows.map((r) => (r.key === k ? { ...r, ...change } : r)));

  return (
    <form ref={formRef} action={action} className="space-y-8" noValidate>
      {part ? (
        <>
          <input type="hidden" name="partId" value={part.id} />
          <input type="hidden" name="version" value={part.version} />
        </>
      ) : null}
      <input type="hidden" name="numbers" value={numbersPayload} />
      <input type="hidden" name="vehicleFits" value={fitsPayload} />
      <input type="hidden" name="sledIds" value={JSON.stringify(universal ? [] : sledIds)} />
      <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.matches?.length && !allowDuplicate ? (
        <DuplicateWarning
          matches={state.matches}
          quantity={state.values?.quantity}
          locationId={location}
          onSeparate={() => {
            setAllowDuplicate(true);
            setTimeout(() => formRef.current?.requestSubmit(), 0);
          }}
          onAdded={(partId) => router.push(`/garage/parts/${partId}?saved=stock`)}
        />
      ) : null}

      <fieldset className="space-y-5">
        <legend className={`mb-4 ${sectionTitle}`}>Part</legend>
        <Field label="Name" name="name" maxLength={200} autoComplete="off" defaultValue={value("name", part?.name)} error={errors.name?.[0]} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Manufacturer (optional)" name="manufacturer" maxLength={120} list="part-manufacturers" autoComplete="off" defaultValue={value("manufacturer", part?.manufacturer)} error={errors.manufacturer?.[0]} />
          <Field label="Category (optional)" name="category" maxLength={80} list="part-categories" autoComplete="off" defaultValue={value("category", part?.category)} error={errors.category?.[0]} placeholder="e.g. Drivetrain" />
          <SelectField label="Condition (optional)" name="condition" defaultValue={value("condition", part?.condition)} error={errors.condition?.[0]}>
            <option value="">Not set</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </SelectField>
          <Field label="Unit price ($, optional)" name="unitPrice" inputMode="decimal" defaultValue={value("unitPrice", part?.unitPrice)} error={errors.unitPrice?.[0]} />
          <Field
            label="Minimum quantity (optional)"
            name="minQuantity"
            inputMode="decimal"
            defaultValue={value("minQuantity", part?.minQuantity)}
            error={errors.minQuantity?.[0]}
            hint="Low stock when on hand is at or below this."
          />
        </div>
        <datalist id="part-manufacturers">
          {manufacturers.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <datalist id="part-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </fieldset>

      <fieldset>
        <legend className={`mb-4 ${sectionTitle}`}>Part numbers</legend>
        {errors.numbers ? <p className="mb-3 text-sm text-accent-hot">{errors.numbers[0]}</p> : null}
        <div className="space-y-3" data-testid="part-numbers">
          {numbers.map((n, index) => (
            <div key={n.key} className="grid grid-cols-[1fr_auto] gap-3 rounded-xl border border-white/10 bg-black/10 p-3 sm:grid-cols-[2fr_1.2fr_2fr_auto]">
              <Field label="Number" name={`number${index}`} value={n.number} maxLength={120} autoComplete="off" onChange={(e) => updateNumber(n.key, { number: e.target.value })} className="col-span-2 sm:col-span-1" />
              <SelectField label="Type" name={`kind${index}`} value={n.kind} onChange={(e) => updateNumber(n.key, { kind: e.target.value as NumberKind })}>
                {NUMBER_KINDS.map((k) => (
                  <option key={k} value={k} disabled={k === "primary" && n.kind !== "primary" && numbers.some((x) => x.kind === "primary")}>
                    {NUMBER_KIND_LABEL[k]}
                  </option>
                ))}
              </SelectField>
              <Field label="Note (optional)" name={`numberNote${index}`} value={n.note} maxLength={500} onChange={(e) => updateNumber(n.key, { note: e.target.value })} className="col-span-2 row-start-3 sm:col-span-1 sm:row-start-auto" />
              <button
                type="button"
                className="mt-7 self-start p-2 text-muted hover:text-accent-hot"
                aria-label={`Remove part number ${n.number || index + 1}`}
                onClick={() => setNumbers((rows) => rows.filter((r) => r.key !== n.key))}
              >
                <Trash2 aria-hidden className="size-5" />
              </button>
            </div>
          ))}
        </div>
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          onClick={() =>
            setNumbers((rows) => [...rows, { key: randomUuid(), number: "", kind: rows.some((r) => r.kind === "primary") ? "alternate" : "primary", note: "" }])
          }
        >
          <Plus aria-hidden className="size-4" />
          Add part number
        </Button>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className={`mb-4 ${sectionTitle}`}>Compatibility</legend>
        <CheckboxField label="Universal (fits any snowmobile)" name="isUniversal" checked={universal} onChange={(e) => setUniversal(e.target.checked)} />
        {!universal && sleds.length ? (
          <div>
            <p className="mb-1 text-base font-medium">Your snowmobiles</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {sleds.map((s) => (
                <CheckboxField
                  key={s.id}
                  label={s.name}
                  name={`sled-${s.id}`}
                  checked={sledIds.includes(s.id)}
                  onChange={(e) => setSledIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((id) => id !== s.id)))}
                />
              ))}
            </div>
          </div>
        ) : null}
        {!universal ? (
          <div>
            <p className="mb-2 text-base font-medium">Year / Make / Model</p>
            {errors.vehicleFits ? <p className="mb-2 text-sm text-accent-hot">{errors.vehicleFits[0]}</p> : null}
            <div className="space-y-3">
              {fits.map((f, index) => (
                <div key={f.key} className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-black/10 p-3 sm:grid-cols-[0.8fr_0.8fr_1.2fr_1.5fr_auto]">
                  <Field label="From year" name={`fitFrom${index}`} inputMode="numeric" value={f.yearFrom} onChange={(e) => updateFit(f.key, { yearFrom: e.target.value })} />
                  <Field label="To year" name={`fitTo${index}`} inputMode="numeric" value={f.yearTo} onChange={(e) => updateFit(f.key, { yearTo: e.target.value })} />
                  <Field label="Make" name={`fitMake${index}`} value={f.make} maxLength={60} onChange={(e) => updateFit(f.key, { make: e.target.value })} />
                  <Field label="Model (optional)" name={`fitModel${index}`} value={f.model} maxLength={80} onChange={(e) => updateFit(f.key, { model: e.target.value })} />
                  <button type="button" className="mt-7 self-start p-2 text-muted hover:text-accent-hot" aria-label="Remove this Year/Make/Model" onClick={() => setFits((rows) => rows.filter((r) => r.key !== f.key))}>
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </div>
              ))}
            </div>
            <Button type="button" variant="secondary" className="mt-3" onClick={() => setFits((rows) => [...rows, { key: randomUuid(), yearFrom: "", yearTo: "", make: "", model: "" }])}>
              <Plus aria-hidden className="size-4" />
              Add Year/Make/Model
            </Button>
          </div>
        ) : null}
      </fieldset>

      {!editing ? (
        <fieldset>
          <legend className={`mb-4 ${sectionTitle}`}>Starting stock</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Quantity (optional)" name="quantity" inputMode="decimal" defaultValue={value("quantity", "")} error={errors.quantity?.[0]} hint="Leave blank to add stock later." />
            <LocationSelect label="Location" name="locationId" locations={locations} value={location} onChange={setLocation} />
          </div>
        </fieldset>
      ) : null}

      <TextareaField label="Notes (optional)" name="notes" maxLength={4000} defaultValue={value("notes", part?.notes)} error={errors.notes?.[0]} />

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <ButtonLink href={part ? `/garage/parts/${part.id}` : "/garage/parts"} variant="secondary" size="lg">
          Cancel
        </ButtonLink>
        <div className="sm:w-56">
          <SubmitButton pendingText="Saving…">{editing ? "Save changes" : "Save part"}</SubmitButton>
        </div>
      </div>
    </form>
  );
}
