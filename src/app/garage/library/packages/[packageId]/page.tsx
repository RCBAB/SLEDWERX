import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PackagePage } from "@/components/packages/package-page";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { getPackage, libraryDefaults, ownedSleds, packagesWithSettings, packageUsage } from "@/lib/packages/queries";
import { listLibraryTasks } from "@/lib/service/queries";

export const metadata: Metadata = { title: "Package" };


export default function Page({ params, searchParams }: PageProps<"/garage/library/packages/[packageId]">) {
  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/garage/library">Tasks &amp; packages</BackLink>
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ params, searchParams }: Pick<PageProps<"/garage/library/packages/[packageId]">, "params" | "searchParams">) {
  const { packageId } = await params;
  const query = await searchParams;
  const user = await requireUser(`/garage/library/packages/${packageId}`);
  const pkg = await getPackage(user.id, packageId);
  if (!pkg) notFound();
  const [libraryTasks, sleds, usage, defaults, packages] = await Promise.all([
    listLibraryTasks(user.id),
    ownedSleds(user.id),
    packageUsage(pkg.id),
    pkg.isLibrary ? Promise.resolve(null) : libraryDefaults(user.id),
    pkg.isLibrary ? packagesWithSettings(user.id) : Promise.resolve([]),
  ]);
  return (
    <PackagePage
      pkg={pkg}
      libraryTasks={libraryTasks}
      sleds={sleds}
      usage={usage}
      notice={query.duplicated === "1" ? "Package duplicated with all its tasks and settings." : null}
      defaults={defaults ? Object.fromEntries([...defaults].map(([taskId, d]) => [taskId, d.settings])) : {}}
      packages={packages}
      editTaskId={typeof query.edit === "string" ? query.edit : null}
    />
  );
}
