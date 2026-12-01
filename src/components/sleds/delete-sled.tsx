"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { deleteSled, restoreSled } from "@/app/garage/actions";
import { Sheet } from "@/components/board/sheet";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { sledIdentity } from "@/lib/sleds/format";

/** Red outlined, 48 px high: a large touch target that can't be mistaken for Save. */
const DANGER =
  "inline-flex h-12 items-center justify-center gap-2 rounded-lg border-2 border-red-500 bg-transparent px-6 text-base font-semibold text-red-300 " +
  "hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";

const CONNECTION = "Couldn't reach SledWerx. Check the connection and try again.";

/**
 * Delete snowmobile, in its own section at the bottom of Edit details, apart
 * from Save changes (owner only; the database refuses anyone else). A
 * confirmation says exactly which snowmobile and what happens: it moves to
 * Recently Deleted with all its history and can be restored from My
 * Snowmobiles for 30 days. Nothing is permanently deleted.
 */
export function DeleteSled({
  sledId,
  version,
  description,
  nickname,
}: {
  sledId: string;
  version: number;
  description: string;
  nickname: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  const identity = sledIdentity(description, nickname);

  // Leave for My Snowmobiles only once the confirmation has closed. Next keeps
  // this page alive (hidden) after navigating, and a modal dialog left open
  // there would block every tap and click on the next page.
  useEffect(() => {
    if (deleted) router.push(`/garage?deleted=${sledId}`);
  }, [deleted, router, sledId]);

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
      // Close the confirmation, then go back to My Snowmobiles, which confirms it.
      setOpen(false);
      setDeleted(true);
    } catch {
      setError(CONNECTION);
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="delete-sled" className="mt-12 border-t border-white/10 pt-8">
      <h2 id="delete-sled" className="font-display text-2xl font-bold uppercase italic">
        Delete snowmobile
      </h2>
      <p className="mt-2 text-muted">
        Removes the {identity} from your garage. Its history is kept, and you can restore it from My Snowmobiles for 30 days.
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

      <Sheet open={open} onClose={() => !busy && setOpen(false)} title="Delete snowmobile?" description={identity}>
        <div className="space-y-3 text-base" data-testid="delete-sled-details">
          <p>
            The <strong>{identity}</strong> moves to Recently Deleted:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-muted">
            <li>It disappears from My Snowmobiles, the Garage Board and the Wall Display.</li>
            <li>
              Nothing is erased. Its maintenance history, mileage and hours, suspension setups, issues and photo are kept, read-only, and
              come back exactly as they were when you restore it.
            </li>
            <li>You can restore it from Recently Deleted in My Snowmobiles for 30 days. After that it can no longer be restored.</li>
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

/** Restore, in Recently Deleted on My Snowmobiles (owner only, within 30 days). */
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
      // My Snowmobiles again, with it back in the list and a message saying so.
      router.replace(`/garage?restored=${sledId}`);
    } catch {
      setError(CONNECTION);
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        size="lg"
        onClick={() => void restore()}
        disabled={busy}
        aria-label={`Restore ${name}`}
        className="w-full sm:w-auto"
      >
        <RotateCcw aria-hidden className="size-5" />
        {busy ? "Restoring…" : "Restore"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}

const noSubscribe = () => () => {};
const DATE: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" };

/** A date in the viewer's own time zone (the server, which doesn't know it, renders UTC until the page is interactive). */
export function LocalDate({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    noSubscribe,
    () => new Date(iso).toLocaleDateString("en-US", DATE),
    () => new Date(iso).toLocaleDateString("en-US", { ...DATE, timeZone: "UTC" }),
  );
  return <time dateTime={iso}>{text}</time>;
}
