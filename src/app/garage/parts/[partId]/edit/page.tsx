import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { PartForm } from "@/components/parts/part-form";
import { BackLink } from "@/components/sleds/back-link";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { getPart, groupRootOf, listInventory, listLocationOptions, listOwnedSleds } from "@/lib/parts/queries";
import { sledIdSchema } from "@/lib/sleds/validation";

export const metadata: Metadata = { title: "Edit part" };

export default function EditPartPage({ params }: PageProps<"/garage/parts/[partId]/edit">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<FormSkeleton />}>
        <EditPart params={params} />
      </Suspense>
    </div>
  );
}

async function EditPart({ params }: Pick<PageProps<"/garage/parts/[partId]/edit">, "params">) {
  const { partId } = await params;
  const user = await requireUser(`/garage/parts/${partId}/edit`);
  if (!sledIdSchema.safeParse(partId).success) notFound();
  const rootId = await groupRootOf(partId);
  if (rootId && rootId !== partId) redirect(`/garage/parts/${rootId}/edit`);
  const part = await getPart(partId);
  if (!part || part.deletedAt) notFound();
  const [parts, locations, sleds] = await Promise.all([listInventory(), listLocationOptions(), listOwnedSleds(user.id)]);
  const distinct = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
  return (
    <>
      <BackLink href={`/garage/parts/${part.id}`}>{part.name}</BackLink>
      <h1 className="mt-3 font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Edit part</h1>
      <div className="mt-8 rounded-2xl border border-white/10 bg-surface/70 p-5 sm:p-8">
        <PartForm
          part={part}
          locations={locations}
          sleds={sleds}
          categories={distinct(parts.map((p) => p.category))}
          manufacturers={distinct(parts.map((p) => p.manufacturer))}
        />
      </div>
    </>
  );
}
