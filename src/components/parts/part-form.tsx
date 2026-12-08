"use client";

import { Plus, Trash2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";

import { checkPartNumbers, savePart, type PartMatch, type PartsActionState } from "@/app/garage/parts/actions";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { CheckboxField, Field, SelectField, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  CONDITION_LABEL,
  CONDITIONS,
  conditionLabel,
  formatQuantity,
  normalizePartNumber,
  NUMBER_KIND_LABEL,
  NUMBER_KINDS,
  type PartGroup,
  type LocationOption,
  type NumberKind,
  type OwnedSled,
} from "@/lib/parts/types";
import { randomUuid } from "@/lib/uuid";

import { AddStockForm } from "./add-stock";
import { LocationSelect, readLastLocation, useRequestKey, writeLastLocation } from "./shared";
import { sectionTitle } from "./styles";

type NumberRow = {
  key: string;
  number: string;
  kind: NumberKind;
  note: string;
};
type FitRow = {
  key: string;
  yearFrom: string;
  yearTo: string;
  make: string;
  model: string;
};

/**
 * Checks part numbers against the inventory as they are typed (after a short
 * pause). Saving checks again on the server, so this never has to be right
 * to keep duplicates from being made silently.
 */
function usePartNumberCheck(numbers: string[], excludeGroupId?: string) {
  const wanted = numbers.map((n) => n.trim()).filter((n) => normalizePartNumber(n));
  const signature = [...new Set(wanted.map(normalizePartNumber))].sort().join("|");
  const [result, setResult] = useState<{
    signature: string;
    matches: PartMatch[];
    error?: string;
  } | null>(null);
  useEffect(() => {
    if (!signature) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const found = await checkPartNumbers(wanted, excludeGroupId);
        if (!cancelled) setResult({ signature, ...found });
      } catch {
        if (!cancelled)
          setResult({
            signature,
            matches: [],
            error: "The part number couldn't be checked right now. It will be checked again when you save.",
          });
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // wanted is derived from signature.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, excludeGroupId]);
  const current = result && result.signature === signature ? result : null;
  return {
    signature,
    matches: signature ? (current?.matches ?? []) : [],
    error: signature ? current?.error : undefined,
  };
}

/**
 * The duplicate part number warning: every part (inventory card) with the
 * number, with its conditions, quantities and locations. Add stock to one of
 * them (choosing the condition and location), or keep a separate part. Never
 * merged automatically.
 */
function DuplicateWarning({
  matches,
  editing,
  onSeparate,
  onAddStock,
}: {
  matches: PartMatch[];
  editing?: boolean;
  onSeparate: () => void;
  onAddStock: (match: PartMatch) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4" role="alert" data-testid="duplicate-warning">
      <p className="font-semibold">
        {matches.length === 1 ? "This part number is already in your inventory." : "This part number is already on these parts in your inventory."}
      </p>
      <ul className="space-y-3">
        {matches.map((m) => (
          <li key={m.partId} className="space-y-2 rounded-lg border border-white/10 bg-black/10 p-3" data-testid="duplicate-match">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span>
                <Link href={`/garage/parts/${m.partId}`} className="font-semibold underline-offset-4 hover:underline">
                  {m.partName}
                </Link>
                <span className="card-detail text-muted"> · {m.matchedNumber}</span>
              </span>
              <span className="text-sm font-semibold tabular-nums">{formatQuantity(m.onHand)} on hand</span>
            </div>
            <ul className="space-y-1 text-sm">
              {m.records.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold">{conditionLabel(r.condition)}</span>
                  <span className="tabular-nums">{formatQuantity(r.onHand)}</span>
                  <span className="text-muted">{r.stock.length ? r.stock.map((l) => `${l.location} ${formatQuantity(l.quantity)}`).join(" · ") : "none in stock"}</span>
                </li>
              ))}
            </ul>
            {editing ? null : (
              <Button type="button" size="md" onClick={() => onAddStock(m)}>
                Add stock to this part
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" onClick={onSeparate}>
        {editing ? "Keep it as a separate part" : "Create a separate part"}
      </Button>
    </div>
  );
}

/**
 * Add stock to a part that already has the number (in place of the new-part
 * form, which it must not be nested in), with Back to the form.
 */
function AddToMatch({
  match,
  quantity,
  locations,
  onBack,
  onDone,
}: {
  match: PartMatch;
  quantity?: string;
  locations: LocationOption[];
  onBack: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <div className="space-y-4" data-testid="add-to-match">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          Add stock to{" "}
          <Link href={`/garage/parts/${match.partId}`} className="underline-offset-4 hover:underline">
            {match.partName}
          </Link>
        </p>
        <Button type="button" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
      <p className="card-detail text-muted">{match.records.map((r) => `${conditionLabel(r.condition)} ${formatQuantity(r.onHand)}`).join(" · ")} on hand</p>
      <AddStockForm
        groupId={match.partId}
        records={match.records}
        locations={locations}
        defaultQuantity={quantity}
        submitLabel={`Add stock to ${match.partName}`}
        onDone={onDone}
      />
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
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [number, setNumber] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [location, setLocation] = useState(() => {
    const last = readLastLocation();
    return locations.some((l) => l.id === last) ? last : "";
  });
  const [remember, setRemember] = useState(true);
  const next = useRef<"close" | "another">("close");
  const check = usePartNumberCheck([number]);
  // "Create a separate part" applies to the numbers it was chosen for.
  const [separateFor, setSeparateFor] = useState<string | null>(null);
  const allowDuplicate = separateFor !== null && separateFor === check.signature;
  const [addingTo, setAddingTo] = useState<PartMatch | null>(null);

  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const typed = String(formData.get("number") ?? "").trim();
    formData.set("numbers", JSON.stringify(typed ? [{ number: typed, kind: "primary" }] : []));
    const result = await savePart(prev, formData);
    if (result.ok) finish(`${formData.get("name")} was added.`);
    return { ...result, checked: normalizePartNumber(typed) };
  }, {});

  function finish(message: string) {
    key.reset();
    setSeparateFor(null);
    setAddingTo(null);
    if (remember) writeLastLocation(location);
    if (next.current === "close") {
      onClose();
      return;
    }
    setNotice(message);
    setNumber("");
    setQuantity("1");
    setFormKey((k) => k + 1);
  }

  const errors = state.fieldErrors ?? {};
  const v = state.ok ? undefined : state.values;
  // The save's own check (authoritative), else the check as typed.
  const savedMatches = state.matches?.length && state.checked === check.signature ? state.matches : null;
  const matches = savedMatches ?? check.matches;

  return (
    <>
      {addingTo ? (
        <AddToMatch
          match={addingTo}
          quantity={quantity}
          locations={locations}
          onBack={() => setAddingTo(null)}
          onDone={(message) => {
            next.current = "close";
            finish(message);
          }}
        />
      ) : null}
      {/* Kept (hidden) while adding stock, so Back returns to what was typed. */}
      <form ref={formRef} action={action} className="space-y-4" noValidate key={formKey} hidden={Boolean(addingTo)}>
        <input type="hidden" name="quick" value="on" />
        <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
        <Field
          label="Part number (optional)"
          name="number"
          maxLength={120}
          autoComplete="off"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          error={errors.numbers?.[0]}
          hint={check.error ?? "Checked against your inventory as you type."}
        />
        {matches.length && !allowDuplicate ? (
          <DuplicateWarning
            matches={matches}
            onSeparate={() => {
              setSeparateFor(check.signature);
              // After the save's warning: save now. While typing: just continue.
              if (savedMatches) setTimeout(() => formRef.current?.requestSubmit(), 0);
            }}
            onAddStock={setAddingTo}
          />
        ) : null}
        <Field label="Name" name="name" maxLength={200} autoComplete="off" defaultValue={v?.name ?? ""} error={errors.name?.[0]} placeholder="e.g. Drive belt" />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Quantity"
            name="quantity"
            inputMode="decimal"
            autoComplete="off"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={errors.quantity?.[0]}
          />
          <LocationSelect label="Location" name="locationId" locations={locations} value={location} onChange={setLocation} />
        </div>
        <SelectField label="Condition (optional)" name="condition" defaultValue={v?.condition ?? ""} error={errors.condition?.[0]}>
          <option value="">Not set</option>
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABEL[c]}
            </option>
          ))}
        </SelectField>
        <CheckboxField label="Remember this location" name="rememberLocation" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="submit" variant="secondary" size="lg" onClick={() => (next.current = "another")}>
            Save & Add Another
          </Button>
          <Button type="submit" size="lg" onClick={() => (next.current = "close")}>
            Save
          </Button>
        </div>
      </form>
    </>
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
  part?: PartGroup;
  locations: LocationOption[];
  sleds: OwnedSled[];
  categories: string[];
  manufacturers: string[];
}) {
  const router = useRouter();
  const key = useRequestKey();
  const formRef = useRef<HTMLFormElement>(null);
  const editing = Boolean(part);
  const others = part ? part.members.filter((m) => m.id !== part.id) : [];
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(others.map((m) => [m.id, m.unitPrice == null ? "" : String(m.unitPrice)])));
  const [numbers, setNumbers] = useState<NumberRow[]>(() =>
    part?.numbers.length
      ? part.numbers.map((n) => ({
          key: n.id,
          number: n.number,
          kind: n.kind,
          note: n.note ?? "",
        }))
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
  const [quantity, setQuantity] = useState("");
  const check = usePartNumberCheck(
    numbers.map((n) => n.number),
    part?.id,
  );
  const [separateFor, setSeparateFor] = useState<string | null>(null);
  const allowDuplicate = separateFor !== null && separateFor === check.signature;

  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await savePart(prev, formData);
    if (result.ok && result.partId) {
      key.reset();
      router.push(`/garage/parts/${result.partId}?saved=${editing ? "updated" : "added"}`);
    }
    return { ...result, checked: check.signature };
  }, {});
  const savedMatches = state.matches?.length && state.checked === check.signature ? state.matches : null;
  const matches = savedMatches ?? check.matches;
  const [addingTo, setAddingTo] = useState<PartMatch | null>(null);
  const errors = state.fieldErrors ?? {};
  const v = state.values;
  const value = (k: string, fallback: string | number | null | undefined) => v?.[k] ?? (fallback == null ? "" : String(fallback));

  useEffect(() => {
    if (state.error || state.fieldErrors) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [state]);

  const numbersPayload = JSON.stringify(
    numbers
      .filter((n) => n.number.trim())
      .map((n) => ({
        number: n.number.trim(),
        kind: n.kind,
        note: n.note.trim() || undefined,
      })),
  );
  const fitsPayload = JSON.stringify(
    fits
      .filter((f) => f.make.trim() || f.model.trim() || f.yearFrom || f.yearTo)
      .map((f) => ({
        yearFrom: f.yearFrom,
        yearTo: f.yearTo,
        make: f.make.trim(),
        model: f.model.trim(),
      })),
  );
  const updateNumber = (k: string, change: Partial<NumberRow>) => setNumbers((rows) => rows.map((r) => (r.key === k ? { ...r, ...change } : r)));
  const updateFit = (k: string, change: Partial<FitRow>) => setFits((rows) => rows.map((r) => (r.key === k ? { ...r, ...change } : r)));

  return (
    <>
      {addingTo ? (
        <AddToMatch
          match={addingTo}
          quantity={quantity || undefined}
          locations={locations}
          onBack={() => setAddingTo(null)}
          onDone={() => router.push(`/garage/parts/${addingTo.partId}?saved=stock`)}
        />
      ) : null}
      <form ref={formRef} action={action} className="space-y-8" noValidate hidden={Boolean(addingTo)}>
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
        <input type="hidden" name="memberPrices" value={JSON.stringify(others.map((m) => ({ id: m.id, unitPrice: prices[m.id] ?? "" })))} />
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}

        <fieldset>
          <legend className={`mb-4 ${sectionTitle}`}>Part numbers</legend>
          {errors.numbers ? <p className="mb-3 text-sm text-accent-hot">{errors.numbers[0]}</p> : null}
          <div className="space-y-3" data-testid="part-numbers">
            {numbers.map((n, index) => (
              <div key={n.key} className="grid grid-cols-[1fr_auto] gap-3 rounded-xl border border-white/10 bg-black/10 p-3 sm:grid-cols-[2fr_1.2fr_2fr_auto]">
                <Field
                  label="Number"
                  name={`number${index}`}
                  value={n.number}
                  maxLength={120}
                  autoComplete="off"
                  onChange={(e) => updateNumber(n.key, { number: e.target.value })}
                  className="col-span-2 sm:col-span-1"
                />
                <SelectField label="Type" name={`kind${index}`} value={n.kind} onChange={(e) => updateNumber(n.key, { kind: e.target.value as NumberKind })}>
                  {NUMBER_KINDS.map((k) => (
                    <option key={k} value={k} disabled={k === "primary" && n.kind !== "primary" && numbers.some((x) => x.kind === "primary")}>
                      {NUMBER_KIND_LABEL[k]}
                    </option>
                  ))}
                </SelectField>
                <Field
                  label="Note (optional)"
                  name={`numberNote${index}`}
                  value={n.note}
                  maxLength={500}
                  onChange={(e) => updateNumber(n.key, { note: e.target.value })}
                  className="col-span-2 row-start-3 sm:col-span-1 sm:row-start-auto"
                />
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
              setNumbers((rows) => [
                ...rows,
                {
                  key: randomUuid(),
                  number: "",
                  kind: rows.some((r) => r.kind === "primary") ? "alternate" : "primary",
                  note: "",
                },
              ])
            }
          >
            <Plus aria-hidden className="size-4" />
            Add part number
          </Button>
          <p className="mt-2 text-sm text-muted">{check.error ?? "Every number is checked against your inventory as you type, and again when you save."}</p>
          {matches.length && !allowDuplicate ? (
            <div className="mt-4">
              <DuplicateWarning
                matches={matches}
                editing={editing}
                onSeparate={() => {
                  setSeparateFor(check.signature);
                  if (savedMatches) setTimeout(() => formRef.current?.requestSubmit(), 0);
                }}
                onAddStock={setAddingTo}
              />
            </div>
          ) : null}
        </fieldset>

        <fieldset className="space-y-5">
          <legend className={`mb-4 ${sectionTitle}`}>Part</legend>
          <Field label="Name" name="name" maxLength={200} autoComplete="off" defaultValue={value("name", part?.name)} error={errors.name?.[0]} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="Manufacturer (optional)"
              name="manufacturer"
              maxLength={120}
              list="part-manufacturers"
              autoComplete="off"
              defaultValue={value("manufacturer", part?.manufacturer)}
              error={errors.manufacturer?.[0]}
            />
            <Field
              label="Category (optional)"
              name="category"
              maxLength={80}
              list="part-categories"
              autoComplete="off"
              defaultValue={value("category", part?.category)}
              error={errors.category?.[0]}
              placeholder="e.g. Drivetrain"
            />
            {others.length ? (
              <div>
                <input type="hidden" name="condition" value={part?.condition ?? ""} />
                <p className="text-base font-medium">Conditions</p>
                <p className="mt-1 text-sm text-muted">
                  {part?.members.map((m) => conditionLabel(m.condition)).join(", ")}. Add or move stock by condition on the part page.
                </p>
              </div>
            ) : (
              <SelectField label="Condition (optional)" name="condition" defaultValue={value("condition", part?.condition)} error={errors.condition?.[0]}>
                <option value="">Not set</option>
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABEL[c]}
                  </option>
                ))}
              </SelectField>
            )}
            <Field
              label={others.length ? `Unit price, ${conditionLabel(part?.condition)} ($, optional)` : "Unit price ($, optional)"}
              name="unitPrice"
              inputMode="decimal"
              defaultValue={value("unitPrice", part?.unitPrice)}
              error={errors.unitPrice?.[0]}
            />
            {others.map((m) => (
              <Field
                key={m.id}
                label={`Unit price, ${conditionLabel(m.condition)} ($, optional)`}
                name={`price-${m.id}`}
                inputMode="decimal"
                value={prices[m.id] ?? ""}
                onChange={(e) => setPrices((p) => ({ ...p, [m.id]: e.target.value }))}
                error={errors.memberPrices?.[0]}
              />
            ))}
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
                    <Field
                      label="From year"
                      name={`fitFrom${index}`}
                      inputMode="numeric"
                      value={f.yearFrom}
                      onChange={(e) => updateFit(f.key, { yearFrom: e.target.value })}
                    />
                    <Field label="To year" name={`fitTo${index}`} inputMode="numeric" value={f.yearTo} onChange={(e) => updateFit(f.key, { yearTo: e.target.value })} />
                    <Field label="Make" name={`fitMake${index}`} value={f.make} maxLength={60} onChange={(e) => updateFit(f.key, { make: e.target.value })} />
                    <Field
                      label="Model (optional)"
                      name={`fitModel${index}`}
                      value={f.model}
                      maxLength={80}
                      onChange={(e) => updateFit(f.key, { model: e.target.value })}
                    />
                    <button
                      type="button"
                      className="mt-7 self-start p-2 text-muted hover:text-accent-hot"
                      aria-label="Remove this Year/Make/Model"
                      onClick={() => setFits((rows) => rows.filter((r) => r.key !== f.key))}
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
                  setFits((rows) => [
                    ...rows,
                    {
                      key: randomUuid(),
                      yearFrom: "",
                      yearTo: "",
                      make: "",
                      model: "",
                    },
                  ])
                }
              >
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
              <Field
                label="Quantity (optional)"
                name="quantity"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                error={errors.quantity?.[0]}
                hint="Leave blank to add stock later."
              />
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
    </>
  );
}
