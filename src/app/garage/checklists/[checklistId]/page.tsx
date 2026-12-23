import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ChecklistScreen } from "@/components/checklists/checklist-screen";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { getChecklist } from "@/lib/checklists/queries";

export const metadata: Metadata = { title: "Trip Checklist" };

export default function ChecklistPage({ params }: PageProps<"/garage/checklists/[checklistId]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl"><FormSkeleton /></div>}>
      <Checklist params={params} />
    </Suspense>
  );
}

async function Checklist({ params }: { params: PageProps<"/garage/checklists/[checklistId]">["params"] }) {
  const { checklistId } = await params;
  await requireUser(`/garage/checklists/${checklistId}`);
  const detail = await getChecklist(checklistId);
  if (!detail) notFound();
  return <ChecklistScreen key={detail.id} detail={detail} />;
}
