"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { deleteSled, restoreSled } from "@/app/garage/actions";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const DANGER =
  "inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-red-400/40 bg-red-500/10 px-6 text-base font-semibold text-red-200 " +
  "hover:bg-red-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Delete snowmobile, at the bottom of Edit details (owner only; the database
 * refuses anyone else). A confirmation explains what happens: the snowmobile
 * moves to Recently Deleted with all its history, and can be restored from My
 * Snowmobiles for 30 days. Nothing is permanently deleted.
 */
export function DeleteSled({ sledId, version, name }: { sledId: string; version: number; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await deleteSled(sledId, version);
      if (!result.ok) {
        setError(result.error ?? "Something went wrong. Please try again.");
        setBusy(false);
        return;
      }
      // Back to My Snowmobiles, which says where it went (busy until the page changes).
      router.push(`/garage?deleted=${sledId}`);
    } catch {
      setError("Couldn't reach SledWerx. Check the connection and try again.");
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="delete-sled" className="mt-8 rounded-2xl border border-red-400/20 bg-red-500/[0.04] p-5 sm:p-8">
      <h2 id="delete-sled" className="font-display text-2xl font-bold uppercase italic">
        Delete snowmobile
      </h2>
      <p className="mt-2 text-muted">
        Moves {name} to Recently Deleted. Its history is kept, and you can restore it from My Snowmobiles for 30 days.
      </p>
      <button
        type="button"
        className={`${DANGER} mt-4`}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <Trash2 aria-hidden className="size-5" />
        Delete snowmobile
      </button>

      <Sheet open={open} onClose={() => !busy && setOpen(false)} title="Delete snowmobile?" description={name}>
        <div className="space-y-3 text-base">
          <p>{name} will move to Recently Deleted:</p>
          <ul className="list-disc space-y-1.5 pl-5 text-muted">
            <li>It disappears from My Snowmobiles, the Garage Board and the Wall Display.</li>
            <li>
              Nothing is erased. Its maintenance history, mileage and hours, suspension setups, issues and photo are kept, read-only, and
              come back exactly as they were when you restore it.
            </li>
            <li>You can restore it from the Recently deleted section of My Snowmobiles for 30 days.</li>
            <li>
              Anyone you&apos;ve shared it with loses access right away, and doesn&apos;t get it back automatically when you restore it.
            </li>
          </ul>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
          <Button type="button" variant="secondary" size="lg" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <button type="button" className={DANGER} onClick={() => void confirm()} disabled={busy}>
            {busy ? "Deleting…" : "Delete snowmobile"}
          </button>
        </div>
      </Sheet>
    </section>
  );
}

/** Restore, in the Recently deleted section of My Snowmobiles (owner only). */
export function RestoreSled({ sledId, version, name }: { sledId: string; version: number; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await restoreSled(sledId, version);
      if (!result.ok) {
        setError(result.error ?? "Something went wrong. Please try again.");
        setBusy(false);
        return;
      }
      // My Snowmobiles again, with it back in the list and a note saying so.
      router.replace(`/garage?restored=${sledId}`);
    } catch {
      setError("Couldn't reach SledWerx. Check the connection and try again.");
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <Button type="button" variant="secondary" size="lg" onClick={() => void restore()} disabled={busy} aria-label={`Restore ${name}`}>
        <RotateCcw aria-hidden className="size-5" />
        {busy ? "Restoring…" : "Restore"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
