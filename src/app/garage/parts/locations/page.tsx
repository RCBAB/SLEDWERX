import type { Metadata } from "next";
import { Suspense } from "react";

import { LocationsView } from "@/components/parts/locations-view";
import { PartsTabs } from "@/components/parts/parts-tabs";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { listLocations } from "@/lib/parts/queries";

export const metadata: Metadata = { title: "Storage locations" };

export default function LocationsPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Parts</h1>
      <PartsTabs current="/garage/parts/locations" />
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Locations />
      </Suspense>
    </div>
  );
}

async function Locations() {
  await requireUser("/garage/parts/locations");
  const { locations, unassigned } = await listLocations();
  return (
    <div className="mt-6">
      <LocationsView locations={locations} unassigned={unassigned} />
    </div>
  );
}
