import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { InventoryPhotos } from "@/components/parts/inventory-photos";
import { AddToShoppingButton, DeletePartButton } from "@/components/parts/part-buttons";
import { Badge, StockBadge } from "@/components/parts/shared";
import { card, sectionTitle } from "@/components/parts/styles";
import { StockActions } from "@/components/parts/stock-actions";
import { BackLink } from "@/components/sleds/back-link";
import { SledSkeleton } from "@/components/sleds/skeletons";
import { cn } from "@/components/ui/cn";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getPart, groupRootOf, listLocationOptions, listOwnedSleds } from "@/lib/parts/queries";
import {
  conditionBreakdown,
  conditionLabel,
  formatQuantity,
  NUMBER_KIND_LABEL,
  REASON_LABEL,
  TRANSACTION_LABEL,
  vehicleFitLabel,
  type PartTransaction,
} from "@/lib/parts/types";
import { formatUsd } from "@/lib/service/costs";
import { formatDate } from "@/lib/sleds/format";
import { sledIdSchema } from "@/lib/sleds/validation";

export const metadata: Metadata = { title: "Part" };

const NOTICES: Record<string, string> = {
  added: "Part added.",
  updated: "Changes saved.",
  stock: "Stock added.",
};

export default function PartPage({ params, searchParams }: PageProps<"/garage/parts/[partId]">) {
  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href="/garage/parts">Parts</BackLink>
      <Suspense fallback={<SledSkeleton />}>
        <Part params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Part({ params, searchParams }: Pick<PageProps<"/garage/parts/[partId]">, "params" | "searchParams">) {
  const { partId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/garage/parts/${partId}`);
  if (!sledIdSchema.safeParse(partId).success) notFound();
  // A condition record opens its part's card.
  const rootId = await groupRootOf(partId);
  if (rootId && rootId !== partId) redirect(`/garage/parts/${rootId}`);
  const [part, locations, sleds] = await Promise.all([getPart(partId), listLocationOptions(), listOwnedSleds(user.id)]);
  if (!part) notFound();
  const notice = typeof query.saved === "string" ? NOTICES[query.saved] : undefined;
  const sledName = new Map(sleds.map((s) => [s.id, s.name]));

  if (part.deletedAt) {
    return (
      <div className="mt-6">
        <Alert tone="error">“{part.name}” is in Recently Deleted. Restore it from the Parts page to use it again.</Alert>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-8">
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <section className="grid gap-6 lg:grid-cols-[1.3fr_1fr]" aria-labelledby="part-name">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <StockBadge status={part.status} />
            {part.members.length < 2 && part.condition ? <Badge>{conditionLabel(part.condition)}</Badge> : null}
            {part.category ? <Badge>{part.category}</Badge> : null}
          </div>
          <h1 id="part-name" className="font-display text-4xl font-extrabold uppercase italic leading-none tracking-tight sm:text-5xl">
            {part.name}
          </h1>
          {part.primaryNumber || part.manufacturer ? (
            <p className="text-lg text-muted">{[part.manufacturer, part.primaryNumber].filter(Boolean).join(" · ")}</p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-2">
            <ButtonLink href={`/garage/parts/${part.id}/edit`} variant="secondary">
              <Pencil aria-hidden className="size-4" />
              Edit details
            </ButtonLink>
            <AddToShoppingButton part={part} />
            <DeletePartButton partId={part.id} version={part.version} name={part.name} />
          </div>
        </div>

        <div className={cn(card, "space-y-4 p-5")}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={sectionTitle}>On hand</h2>
            <p>
              <span className="font-display text-4xl font-bold tabular-nums" data-testid="part-on-hand">
                {formatQuantity(part.onHand)}
              </span>
              {part.minQuantity != null ? <span className="ml-2 text-sm text-muted">min {formatQuantity(part.minQuantity)}</span> : null}
            </p>
          </div>
          {part.members.length > 1 || part.condition ? (
            <div className="space-y-3" data-testid="part-conditions">
              {conditionBreakdown(part).map(({ member, label }) => (
                <div key={member.id} className="rounded-xl border border-white/10" data-testid="part-condition" data-condition={member.condition ?? ""}>
                  <p className="flex items-baseline justify-between px-3 pt-2">
                    <span className="font-semibold">{label}</span>
                    <span className="font-display text-xl font-bold tabular-nums">{formatQuantity(member.onHand)}</span>
                  </p>
                  {member.stock.length ? (
                    <ul className="divide-y divide-white/10 pb-1">
                      {member.stock.map((s) => (
                        <li key={s.locationId ?? "unassigned"} className="flex items-center justify-between px-3 py-1.5 text-sm">
                          <span className="card-detail">{s.location}</span>
                          <span className="tabular-nums">{formatQuantity(s.quantity)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-3 pb-2 text-sm text-muted">None in stock.</p>
                  )}
                </div>
              ))}
            </div>
          ) : part.stock.length ? (
            <ul className="divide-y divide-white/10 rounded-xl border border-white/10" data-testid="part-stock">
              {part.stock.map((s) => (
                <li key={s.locationId ?? "unassigned"} className="flex items-center justify-between px-3 py-2">
                  <span className="card-detail">{s.location}</span>
                  <span className="font-semibold tabular-nums">{formatQuantity(s.quantity)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">None in stock.</p>
          )}
          <StockActions part={part} locations={locations} />
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className={cn(card, "space-y-3 p-5")}>
          <h2 className={sectionTitle}>Details</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Detail label="Manufacturer" value={part.manufacturer} />
            <Detail label="Category" value={part.category} />
            {part.members.length > 1 ? (
              part.members.map((m) => (
                <Detail key={m.id} label={`Unit price, ${conditionLabel(m.condition)}`} value={m.unitPrice != null ? formatUsd(m.unitPrice) : null} />
              ))
            ) : (
              <>
                <Detail label="Condition" value={part.condition ? conditionLabel(part.condition) : null} />
                <Detail label="Unit price" value={part.unitPrice != null ? formatUsd(part.unitPrice) : null} />
              </>
            )}
            <Detail label="Minimum quantity" value={part.minQuantity != null ? formatQuantity(part.minQuantity) : null} />
            <Detail label="Stock value" value={stockValue(part.members)} />
          </dl>
          {part.notes ? <p className="whitespace-pre-wrap text-sm">{part.notes}</p> : null}
        </div>

        <div className={cn(card, "space-y-3 p-5")}>
          <h2 className={sectionTitle}>Part numbers</h2>
          {part.numbers.length ? (
            <ul className="space-y-1.5" data-testid="part-number-list">
              {part.numbers.map((n) => (
                <li key={n.id} className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono font-semibold">{n.number}</span>
                  <Badge tone={n.kind === "primary" ? "blue" : "neutral"}>{NUMBER_KIND_LABEL[n.kind]}</Badge>
                  {n.note ? <span className="text-sm text-muted">{n.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No part numbers.</p>
          )}
          <h2 className={cn(sectionTitle, "pt-3")}>Fits</h2>
          {part.isUniversal ? (
            <p>Universal</p>
          ) : part.sledIds.length || part.vehicleFits.length ? (
            <ul className="space-y-1 text-sm">
              {part.sledIds.map((id) => (
                <li key={id}>
                  <Link href={`/garage/${id}`} className="font-semibold underline-offset-4 hover:underline">
                    {sledName.get(id) ?? "Snowmobile"}
                  </Link>
                </li>
              ))}
              {part.vehicleFits.map((f) => (
                <li key={f.id}>{vehicleFitLabel(f)}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Not set.</p>
          )}
        </div>
      </section>

      <section className={cn(card, "space-y-3 p-5")} aria-labelledby="photos-heading">
        <h2 id="photos-heading" className={sectionTitle}>
          Photos
        </h2>
        <InventoryPhotos target={{ partId: part.id }} photos={part.photos} label={part.name} />
      </section>

      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="font-display text-2xl font-bold uppercase tracking-wide">
          History
        </h2>
        {part.history.length ? (
          <ul className={cn(card, "mt-4 divide-y divide-white/10")} data-testid="part-history">
            {part.history.map((h) => (
              <HistoryRow key={h.id} row={h} showCondition={part.members.length > 1 || part.condition != null} />
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted">No stock changes yet.</p>
        )}
      </section>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value ?? "—"}</dd>
    </div>
  );
}

/** Priced records only; null when no condition has a price. */
function stockValue(members: { unitPrice: number | null; onHand: number }[]): string | null {
  const priced = members.filter((m) => m.unitPrice != null);
  return priced.length ? formatUsd(priced.reduce((sum, m) => sum + (m.unitPrice ?? 0) * m.onHand, 0)) : null;
}

function HistoryRow({ row, showCondition }: { row: PartTransaction; showCondition: boolean }) {
  const incoming = row.kind === "add" || row.kind === "receive" || row.kind === "return";
  const sign = row.kind === "transfer" ? "" : incoming ? "+" : "−";
  const where = row.kind === "transfer" ? `${row.from} → ${row.to}` : incoming ? row.to : row.from;
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
      <div className="min-w-0">
        <p className="card-title font-semibold">
          {TRANSACTION_LABEL[row.kind]}
          {showCondition ? <span className="font-normal"> · {conditionLabel(row.condition)}</span> : null}
          {row.reason && row.kind !== "install" && row.kind !== "receive" ? <span className="font-normal text-muted"> · {REASON_LABEL[row.reason]}</span> : null}
        </p>
        <p className="card-detail text-muted">
          {formatDate(row.occurredOn)} · {where}
          {row.entry ? (
            <>
              {" · "}
              <Link href={`/garage/${row.entry.sledId}#service-history`} className="underline-offset-4 hover:underline">
                {row.entry.title}
              </Link>
            </>
          ) : null}
          {row.shoppingItemId ? (
            <>
              {" · "}
              <Link href={`/garage/parts/shopping#item-${row.shoppingItemId}`} className="underline-offset-4 hover:underline">
                Shopping list
              </Link>
            </>
          ) : null}
        </p>
        {row.notes ? <p className="card-detail">{row.notes}</p> : null}
      </div>
      <span className={cn("font-display text-xl font-bold tabular-nums", incoming ? "text-emerald-300" : row.kind === "transfer" ? "" : "text-accent-hot")}>
        {sign}
        {formatQuantity(row.quantity)}
      </span>
    </li>
  );
}
