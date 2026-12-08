"use client";

import { ShoppingCart, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { deletePart } from "@/app/garage/parts/actions";
import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import type { InventoryPart } from "@/lib/parts/types";

import { RestockForm } from "./inventory-view";

/** Moves a part to Recently Deleted (30 days). Its stock and history are kept. */
export function DeletePartButton({ partId, version, name }: { partId: string; version: number; name: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm(`Delete “${name}”? It can be restored from Recently Deleted on the Parts page for 30 days.`)) return;
          setBusy(true);
          const result = await deletePart(partId, version);
          setBusy(false);
          if (result.error) setError(result.error);
          else router.push("/garage/parts");
        }}
      >
        <Trash2 aria-hidden className="size-4" />
        {busy ? "Deleting…" : "Delete"}
      </Button>
      {error ? <p className="text-sm text-accent-hot">{error}</p> : null}
    </div>
  );
}

export function AddToShoppingButton({ part }: { part: InventoryPart }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        <ShoppingCart aria-hidden className="size-4" />
        {done ? "Added to shopping list" : "Add to shopping list"}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add to shopping list" description={part.name}>
        {open ? (
          <RestockForm
            part={part}
            onDone={() => {
              setOpen(false);
              setDone(true);
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}
