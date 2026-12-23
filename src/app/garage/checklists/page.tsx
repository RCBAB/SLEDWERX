import type { Metadata } from "next";
import { Suspense } from "react";

import { ChecklistHome } from "@/components/checklists/checklist-home";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { listChecklists } from "@/lib/checklists/queries";

export const metadata: Metadata = { title: "Trip Checklist" };

export default function TripChecklistPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Trip Checklist</h1>
      <p className="mt-2 text-muted">Pack and prepare for every trip. Changes save as you go, on every device.</p>
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Checklists />
      </Suspense>
    </div>
  );
}

async function Checklists() {
  await requireUser("/garage/checklists");
  return <ChecklistHome checklists={await listChecklists()} />;
}
