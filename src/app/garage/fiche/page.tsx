import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CatalogLink, CatalogNote } from "@/components/fiche/fiche";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { FICHE_CATALOGS } from "@/lib/fiche/catalogs";

export const metadata: Metadata = { title: "Parts Fiche" };

export default function PartsFichePage() {
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Parts Fiche</h1>
      <p className="mt-2 text-muted">
        Find parts diagrams and part numbers in the manufacturer’s parts catalog. Choose a manufacturer to open its
        catalog in a new tab.
      </p>

      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Catalogs />
      </Suspense>
    </div>
  );
}

/** Static content, shown once the session is verified (the proxy also guards /garage). */
async function Catalogs() {
  await requireUser("/garage/fiche");
  return (
    <>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Parts catalogs">
        {FICHE_CATALOGS.map((catalog) => (
          <li
            key={catalog.id}
            className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-surface/70 p-5"
            data-testid={`fiche-catalog-${catalog.id}`}
          >
            <div>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{catalog.make}</h2>
              <p className="text-sm text-muted">Parts catalog on {catalog.site}</p>
            </div>
            <CatalogLink catalog={catalog} className="mt-auto w-full" />
            <CatalogNote catalog={catalog} />
          </li>
        ))}
      </ul>

      <p className="mt-6 rounded-2xl border border-white/10 bg-surface/40 px-5 py-4 text-sm text-muted">
        Working on one of your snowmobiles? Open it from{" "}
        <Link href="/garage" className="font-semibold text-foreground underline underline-offset-4">
          My Snowmobiles
        </Link>{" "}
        and choose <strong className="text-foreground">Parts Fiche</strong> to copy its year, model and VIN.
      </p>
    </>
  );
}
