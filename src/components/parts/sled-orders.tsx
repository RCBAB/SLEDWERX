"use client";

import { PackageCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { setShoppingInstalled } from "@/app/garage/parts/actions";
import { cn } from "@/components/ui/cn";
import { ORDER_STAGE_LABEL, ORDER_STAGES, formatQuantity, type OrderStage, type SledOrder } from "@/lib/parts/types";
import { useLocalToday } from "@/lib/sleds/use-local-today";

const STAGE_TONE: Record<OrderStage, string> = {
  need_to_order: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  on_order: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  awaiting_install: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
};
const STAGE_SHORT: Record<OrderStage, string> = {
  need_to_order: "Need to order",
  on_order: "On order",
  awaiting_install: "Received",
};

/**
 * Outstanding parts for a snowmobile: Need to order, On order, and Received
 * (awaiting installation), each linking to its shopping list item. Received
 * parts can be marked installed here. Informational only: none of this
 * changes ride readiness. Shown only to the owner (the shopping list is private).
 */
export function SledOrders({ orders, big = false, className }: { orders: SledOrder[]; big?: boolean; className?: string }) {
  const today = useLocalToday();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!orders.length) return null;

  async function installed(order: SledOrder) {
    setBusy(order.id);
    setError(null);
    const result = await setShoppingInstalled(order.id, order.version, today);
    setBusy(null);
    if (result.error) setError(result.error);
  }

  return (
    <section className={cn("space-y-2", className)} aria-label="Parts on order" data-testid="sled-orders">
      <h3 className={cn("font-semibold uppercase tracking-[0.15em] text-muted", big ? "text-base" : "text-xs")}>Parts on order</h3>
      <ul className="space-y-1.5">
        {ORDER_STAGES.flatMap((stage) => orders.filter((o) => o.stage === stage)).map((o) => (
          <li
            key={o.id}
            data-testid="sled-order"
            data-stage={o.stage}
            className={cn("flex flex-wrap items-center gap-2 rounded-xl border bg-background/40 px-3 py-2", "border-white/10")}
          >
            <Link href={`/garage/parts/shopping#item-${o.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 underline-offset-4 hover:underline">
              <span
                className={cn("shrink-0 rounded-full border px-2 py-0.5 font-semibold", big ? "text-sm" : "text-xs", STAGE_TONE[o.stage])}
                title={ORDER_STAGE_LABEL[o.stage]}
              >
                {STAGE_SHORT[o.stage]}
              </span>
              <span className={cn("min-w-0 font-semibold [overflow-wrap:anywhere]", big ? "text-lg" : "text-sm")}>
                {formatQuantity(o.quantity)} × {o.name}
              </span>
              {o.partNumber ? <span className={cn("font-mono text-muted", big ? "text-base" : "text-xs")}>{o.partNumber}</span> : null}
              {o.stage === "on_order" && o.received > 0 ? (
                <span className={cn("text-muted", big ? "text-base" : "text-xs")}>({formatQuantity(o.received)} received)</span>
              ) : null}
            </Link>
            {o.stage === "awaiting_install" ? (
              <button
                type="button"
                onClick={() => installed(o)}
                disabled={busy !== null}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/15 px-3 font-semibold hover:border-white/30 disabled:opacity-60",
                  big ? "text-base" : "text-sm",
                )}
              >
                <PackageCheck aria-hidden className="size-4" />
                {busy === o.id ? "Saving…" : "Mark installed"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? <p className="text-sm text-accent-hot">{error}</p> : null}
    </section>
  );
}
