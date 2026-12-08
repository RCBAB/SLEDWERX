"use client";

import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { deleteLocation, saveLocation, type PartsActionState } from "@/app/garage/parts/actions";
import { Sheet } from "@/components/board/sheet";
import { cn } from "@/components/ui/cn";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { CONDITION_LABEL, formatQuantity, type StorageLocation } from "@/lib/parts/types";

import { InventoryPhotos } from "./inventory-photos";
import { card, sectionTitle } from "./styles";

/** Storage locations: photos, notes, and the parts stored at each; Unassigned last. */
export function LocationsView({ locations, unassigned }: { locations: StorageLocation[]; unassigned: StorageLocation["parts"] }) {
  const [editing, setEditing] = useState<StorageLocation | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(location: StorageLocation) {
    setError(null);
    if (!window.confirm(`Delete “${location.name}”? It can be restored from Recently Deleted on the Parts page for 30 days.`)) return;
    const result = await deleteLocation(location.id, location.version);
    if (result.error) setError(result.error);
  }

  return (
    <div className="space-y-6">
      <Button type="button" size="lg" onClick={() => setEditing("new")}>
        <Plus aria-hidden className="size-4" />
        Add location
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {!locations.length ? <p className="text-muted">No storage locations yet. Add shelves, bins or cabinets to know where each part is.</p> : null}

      <ul className="space-y-4" data-testid="locations">
        {locations.map((l) => (
          <li key={l.id} className={cn(card, "space-y-4 p-5")}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="card-title flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
                  <MapPin aria-hidden className="size-5 shrink-0 text-accent" />
                  {l.name}
                </h2>
                {l.description ? <p className="card-detail text-muted">{l.description}</p> : null}
              </div>
              <div className="flex gap-1">
                <Button type="button" variant="ghost" onClick={() => setEditing(l)} aria-label={`Edit ${l.name}`}>
                  <Pencil aria-hidden className="size-4" />
                  Edit
                </Button>
                <Button type="button" variant="ghost" onClick={() => remove(l)} aria-label={`Delete ${l.name}`}>
                  <Trash2 aria-hidden className="size-4" />
                  Delete
                </Button>
              </div>
            </div>
            {l.notes ? <p className="whitespace-pre-wrap text-sm">{l.notes}</p> : null}
            <PartsList parts={l.parts} />
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-muted">Photos ({l.photos.length})</summary>
              <div className="mt-3">
                <InventoryPhotos target={{ locationId: l.id }} photos={l.photos} label={l.name} />
              </div>
            </details>
          </li>
        ))}
        <li className={cn(card, "space-y-3 p-5")} data-testid="unassigned">
          <h2 className="card-title font-display text-2xl font-bold uppercase tracking-wide">Unassigned</h2>
          <p className="card-detail text-muted">Stock not stored at a location yet.</p>
          <PartsList parts={unassigned} />
        </li>
      </ul>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add location" : "Edit location"}>
        {editing ? <LocationForm location={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  );
}

function PartsList({ parts }: { parts: StorageLocation["parts"] }) {
  if (!parts.length) return <p className="text-sm text-muted">Empty.</p>;
  return (
    <div>
      <h3 className={sectionTitle}>Parts here</h3>
      <ul className="mt-2 divide-y divide-white/10 rounded-xl border border-white/10">
        {parts.map((p) => (
          <li key={p.partId}>
            <Link href={`/garage/parts/${p.partId}`} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 hover:bg-white/5">
              <span className="card-detail min-w-0">
                <span className="font-semibold">{p.name}</span>
                {p.condition ? <span> ({CONDITION_LABEL[p.condition]})</span> : null}
                {p.primaryNumber ? <span className="text-muted"> · {p.primaryNumber}</span> : null}
              </span>
              <span className="font-semibold tabular-nums">{formatQuantity(p.quantity)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LocationForm({ location, onDone }: { location?: StorageLocation; onDone: () => void }) {
  const [state, action] = useActionState<PartsActionState, FormData>(async (prev, formData) => {
    const result = await saveLocation(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const v = state.values;
  return (
    <form action={action} className="space-y-4" noValidate>
      {location ? (
        <>
          <input type="hidden" name="locationId" value={location.id} />
          <input type="hidden" name="version" value={location.version} />
        </>
      ) : null}
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Name" name="name" maxLength={80} autoComplete="off" defaultValue={v?.name ?? location?.name ?? ""} error={errors.name?.[0]} placeholder="e.g. Shelf A, Bin 3" />
      <Field label="Description (optional)" name="description" maxLength={500} defaultValue={v?.description ?? location?.description ?? ""} error={errors.description?.[0]} />
      <TextareaField label="Notes (optional)" name="notes" maxLength={2000} defaultValue={v?.notes ?? location?.notes ?? ""} error={errors.notes?.[0]} />
      <SubmitButton pendingText="Saving…">{location ? "Save changes" : "Add location"}</SubmitButton>
    </form>
  );
}
