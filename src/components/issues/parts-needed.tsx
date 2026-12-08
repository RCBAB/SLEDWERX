"use client";

import { PackageSearch, Pencil, Plus, ShoppingCart, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useCallback, useEffect, useState } from "react";

import { addShortageToShopping, loadIssueParts, removeNeededPart, saveNeededPart, type IssueActionState } from "@/app/garage/issue-actions";
import { InventoryPicker } from "@/components/service/inventory-picker";
import { useInventoryOptions } from "@/components/service/inventory-lines";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { NEEDED_STATUS_LABEL, shortageOf, type IssueParts, type NeededPart } from "@/lib/issues/parts";
import type { Issue } from "@/lib/issues/types";
import { conditionLabel, formatQuantity } from "@/lib/parts/types";
import type { SledRole } from "@/lib/sleds/constants";
import { serviceCapabilities } from "@/lib/sleds/permissions";

const STATUS_STYLE = {
  sufficient: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  partial: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  out: "border-red-500/40 bg-red-500/10 text-red-200",
} as const;

const LIST_STATUS = { need_to_order: "Need to order", ordered: "Ordered", received: "Received" } as const;

/** Loads an issue's Parts Needed (with the owner's availability), and reloads on demand. */
export function useIssueParts(issueId: string) {
  const [data, setData] = useState<IssueParts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    loadIssueParts(issueId)
      .then((result) => {
        if (!live) return;
        setData({ lines: result.lines, owner: result.owner });
        setError(result.error ?? null);
      })
      .catch(() => live && setError("The parts needed could not be loaded. Try again."));
    return () => {
      live = false;
    };
  }, [issueId, version]);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  return { data, error, reload };
}

/**
 * Parts Needed in an issue's details: the lines, and for the owner whether
 * the inventory has them (live), where, and what is short, with "Add to
 * shopping list". Lines can be added while the issue is open.
 */
export function PartsNeeded({ issue, role, userId }: { issue: Issue; role: SledRole; userId: string }) {
  const { data, error, reload } = useIssueParts(issue.id);
  const [editing, setEditing] = useState<NeededPart | "new" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = issue.status === "open";
  const canAdd = open && role !== "viewer";

  async function run(action: () => Promise<IssueActionState & { message?: string }>) {
    setBusy(true);
    setActionError(null);
    setMessage(null);
    const result = await action();
    setBusy(false);
    if (result.error) setActionError(result.error);
    else if (result.message) setMessage(result.message);
    reload();
  }

  if (!data && !error) return <p className="text-sm text-muted">Loading parts needed…</p>;
  const lines = data?.lines ?? [];
  if (!lines.length && !canAdd && !error) return null;

  return (
    <section className="space-y-3 border-t border-white/10 pt-4" data-testid="parts-needed" aria-labelledby={`parts-needed-${issue.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`parts-needed-${issue.id}`} className="font-semibold">
          Parts needed
        </h3>
        {canAdd && editing === null ? (
          <Button type="button" variant="secondary" onClick={() => setEditing("new")} disabled={busy}>
            <Plus aria-hidden className="size-4" />
            Add part
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      {editing !== null ? (
        <NeededPartForm
          issueId={issue.id}
          line={editing === "new" ? null : editing}
          owner={Boolean(data?.owner)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {lines.length ? (
        <ul className="space-y-2">
          {lines.map((line) => {
            const can = serviceCapabilities(role, line.createdBy, userId);
            const short = shortageOf(line);
            return (
              <li key={line.id} className="rounded-xl border border-white/10 bg-black/10 p-3 text-sm" data-testid="needed-part" data-status={line.availability?.status ?? ""}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {line.name} <span className="font-normal text-muted">× {formatQuantity(line.quantity)}</span>
                    </p>
                    {line.partNumber ? <p className="text-muted">{line.partNumber}</p> : null}
                    {line.note ? <p className="whitespace-pre-line break-words text-foreground/90">{line.note}</p> : null}
                  </div>
                  {line.availability ? (
                    <span className={cn("shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[line.availability.status])} data-testid="needed-status">
                      {NEEDED_STATUS_LABEL[line.availability.status]}
                      {line.availability.status !== "out" ? ` · ${formatQuantity(line.availability.onHand)} on hand` : ""}
                    </span>
                  ) : null}
                </div>
                {line.availability?.sources.length ? (
                  <ul className="mt-2 space-y-0.5 text-muted" data-testid="needed-sources">
                    {line.availability.sources.map((s) => (
                      <li key={`${s.partId}-${s.locationId}`}>
                        <Link href={`/garage/parts/${s.partId}`} className="underline-offset-4 hover:underline">
                          {s.name}
                        </Link>
                        {s.condition ? ` · ${conditionLabel(s.condition)}` : ""} · {s.location}: {formatQuantity(s.quantity)}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {data?.owner && short > 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="needed-shortage">
                    <span className="text-amber-200">Short {formatQuantity(short)}</span>
                    {line.onList ? (
                      <Link href="/garage/parts/shopping" className="text-sky-300 underline underline-offset-4">
                        On the shopping list ({LIST_STATUS[line.onList.status]})
                      </Link>
                    ) : open ? (
                      <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(() => addShortageToShopping(line.id))}>
                        <ShoppingCart aria-hidden className="size-4" />
                        Add to shopping list
                      </Button>
                    ) : null}
                  </div>
                ) : data?.owner && line.onList ? (
                  <p className="mt-2">
                    <Link href="/garage/parts/shopping" className="text-sky-300 underline underline-offset-4">
                      On the shopping list ({LIST_STATUS[line.onList.status]})
                    </Link>
                  </p>
                ) : null}
                {open && (can.canEdit || can.canDelete) && editing === null ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {can.canEdit ? (
                      <Button type="button" variant="ghost" onClick={() => setEditing(line)} disabled={busy} aria-label={`Edit ${line.name}`}>
                        <Pencil aria-hidden className="size-4" />
                        Edit
                      </Button>
                    ) : null}
                    {can.canDelete ? (
                      <Button
                        type="button"
                        variant="ghost"
                       
                        disabled={busy}
                        aria-label={`Remove ${line.name}`}
                        onClick={() => {
                          if (window.confirm(`Remove “${line.name}” from the parts needed?`)) void run(() => removeNeededPart(line.id, line.version));
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                        Remove
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : editing === null ? (
        <p className="text-sm text-muted">No parts listed. Add the parts this fix needs to see whether your inventory has them.</p>
      ) : null}
    </section>
  );
}

/** Add or edit a line; the owner can fill it from inventory (linking the part). */
function NeededPartForm({
  issueId,
  line,
  owner,
  onDone,
  onCancel,
}: {
  issueId: string;
  line: NeededPart | null;
  owner: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const inventory = useInventoryOptions();
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState(line?.name ?? "");
  const [partNumber, setPartNumber] = useState(line?.partNumber ?? "");
  const [partId, setPartId] = useState(line?.partId ?? "");
  const [state, action] = useActionState<IssueActionState, FormData>(async (prev, formData) => {
    const result = await saveNeededPart(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};

  return (
    <div className="rounded-xl border border-white/15 p-3" data-testid="needed-part-form">
      {picking && inventory.parts ? (
        <InventoryPicker
          parts={inventory.parts}
          onChoose={(part) => {
            setName(part.name);
            setPartNumber(part.primaryNumber ?? "");
            setPartId(part.groupId);
            setPicking(false);
          }}
          onCancel={() => setPicking(false)}
        />
      ) : null}
      <form action={action} className={cn("space-y-3", picking && "hidden")} noValidate>
        <input type="hidden" name="issueId" value={issueId} />
        {line ? <input type="hidden" name="lineId" value={line.id} /> : null}
        {line ? <input type="hidden" name="version" value={line.version} /> : null}
        <input type="hidden" name="partId" value={partId} />
        {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
        {inventory.error ? <Alert tone="error">{inventory.error}</Alert> : null}
        {owner ? (
          <Button
            type="button"
            variant="secondary"
            disabled={inventory.loading}
            onClick={async () => {
              if (await inventory.load()) setPicking(true);
            }}
          >
            <PackageSearch aria-hidden className="size-4" />
            {inventory.loading ? "Loading inventory…" : "Choose from inventory"}
          </Button>
        ) : null}
        <Field
          label="Part name"
          name="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setPartId("");
          }}
          maxLength={200}
          error={errors.name?.[0]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Part number (optional)"
            name="partNumber"
            value={partNumber}
            onChange={(e) => {
              setPartNumber(e.target.value);
              setPartId("");
            }}
            maxLength={120}
            error={errors.partNumber?.[0]}
          />
          <Field
            label="Quantity"
            name="quantity"
            inputMode="decimal"
            defaultValue={state.values?.quantity ?? (line ? String(line.quantity) : "1")}
            error={errors.quantity?.[0]}
          />
        </div>
        <TextareaField label="Note (optional)" name="note" rows={2} maxLength={500} defaultValue={state.values?.note ?? line?.note ?? ""} error={errors.note?.[0]} />
        {partId ? <p className="text-sm text-sky-300">Linked to your inventory part.</p> : null}
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onCancel}>
            Cancel
          </Button>
          <SubmitButton pendingText="Saving…">{line ? "Save part" : "Add part"}</SubmitButton>
        </div>
      </form>
    </div>
  );
}
