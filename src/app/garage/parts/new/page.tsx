import type { Metadata } from "next";
import { Suspense } from "react";

import { PartForm } from "@/components/parts/part-form";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { listInventory, listLocationOptions, listOwnedSleds } from "@/lib/parts/queries";

export const metadata: Metadata = { title: "New part" };

export default function NewPartPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/garage/parts">Parts</BackLink>
      <h1 className="mt-3 font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">New part</h1>
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <NewPart />
      </Suspense>
    </div>
  );
}

async function NewPart() {
  const user = await requireUser("/garage/parts/new");
  const [parts, locations, sleds] = await Promise.all([listInventory(), listLocationOptions(), listOwnedSleds(user.id)]);
  const distinct = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
  return (
    <div className="mt-8 rounded-2xl border border-white/10 bg-surface/70 p-5 sm:p-8">
      <PartForm
        locations={locations}
        sleds={sleds}
        categories={distinct(parts.map((p) => p.category))}
        manufacturers={distinct(parts.map((p) => p.manufacturer))}
      />
    </div>
  );
}
