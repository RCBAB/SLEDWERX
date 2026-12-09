import type { Metadata } from "next";
import { Suspense } from "react";

import { ImportView } from "@/components/parts/import-view";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { listInventory, listLocationOptions } from "@/lib/parts/queries";

export const metadata: Metadata = { title: "Import parts" };

export default function ImportPartsPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <BackLink href="/garage/parts">Parts</BackLink>
      <h1 className="mt-3 font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Import parts</h1>
      <p className="mt-2 text-muted">Add many parts at once from a CSV file. You&rsquo;ll see a preview first; nothing is saved until you import.</p>
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Import />
      </Suspense>
    </div>
  );
}

async function Import() {
  await requireUser("/garage/parts/import");
  const [groups, locations] = await Promise.all([listInventory(), listLocationOptions()]);
  return (
    <div className="mt-8">
      <ImportView groups={groups} locations={locations.map((l) => l.name)} />
    </div>
  );
}
