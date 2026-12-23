import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ApplyFlow } from "@/components/packages/apply-flow";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { getPackage, ownedSleds } from "@/lib/packages/queries";
import { isConfigured } from "@/lib/packages/settings";

export const metadata: Metadata = { title: "Apply package" };

const list = (v: string | string[] | undefined) => (typeof v === "string" && v ? v.split(",").filter(Boolean) : []);

export default function Page({ params, searchParams }: PageProps<"/garage/library/packages/[packageId]/apply">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ params, searchParams }: Pick<PageProps<"/garage/library/packages/[packageId]/apply">, "params" | "searchParams">) {
  const { packageId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/garage/library/packages/${packageId}/apply`);
  const [pkg, sleds] = await Promise.all([getPackage(user.id, packageId), ownedSleds(user.id)]);
  if (!pkg) notFound();
  const fromSled = list(query.sled).filter((id) => sleds.some((s) => s.id === id));
  const tasks = list(query.tasks).filter((id) => pkg.tasks.some((t) => t.id === id));
  // Task defaults (Migration 24): tasks with defaults start selected; Select
  // all adds the rest.
  const configured = pkg.isLibrary ? pkg.tasks.filter((t) => isConfigured(t.settings)).map((t) => t.id) : [];
  const initial = tasks.length ? tasks : configured.length && configured.length < pkg.tasks.length ? configured : null;
  const returnTo = fromSled.length === 1 && query.from === "board" ? `/garage/${fromSled[0]}` : `/garage/library/packages/${pkg.id}`;
  return (
    <>
      <BackLink href={returnTo}>{query.from === "board" ? "Maintenance board" : pkg.isLibrary ? "Task defaults" : pkg.name}</BackLink>
      <h1 className="mt-3 font-display text-3xl font-extrabold uppercase italic tracking-tight sm:text-4xl">{pkg.isLibrary ? "Add tasks to snowmobiles" : `Apply ${pkg.name}`}</h1>
      {pkg.tasks.length ? (
        <ApplyFlow pkg={pkg} sleds={sleds} initialSleds={fromSled} initialTasks={initial} returnTo={returnTo} />
      ) : (
        <p className="mt-4 text-muted">{pkg.isLibrary ? "Your library has no tasks yet." : "This package has no tasks yet."}</p>
      )}
    </>
  );
}
