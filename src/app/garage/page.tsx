import { Bike, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { RestoreSled } from "@/components/sleds/delete-sled";
import { SledCard } from "@/components/sleds/sled-card";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { sledsWithCriticalIssues } from "@/lib/issues/queries";
import { sledName } from "@/lib/sleds/format";
import { listDeletedSleds, listSleds, type DeletedSled, type SledListItem } from "@/lib/sleds/queries";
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
  const critical = await sledsWithCriticalIssues(sleds.map((sled) => sled.id));
  const greeting = profile?.display_name ? `Welcome, ${profile.display_name}.` : "Welcome to your garage.";
  const owned = sleds.filter((sled) => sled.ownerId === user.id);
  const shared = sleds.filter((sled) => sled.ownerId !== user.id);

  return (
    <>
      <p className="mt-2 text-muted">{greeting}</p>
      {justDeleted ? (
        <div className="mt-4">
          <Alert tone="success">
            {justDeleted.name} moved to Recently Deleted, with all its history. You can restore it below for 30 days.
          </Alert>
        </div>
      ) : null}
      {justRestored ? (
        <div className="mt-4">
          <Alert tone="success">{sledName(justRestored)} is back, with all its history.</Alert>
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
          <SledGrid title="Your snowmobiles" sleds={owned} critical={critical} />
          <ButtonLink href="/garage/new" size="lg" className="mt-6 w-full sm:hidden">
            <Plus aria-hidden className="size-4" />
            Add snowmobile
          </ButtonLink>
        </>
      )}

      {shared.length > 0 ? <SledGrid title="Shared with you" sleds={shared} critical={critical} /> : null}
      {deleted.length > 0 ? <DeletedSleds sleds={deleted} /> : null}
    </>
  );
}

function SledGrid({ title, sleds, critical }: { title: string; sleds: SledListItem[]; critical: Set<string> }) {
  const id = `grid-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <section className="mt-8" aria-labelledby={id}>
      <h2 id={id} className="text-sm font-semibold uppercase tracking-[0.2em] text-muted">
        {title}
      </h2>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sleds.map((sled) => (
          <li key={sled.id}>
            <SledCard sled={sled} criticalIssue={critical.has(sled.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The owner's snowmobiles in Recently Deleted, with Restore while the 30-day recovery period lasts. */
function DeletedSleds({ sleds }: { sleds: DeletedSled[] }) {
  return (
    <section className="mt-10" aria-labelledby="recently-deleted" data-testid="recently-deleted">
      <h2 id="recently-deleted" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.2em] text-muted">
        <Trash2 aria-hidden className="size-4" />
        Recently deleted
      </h2>
      <p className="mt-1 text-sm text-muted">Only you can see these. Restoring brings back everything they had.</p>
      <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10 bg-surface/60">
        {sleds.map((sled) => (
          <li key={sled.id} className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid="deleted-sled">
            <div className="min-w-0">
              <p className="text-lg font-semibold">{sled.name}</p>
              <p className="text-sm text-muted">
                {sled.description} ·{" "}
                {sled.daysLeft > 0
                  ? `${sled.daysLeft} ${sled.daysLeft === 1 ? "day" : "days"} left to restore`
                  : "The 30-day recovery period has ended."}
              </p>
            </div>
            {sled.daysLeft > 0 ? <RestoreSled sledId={sled.id} version={sled.version} name={sled.name} /> : null}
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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-72 animate-pulse rounded-2xl bg-white/5" />
        ))}
      </div>
    </div>
  );
}
