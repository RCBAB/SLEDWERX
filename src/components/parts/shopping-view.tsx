"use client";

import { PackageCheck, Plus } from "lucide-react";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";

import {
  addShoppingItem,
  deleteShoppingItem,
  receiveShoppingItem,
  setShoppingInstalled,
  setShoppingStatus,
  type PartsActionState,
} from "@/app/garage/parts/actions";
import { Segmented } from "@/components/board/segmented";
import { Sheet } from "@/components/board/sheet";
import { cn } from "@/components/ui/cn";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  CONDITION_CHOICES,
  conditionLabel,
  formatQuantity,
  SHOPPING_STATUS_LABEL,
  type ConditionChoice,
  type LocationOption,
  type OwnedSled,
  type PartCondition,
  type ShoppingItem,
  type ShoppingStatus,
} from "@/lib/parts/types";
import { formatDate } from "@/lib/sleds/format";
import { useLocalToday, useTimeZone } from "@/lib/sleds/use-local-today";

import { Badge, LocationSelect, useRequestKey } from "./shared";
import { card } from "./styles";

type PartOption = { id: string; name: string; primaryNumber: string | null; condition: PartCondition | null };

const OPEN: ShoppingStatus[] = ["need_to_order", "ordered"];

/** The shopping list by status, with Mark ordered / Receive / Cancel. */
export function ShoppingView({
  items,
  parts,
  locations,
  sleds,
}: {
  items: ShoppingItem[];
  parts: PartOption[];
  locations: LocationOption[];
  sleds: OwnedSled[];
}) {
  const today = useLocalToday();
  const [adding, setAdding] = useState(false);
  const [receiving, setReceiving] = useState<ShoppingItem | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function run(promise: Promise<PartsActionState>, success?: string) {
    setNotice(null);
    const result = await promise;
    if (result.error) setNotice({ tone: "error", text: result.error });
    else if (success) setNotice({ tone: "success", text: success });
  }

  const group = (status: ShoppingStatus) => items.filter((i) => i.status === status);
  const awaiting = items.filter((i) => i.status === "received" && !i.installedOn);
  const installed = items.filter((i) => i.status === "received" && i.installedOn);
  const removeButton = (item: ShoppingItem) => (
    <Button
      type="button"
      variant="ghost"
      onClick={() => {
        if (window.confirm(`Remove “${item.name}” from the list?`)) void run(deleteShoppingItem(item.id, item.version));
      }}
    >
      Remove
    </Button>
  );

  return (
    <div className="space-y-8">
      <Button type="button" size="lg" onClick={() => setAdding(true)}>
        <Plus aria-hidden className="size-4" />
        Add item
      </Button>
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}

      {OPEN.map((status) => (
        <section key={status} aria-labelledby={`shop-${status}`}>
          <h2 id={`shop-${status}`} className="font-display text-2xl font-bold uppercase tracking-wide">
            {SHOPPING_STATUS_LABEL[status]} ({group(status).length})
          </h2>
          {group(status).length ? (
            <ul className={cn(card, "mt-3 divide-y divide-white/10")} data-testid={`shopping-${status}`}>
              {group(status).map((item) => (
                <ItemRow key={item.id} item={item}>
                  <Button type="button" size="md" onClick={() => setReceiving(item)}>
                    <PackageCheck aria-hidden className="size-4" />
                    Receive
                  </Button>
                  {status === "need_to_order" ? (
                    <Button type="button" variant="secondary" onClick={() => run(setShoppingStatus(item.id, item.version, "ordered"), `${item.name} marked as ordered.`)}>
                      Mark ordered
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" onClick={() => run(setShoppingStatus(item.id, item.version, "need_to_order"))}>
                      Not ordered
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      if (window.confirm(`Cancel “${item.name}”?`)) void run(setShoppingStatus(item.id, item.version, "cancelled"));
                    }}
                  >
                    Cancel item
                  </Button>
                </ItemRow>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">Nothing here.</p>
          )}
        </section>
      ))}

      <section aria-labelledby="shop-awaiting">
        <h2 id="shop-awaiting" className="font-display text-2xl font-bold uppercase tracking-wide">
          Received — awaiting installation ({awaiting.length})
        </h2>
        {awaiting.length ? (
          <ul className={cn(card, "mt-3 divide-y divide-white/10")} data-testid="shopping-awaiting">
            {awaiting.map((item) => (
              <ItemRow key={item.id} item={item}>
                <Button type="button" size="md" onClick={() => run(setShoppingInstalled(item.id, item.version, today), `${item.name} marked as installed.`)}>
                  Mark installed
                </Button>
                {removeButton(item)}
              </ItemRow>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted">Nothing here.</p>
        )}
      </section>

      {[
        { key: "received", label: "Received and installed", list: installed },
        { key: "cancelled", label: SHOPPING_STATUS_LABEL.cancelled, list: group("cancelled") },
      ].map(({ key, label, list }) =>
        list.length ? (
          <details key={key} className={cn(card, "p-4")}>
            <summary className="cursor-pointer text-sm font-semibold uppercase tracking-[0.2em] text-muted">
              {label} ({list.length})
            </summary>
            <ul className="mt-3 divide-y divide-white/10" data-testid={`shopping-${key}`}>
              {list.map((item) => (
                <ItemRow key={item.id} item={item}>
                  {key === "cancelled" ? (
                    <Button type="button" variant="secondary" onClick={() => run(setShoppingStatus(item.id, item.version, "need_to_order"))}>
                      Back to Need to order
                    </Button>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => run(setShoppingInstalled(item.id, item.version, null))}>
                      Not installed yet
                    </Button>
                  )}
                  {removeButton(item)}
                </ItemRow>
              ))}
            </ul>
          </details>
        ) : null,
      )}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add to shopping list">
        {adding ? (
          <AddItemForm
            parts={parts}
            sleds={sleds}
            onDone={(message) => {
              setAdding(false);
              setNotice({ tone: "success", text: message });
            }}
          />
        ) : null}
      </Sheet>
      <Sheet open={receiving !== null} onClose={() => setReceiving(null)} title="Receive" description={receiving?.name}>
        {receiving ? (
          <ReceiveForm
            item={receiving}
            parts={parts}
            locations={locations}
            onDone={(message) => {
              setReceiving(null);
              setNotice({ tone: "success", text: message });
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

function ItemRow({ item, children }: { item: ShoppingItem; children: React.ReactNode }) {
  const remaining = item.quantity - item.quantityReceived;
  return (
    <li id={`item-${item.id}`} className="scroll-mt-24 space-y-2 px-4 py-3 target:bg-accent/10" data-testid="shopping-item">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="card-title font-semibold">
            {item.partId ? (
              <Link href={`/garage/parts/${item.partId}`} className="underline-offset-4 hover:underline">
                {item.name}
              </Link>
            ) : (
              item.name
            )}
          </p>
          <p className="card-detail text-muted">
            {[
              item.partNumber,
              item.orderedOn && item.status !== "need_to_order" ? `ordered ${formatDate(item.orderedOn)}` : null,
              item.receivedOn ? `received ${formatDate(item.receivedOn)}` : null,
              item.installedOn ? `installed ${formatDate(item.installedOn)}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {item.sled ? (
            <p className="card-detail" data-testid="shopping-item-sled">
              For{" "}
              <Link href={`/garage/${item.sled.id}`} className="font-semibold underline-offset-4 hover:underline">
                {item.sled.name}
              </Link>
            </p>
          ) : null}
          {item.issue ? (
            <p className="card-detail">
              For issue{" "}
              <Link href={`/garage/${item.issue.sledId}#issues`} className="font-semibold underline-offset-4 hover:underline">
                {item.issue.title}
              </Link>
            </p>
          ) : null}
          {item.plan ? (
            <p className="card-detail">
              For task{" "}
              <Link href={`/garage/${item.plan.sledId}`} className="font-semibold underline-offset-4 hover:underline">
                {item.plan.name}
              </Link>
            </p>
          ) : null}
          {item.notes ? <p className="card-detail whitespace-pre-wrap">{item.notes}</p> : null}
        </div>
        <div className="text-right">
          <span className="font-display text-2xl font-bold tabular-nums">{formatQuantity(item.quantity)}</span>
          {item.quantityReceived > 0 && item.status !== "received" ? (
            <div>
              <Badge tone="blue">
                {formatQuantity(item.quantityReceived)} received, {formatQuantity(remaining)} to come
              </Badge>
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
}

function AddItemForm({ parts, sleds, onDone }: { parts: PartOption[]; sleds: OwnedSled[]; onDone: (message: string) => void }) {
  const [partId, setPartId] = useState("");
  const [purpose, setPurpose] = useState<"inventory" | "sled">("inventory");
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const selected = parts.find((p) => p.id === partId);
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    const result = await addShoppingItem(prev, formData);
    if (result.ok) onDone(result.message ?? "Added.");
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const v = state.values;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Segmented<"inventory" | "sled">
        legend="Purpose"
        name="purpose"
        value={purpose}
        onChange={setPurpose}
        big
        options={[
          { value: "inventory", label: "Replenish garage inventory" },
          { value: "sled", label: "For a specific snowmobile" },
        ]}
      />
      {purpose === "sled" ? (
        sleds.length ? (
          <SelectField label="Snowmobile" name="sledId" defaultValue={v?.sledId ?? (sleds.length === 1 ? sleds[0].id : "")} error={errors.sledId?.[0]}>
            <option value="">Choose a snowmobile…</option>
            {sleds.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="text-sm text-muted">Add a snowmobile to your garage first.</p>
        )
      ) : null}
      <SelectField label="Part from your inventory (optional)" name="partId" value={partId} onChange={(e) => setPartId(e.target.value)}>
        <option value="">A new part, not in inventory</option>
        {parts.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.primaryNumber ? ` (${p.primaryNumber})` : ""}
          </option>
        ))}
      </SelectField>
      <Field key={`name-${partId}`} label="Name" name="name" maxLength={200} defaultValue={selected?.name ?? v?.name ?? ""} error={errors.name?.[0]} />
      <Field key={`number-${partId}`} label="Part number (optional)" name="partNumber" maxLength={120} defaultValue={selected?.primaryNumber ?? v?.partNumber ?? ""} error={errors.partNumber?.[0]} />
      <Field label="Quantity" name="quantity" inputMode="decimal" defaultValue={v?.quantity ?? "1"} error={errors.quantity?.[0]} />
      <TextareaField label="Notes (optional)" name="notes" maxLength={2000} defaultValue={v?.notes ?? ""} error={errors.notes?.[0]} hint="Supplier, price, order number…" />
      {state.duplicateOf && !allowDuplicate ? (
        <div className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4" role="alert">
          <p>“{state.duplicateOf}” is already on your shopping list.</p>
          <Button type="button" variant="secondary" onClick={() => setAllowDuplicate(true)}>
            Add it again anyway
          </Button>
        </div>
      ) : null}
      <SubmitButton pendingText="Adding…">{allowDuplicate ? "Add again" : "Add to list"}</SubmitButton>
    </form>
  );
}

type Mode = "stock" | "installed";
type Target = "existing" | "new";

function ReceiveForm({
  item,
  parts,
  locations,
  onDone,
}: {
  item: ShoppingItem;
  parts: PartOption[];
  locations: LocationOption[];
  onDone: (message: string) => void;
}) {
  const today = useLocalToday();
  const timeZone = useTimeZone();
  const key = useRequestKey();
  const remaining = item.quantity - item.quantityReceived;
  const [mode, setMode] = useState<Mode>("stock");
  const [target, setTarget] = useState<Target>(item.partId ? "existing" : "new");
  const [partId, setPartId] = useState(item.partId ?? "");
  // Into an existing part: its own condition unless another is chosen; a new part: New.
  const conditionOf = (id: string): ConditionChoice => parts.find((p) => p.id === id)?.condition ?? "";
  const [condition, setCondition] = useState<ConditionChoice>(item.partId ? conditionOf(item.partId) : "new");
  const choosePart = (id: string) => {
    setPartId(id);
    setCondition(conditionOf(id));
  };
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    formData.set("idempotencyKey", key.get());
    const result = await receiveShoppingItem(prev, formData);
    if (result.ok) {
      key.reset();
      onDone(`${item.name}: ${result.message ?? "received."}`);
    }
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const v = state.values;

  return (
    <form ref={formRef} action={action} className="space-y-4" noValidate>
      <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="version" value={item.version} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Field
        label="Quantity received"
        name="quantity"
        inputMode="decimal"
        defaultValue={v?.quantity ?? formatQuantity(remaining)}
        hint={`${formatQuantity(remaining)} of ${formatQuantity(item.quantity)} still expected. Receive less to leave the rest on order.`}
        error={errors.quantity?.[0]}
      />
      <Segmented<Mode>
        legend="What happens to it"
        name="mode"
        value={mode}
        onChange={setMode}
        big
        options={[
          { value: "stock", label: "Into stock" },
          { value: "installed", label: "Installed now" },
        ]}
        hint={mode === "installed" ? "Recorded as received; no stock is added." : undefined}
      />
      {mode === "stock" ? (
        <>
          <Segmented<Target>
            legend="Part"
            name="target"
            value={target}
            onChange={(t) => {
              setTarget(t);
              setCondition(t === "existing" ? conditionOf(partId) : "new");
            }}
            options={[
              { value: "existing", label: "Existing part" },
              { value: "new", label: "New part" },
            ]}
          />
          {state.matches?.length && target === "new" && !allowDuplicate ? (
            <div className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4" role="alert" data-testid="duplicate-warning">
              <p className="font-semibold">Part number {item.partNumber} is already in your inventory.</p>
              <ul className="space-y-2">
                {state.matches.map((m) => (
                  <li key={m.partId} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="card-detail">
                      <span className="font-semibold">{m.partName}</span> ·{" "}
                      {m.records.map((r) => `${conditionLabel(r.condition)} ${formatQuantity(r.onHand)}`).join(" · ")}
                    </span>
                    <Button
                      type="button"
                      size="md"
                      onClick={() => {
                        choosePart(m.partId);
                        setTarget("existing");
                      }}
                    >
                      Receive into this part
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setAllowDuplicate(true);
                  setTimeout(() => formRef.current?.requestSubmit(), 0);
                }}
              >
                Create a separate part
              </Button>
            </div>
          ) : null}
          <Segmented<ConditionChoice>
            legend="Condition"
            name="condition"
            value={condition}
            onChange={setCondition}
            options={CONDITION_CHOICES.map((c) => ({ value: c, label: conditionLabel(c || null) }))}
          />
          {target === "existing" ? (
            <SelectField label="Add to part" name="partId" value={partId} onChange={(e) => choosePart(e.target.value)} error={errors.partId?.[0]}>
              <option value="">Choose a part…</option>
              {parts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.primaryNumber ? ` (${p.primaryNumber})` : ""}
                </option>
              ))}
            </SelectField>
          ) : (
            <Field label="New part name" name="newPartName" maxLength={200} defaultValue={v?.newPartName ?? item.name} error={errors.newPartName?.[0]} hint={item.partNumber ? `Saved with part number ${item.partNumber}.` : undefined} />
          )}
          <LocationSelect label="Store at" name="locationId" locations={locations} defaultValue={v?.locationId ?? ""} />
        </>
      ) : null}
      <Field key={today} label="Date received" name="occurredOn" type="date" max={today} defaultValue={v?.occurredOn ?? today} error={errors.occurredOn?.[0]} />
      <SubmitButton pendingText="Saving…">Receive</SubmitButton>
    </form>
  );
}
