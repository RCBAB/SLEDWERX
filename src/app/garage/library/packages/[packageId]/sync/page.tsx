import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SyncFlow } from "@/components/packages/sync-flow";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { getPackage, ownedSleds, packageUsage } from "@/lib/packages/queries";
import { sledIdSchema } from "@/lib/sleds/validation";

export const metadata: Metadata = { title: "Synchronize package" };

export default function Page({ params, searchParams }: PageProps<"/garage/library/packages/[packageId]/sync">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ params, searchParams }: Pick<PageProps<"/garage/library/packages/[packageId]/sync">, "params" | "searchParams">) {
  const { packageId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/garage/library/packages/${packageId}/sync`);
  const [pkg, sleds] = await Promise.all([getPackage(user.id, packageId), ownedSleds(user.id)]);
  if (!pkg) notFound();
  const usage = await packageUsage(pkg.id);
  const sled = typeof query.sled === "string" && sleds.some((s) => s.id === query.sled) ? query.sled : null;
  const plan = typeof query.plan === "string" && sledIdSchema.safeParse(query.plan).success ? query.plan : null;
  const returnTo = sled && query.from === "board" ? `/garage/${sled}` : `/garage/library/packages/${pkg.id}`;
  return (
    <>
      <BackLink href={returnTo}>{query.from === "board" ? "Maintenance board" : pkg.isLibrary ? "Task defaults" : pkg.name}</BackLink>
      <h1 className="mt-3 font-display text-3xl font-extrabold uppercase italic tracking-tight sm:text-4xl">{pkg.isLibrary ? "Synchronize task defaults" : `Synchronize ${pkg.name}`}</h1>
      <SyncFlow
        pkg={pkg}
        sleds={sleds}
        usedOn={usage.sleds}
        initialSleds={sled ? [sled] : []}
        onlyPlan={sled ? plan : null}
        returnTo={returnTo}
      />
    </>
  );
}
