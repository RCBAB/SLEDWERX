import type { Metadata } from "next";
import { Suspense } from "react";

import { FreeDraw } from "@/components/draw/free-draw";
import { requireUser } from "@/lib/auth/session";
import { safeReturnTo } from "@/lib/draw/return-to";

export const metadata: Metadata = { title: "Free Draw" };

/**
 * Free Draw (Garage Mode). Signing in is required as for every garage page;
 * drawings stay on this device and never touch snowmobile, maintenance or
 * inventory data.
 */
export default function FreeDrawPage({ searchParams }: PageProps<"/garage/draw">) {
  return (
    <Suspense fallback={<div className="fixed inset-0 z-50 bg-background" aria-hidden />}>
      <Draw searchParams={searchParams} />
    </Suspense>
  );
}

async function Draw({ searchParams }: Pick<PageProps<"/garage/draw">, "searchParams">) {
  const query = await searchParams;
  const returnTo = safeReturnTo(query.from);
  await requireUser(`/garage/draw?from=${encodeURIComponent(returnTo)}`);
  return <FreeDraw returnTo={returnTo} />;
}
