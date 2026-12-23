"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field } from "@/components/ui/field";
import { LIMITS } from "@/lib/checklists/types";

/** How often an open checklist checks for changes made on other devices (T6). */
export const SYNC_MS = 15_000;

/**
 * Picks up changes from other devices: every 15 seconds while the page is
 * showing, and as soon as it is shown again. Never while a window is open or
 * a change of ours is still saving. (A refresh keeps whatever is being typed,
 * so Quick Add can stay ready while the list updates.)
 */
export function useAutoRefresh(paused = false) {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return;
      router.refresh();
    };
    const timer = window.setInterval(refresh, SYNC_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [paused, router]);
}

/** A yes/no confirmation. */
export function ConfirmSheet({
  open,
  title,
  description,
  yes,
  onYes,
  onClose,
  busy,
}: {
  open: boolean;
  title: string;
  description?: string;
  yes: string;
  onYes: () => void;
  onClose: () => void;
  busy?: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} description={description}>
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="secondary" size="lg" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" size="lg" onClick={onYes} disabled={busy}>
          {yes}
        </Button>
      </div>
    </Sheet>
  );
}

export type TripValues = { name: string; destination: string; departsOn: string };

/** Trip name, destination and departure date: all optional. */
export function TripFields({ values, onChange }: { values: TripValues; onChange: (v: TripValues) => void }) {
  return (
    <div className="grid gap-4">
      <Field
        label="Trip name (optional)"
        name="name"
        value={values.name}
        maxLength={LIMITS.name}
        onChange={(e) => onChange({ ...values, name: e.target.value })}
        placeholder="Tug Hill weekend"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Destination (optional)"
          name="destination"
          value={values.destination}
          maxLength={LIMITS.destination}
          onChange={(e) => onChange({ ...values, destination: e.target.value })}
        />
        <Field
          label="Departure date (optional)"
          name="departsOn"
          type="date"
          value={values.departsOn}
          onChange={(e) => onChange({ ...values, departsOn: e.target.value })}
        />
      </div>
    </div>
  );
}

/** "12 of 30" with a bar; green once everything is ticked. */
export function Progress({ done, total, large, muted }: { done: number; total: number; large?: boolean; muted?: boolean }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done === total;
  return (
    <div className="space-y-1.5" data-testid="checklist-progress">
      <p className={cn("font-semibold", large ? "text-lg" : "text-sm")}>
        {total === 0 ? "No items yet" : complete ? `All ${total} done` : `${done} of ${total} done`}
      </p>
      <div
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className={cn("overflow-hidden rounded-full bg-white/10", large ? "h-3" : "h-2")}
      >
        <div className={cn("h-full rounded-full", muted ? "bg-white/35" : complete ? "bg-emerald-500" : "bg-accent")} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function Message({ tone, children, onDismiss }: { tone: "error" | "success"; children: ReactNode; onDismiss: () => void }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-testid="checklist-message"
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-base",
        tone === "error" ? "border-accent/40 bg-accent/10" : "border-emerald-500/40 bg-emerald-500/10",
      )}
    >
      <div className="min-w-0">{children}</div>
      <button type="button" onClick={onDismiss} className="shrink-0 p-2 text-muted hover:text-foreground" aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
