"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";

import { restoreLocation, restorePart } from "@/app/garage/parts/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { DeletedRow } from "@/lib/parts/types";
import { formatDate } from "@/lib/sleds/format";

/** Parts and locations deleted in the last 30 days, with Restore. */
export function RecentlyDeletedInventory({ parts, locations }: { parts: DeletedRow[]; locations: DeletedRow[] }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!parts.length && !locations.length) return null;

  async function restore(kind: "part" | "location", id: string) {
    setBusy(id);
    setError(null);
    const result = kind === "part" ? await restorePart(id) : await restoreLocation(id);
    setBusy(null);
    if (result.error) setError(result.error);
  }

  const rows = [...parts.map((r) => ({ ...r, kind: "part" as const })), ...locations.map((r) => ({ ...r, kind: "location" as const }))];
  return (
    <details className="rounded-2xl border border-white/10 bg-surface/40 p-4" data-testid="inventory-recently-deleted">
      <summary className="cursor-pointer text-sm font-semibold uppercase tracking-[0.2em] text-muted">Recently deleted ({rows.length})</summary>
      {error ? (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      <ul className="mt-3 divide-y divide-white/10">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-semibold">{r.name}</span>{" "}
              <span className="text-sm text-muted">
                · {r.kind === "part" ? "Part" : "Location"} · deleted {formatDate(r.deletedAt.slice(0, 10))}
              </span>
            </span>
            <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => restore(r.kind, r.id)}>
              <RotateCcw aria-hidden className="size-4" />
              {busy === r.id ? "Restoring…" : "Restore"}
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
