import type { Metadata } from "next";
import { Suspense } from "react";

import { PartsTabs } from "@/components/parts/parts-tabs";
import { ShoppingView } from "@/components/parts/shopping-view";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { listInventory, listLocationOptions, listShoppingItems } from "@/lib/parts/queries";

export const metadata: Metadata = { title: "Shopping list" };

export default function ShoppingPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Parts</h1>
      <PartsTabs current="/garage/parts/shopping" />
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Shopping />
      </Suspense>
    </div>
  );
}

async function Shopping() {
  await requireUser("/garage/parts/shopping");
  const [items, parts, locations] = await Promise.all([listShoppingItems(), listInventory(), listLocationOptions()]);
  return (
    <div className="mt-6">
      <ShoppingView
        items={items}
        parts={parts.map((p) => ({ id: p.id, name: p.name, primaryNumber: p.primaryNumber }))}
        locations={locations}
      />
    </div>
  );
}
