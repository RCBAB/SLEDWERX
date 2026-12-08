"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState } from "react";

import { deleteService, deleteServiceRecord, type ServiceActionState } from "@/app/garage/service-actions";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";

const buttonClass =
  "inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-white/5 hover:text-accent-hot disabled:opacity-60";

/**
 * Deletes a service record (soft delete, recoverable for 30 days). Owners and
 * editors. A record that deducted parts from inventory asks first whether to
 * return them (D4); stock never changes on its own.
 */
export function DeleteServiceButton({
  sledId,
  entryId,
  version,
  title,
  deducted = 0,
}: {
  sledId: string;
  entryId: string;
  version: number;
  title: string;
  deducted?: number;
}) {
  if (deducted > 0) return <DeleteWithInventory sledId={sledId} entryId={entryId} version={version} title={title} deducted={deducted} />;
  return <PlainDelete sledId={sledId} entryId={entryId} version={version} title={title} />;
}

function PlainDelete({ sledId, entryId, version, title }: { sledId: string; entryId: string; version: number; title: string }) {
  const [state, action, pending] = useActionState<ServiceActionState, FormData>(deleteService, {});
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Delete “${title}”? It can be recovered for 30 days.`)) event.preventDefault();
      }}
    >
      <input type="hidden" name="sledId" value={sledId} />
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="version" value={version} />
      <button type="submit" disabled={pending} className={buttonClass}>
        <Trash2 aria-hidden className="size-4" />
        {pending ? "Deleting…" : "Delete"}
      </button>
      {state.error ? <p className="text-sm text-accent-hot">{state.error}</p> : null}
    </form>
  );
}

function DeleteWithInventory({
  sledId,
  entryId,
  version,
  title,
  deducted,
}: {
  sledId: string;
  entryId: string;
  version: number;
  title: string;
  deducted: number;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<"return" | "keep" | null>(null);
  const [state, action] = useActionState<ServiceActionState, FormData>(async (prev, formData) => {
    const result = await deleteServiceRecord(prev, formData);
    if (result.ok) setOpen(false);
    return result;
  }, {});
  return (
    <>
      <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden className="size-4" />
        Delete
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Delete service record" description={title}>
        <form action={action} className="space-y-4" data-testid="delete-with-inventory">
          <input type="hidden" name="sledId" value={sledId} />
          <input type="hidden" name="entryId" value={entryId} />
          <input type="hidden" name="version" value={version} />
          <p className="text-sm">
            This record took {deducted === 1 ? "a part" : `${deducted} part lines`} from your inventory. The record can be restored from Recently
            Deleted for 30 days.
          </p>
          {state.error ? <Alert tone="error">{state.error}</Alert> : null}
          <fieldset className="space-y-2">
            <legend className="sr-only">Inventory</legend>
            {(
              [
                ["return", "Return the parts to inventory", "They go back to where they were taken from."],
                ["keep", "Delete without changing inventory", "Use this if the parts were really used."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className="flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3 has-[:checked]:border-accent has-[:checked]:bg-accent/10"
              >
                <input type="radio" name="inventory" value={value} checked={choice === value} onChange={() => setChoice(value)} className="mt-1 size-5" />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-sm text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {choice ? <SubmitButton pendingText="Deleting…">Delete record</SubmitButton> : null}
        </form>
      </Sheet>
    </>
  );
}
