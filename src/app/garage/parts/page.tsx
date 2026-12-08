import { ClipboardList, FileUp } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { InventoryView } from "@/components/parts/inventory-view";
import { QuickAddButton } from "@/components/parts/part-form";
import { PartsTabs } from "@/components/parts/parts-tabs";
import { RecentlyDeletedInventory } from "@/components/parts/recently-deleted";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { inventoryView, listDeletedInventory, listInventory, listLocationOptions, listOwnedSleds } from "@/lib/parts/queries";

export const metadata: Metadata = { title: "Parts" };

export default function PartsPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Parts</h1>
      <p className="mt-2 text-muted">Your garage’s parts, where they are, and what to order.</p>
      <PartsTabs current="/garage/parts" />
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Inventory />
      </Suspense>
    </div>
  );
}

async function Inventory() {
  const user = await requireUser("/garage/parts");
  const [parts, locations, sleds, view, deleted] = await Promise.all([
    listInventory(),
    listLocationOptions(),
    listOwnedSleds(user.id),
    inventoryView(user.id),
    listDeletedInventory(),
  ]);
  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap gap-3">
        <QuickAddButton locations={locations} />
        <ButtonLink href="/garage/parts/new" variant="secondary" size="lg">
          <ClipboardList aria-hidden className="size-4" />
          Detailed Entry
        </ButtonLink>
        <ButtonLink href="/garage/parts/import" variant="secondary" size="lg">
          <FileUp aria-hidden className="size-4" />
          Import CSV
        </ButtonLink>
      </div>
      <InventoryView parts={parts} locations={locations} sleds={sleds} initialView={view} />
      <RecentlyDeletedInventory parts={deleted.parts} locations={deleted.locations} />
    </div>
  );
}
