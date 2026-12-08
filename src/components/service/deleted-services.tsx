"use client";

import { RotateCcw } from "lucide-react";
import { useActionState, useState } from "react";

import { restoreServiceRecord, type ServiceActionState } from "@/app/garage/service-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/field";
import { formatDate } from "@/lib/sleds/format";

export type DeletedService = {
  id: string;
  title: string;
  performedOn: string;
  deletedAt: string;
  /** Part lines returned to inventory when it was deleted (owner only). */
  returned: number;
};

/** Service records in Recently Deleted, with Restore (and optionally deducting returned parts again). */
export function DeletedServices({ sledId, records }: { sledId: string; records: DeletedService[] }) {
  if (!records.length) return null;
  return (
    <details className="mt-6 rounded-2xl border border-white/10 bg-surface/40 p-4" data-testid="deleted-services">
      <summary className="cursor-pointer text-sm font-semibold uppercase tracking-[0.2em] text-muted">
        Recently deleted service records ({records.length})
      </summary>
      <ul className="mt-3 divide-y divide-white/10">
        {records.map((r) => (
          <li key={r.id} className="py-3">
            <RestoreRow sledId={sledId} record={r} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function RestoreRow({ sledId, record }: { sledId: string; record: DeletedService }) {
  const [deductAgain, setDeductAgain] = useState(false);
  const [state, action, pending] = useActionState<ServiceActionState, FormData>(restoreServiceRecord, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="sledId" value={sledId} />
      <input type="hidden" name="entryId" value={record.id} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-semibold">{record.title}</span>{" "}
          <span className="text-sm text-muted">
            · {formatDate(record.performedOn)} · deleted {formatDate(record.deletedAt.slice(0, 10))}
          </span>
        </span>
        <Button type="submit" variant="secondary" disabled={pending}>
          <RotateCcw aria-hidden className="size-4" />
          {pending ? "Restoring…" : "Restore"}
        </Button>
      </div>
      {record.returned > 0 ? (
        <CheckboxField
          label="Deduct the parts again"
          name="deductAgain"
          checked={deductAgain}
          onChange={(e) => setDeductAgain(e.target.checked)}
          hint="Its parts were returned to inventory when it was deleted. Refused, changing nothing, if there isn't enough stock."
        />
      ) : null}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
    </form>
  );
}
