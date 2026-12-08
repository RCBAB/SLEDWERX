import { Bike, Plus } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SledOrders } from "@/components/parts/sled-orders";
import { DeletedSleds } from "@/components/sleds/deleted-sleds";
import { SledCard } from "@/components/sleds/sled-card";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { sledsWithCriticalIssues } from "@/lib/issues/queries";
import { listSledOrders } from "@/lib/parts/queries";
import type { SledOrder } from "@/lib/parts/types";
import { sledDescription, sledIdentity } from "@/lib/sleds/format";
import { listDeletedSleds, listSleds, type SledListItem } from "@/lib/sleds/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My Snowmobiles" };

export default function GaragePage({ searchParams }: PageProps<"/garage">) {
  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">
          My Snowmobiles
        </h1>
        <ButtonLink href="/garage/new" className="hidden sm:inline-flex">
          <Plus aria-hidden className="size-4" />
          Add snowmobile
        </ButtonLink>
      </div>
      <Suspense fallback={<GarageSkeleton />}>
        <SledList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SledList({ searchParams }: Pick<PageProps<"/garage">, "searchParams">) {
  const user = await requireUser("/garage");
  const supabase = await createClient();

  const [{ data: profile }, sleds, deleted, query] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    listSleds(),
    listDeletedSleds(user.id),
    searchParams,
  ]);
  // After Delete snowmobile or Restore: say what happened, by name.
  const justDeleted = deleted.find((sled) => sled.id === query.deleted);
  const justRestored = sleds.find((sled) => sled.id === query.restored);

  // Sleds with an open Critical issue show "Not ready" instead of "Ready".
  const [critical, orders] = await Promise.all([
    sledsWithCriticalIssues(sleds.map((sled) => sled.id)),
    // The owner's own shopping list only (informational).
    listSledOrders(sleds.filter((sled) => sled.ownerId === user.id).map((sled) => sled.id)),
  ]);
  const greeting = profile?.display_name ? `Welcome, ${profile.display_name}.` : "Welcome to your garage.";
  const owned = sleds.filter((sled) => sled.ownerId === user.id);
  const shared = sleds.filter((sled) => sled.ownerId !== user.id);

  return (
    <>
      <p className="mt-2 text-muted">{greeting}</p>
      {justDeleted ? (
        <div className="mt-4">
          <Alert tone="success">
            The {sledIdentity(justDeleted.description, justDeleted.nickname)} moved to Recently Deleted, with all its history. You can restore
            it below for 30 days.
          </Alert>
        </div>
      ) : null}
      {justRestored ? (
        <div className="mt-4">
          <Alert tone="success">
            The {sledIdentity(sledDescription({ model_year: justRestored.modelYear, make: justRestored.make, model: justRestored.model }), justRestored.nickname)}{" "}
            is back, with all its history.
          </Alert>
        </div>
      ) : null}

      {owned.length === 0 ? (
        <section
          aria-labelledby="empty-garage"
          className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-white/15 bg-surface/40 px-6 py-14 text-center"
        >
          <span className="grid size-16 place-items-center rounded-2xl bg-accent/15">
            <Bike aria-hidden className="size-8 text-accent" />
          </span>
          <h2 id="empty-garage" className="mt-5 font-display text-2xl font-bold uppercase tracking-wide">
            No snowmobiles yet
          </h2>
          <p className="mt-2 max-w-sm text-muted">
            Add your first sled to start tracking its mileage and engine hours.
          </p>
          <ButtonLink href="/garage/new" size="lg" className="mt-6">
            <Plus aria-hidden className="size-4" />
            Add snowmobile
          </ButtonLink>
        </section>
      ) : (
        <>
          <SledGrid title="Your snowmobiles" sleds={owned} critical={critical} orders={orders} />
          <ButtonLink href="/garage/new" size="lg" className="mt-6 w-full sm:hidden">
            <Plus aria-hidden className="size-4" />
            Add snowmobile
          </ButtonLink>
        </>
      )}

      {shared.length > 0 ? <SledGrid title="Shared with you" sleds={shared} critical={critical} /> : null}
      {deleted.length > 0 ? <DeletedSleds sleds={deleted} open={Boolean(justDeleted)} /> : null}
    </>
  );
}

function SledGrid({
  title,
  sleds,
  critical,
  orders,
}: {
  title: string;
  sleds: SledListItem[];
  critical: Set<string>;
  orders?: Map<string, SledOrder[]>;
}) {
  const id = `grid-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <section className="mt-8" aria-labelledby={id}>
      <h2 id={id} className="text-sm font-semibold uppercase tracking-[0.2em] text-muted">
        {title}
      </h2>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {sleds.map((sled) => (
          <li key={sled.id} className="min-w-0">
            <SledCard sled={sled} criticalIssue={critical.has(sled.id)}>
              {orders?.get(sled.id)?.length ? <SledOrders orders={orders.get(sled.id) ?? []} /> : null}
            </SledCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GarageSkeleton() {
  return (
    <div aria-hidden className="mt-8 space-y-4">
      <div className="h-5 w-48 animate-pulse rounded bg-white/5" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-72 animate-pulse rounded-2xl bg-white/5" />
        ))}
      </div>
    </div>
  );
}
