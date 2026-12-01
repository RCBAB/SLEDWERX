import { ChevronDown, Trash2 } from "lucide-react";

import { sledIdentity } from "@/lib/sleds/format";
import type { DeletedSled } from "@/lib/sleds/queries";

import { LocalDate, RestoreSled } from "./delete-sled";
import { SledPhoto } from "./sled-photo";

/**
 * The owner's snowmobiles in Recently Deleted (only shown when there are any),
 * collapsed unless one was just deleted. Each can be restored, with everything
 * it had, until its 30-day recovery period ends; after that the database
 * refuses, so the row says so instead of offering Restore.
 */
export function DeletedSleds({ sleds, open }: { sleds: DeletedSled[]; open: boolean }) {
  return (
    <details open={open} className="group mt-10 rounded-2xl border border-white/10 bg-surface/60" data-testid="recently-deleted">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <Trash2 aria-hidden className="size-5 text-muted" />
        <span className="text-base font-semibold">Recently Deleted ({sleds.length})</span>
        <span className="ml-auto hidden text-sm text-muted sm:inline">Only you can see these</span>
        <ChevronDown aria-hidden className="ml-auto size-5 text-muted transition-transform group-open:rotate-180 sm:ml-0" />
      </summary>
      <p className="border-t border-white/10 px-4 pt-3 text-sm text-muted">
        Only you can see these. Restoring brings a snowmobile back with all its history. Each can be restored for 30 days after it was
        deleted, and not after that.
      </p>
      <ul className="divide-y divide-white/10">
        {sleds.map((sled) => (
          <li
            key={sled.id}
            className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 p-4 sm:grid-cols-[7rem_minmax(0,1fr)_auto]"
            data-testid="deleted-sled"
          >
            <SledPhoto url={sled.photoUrl} alt={sled.name} framing={sled.photoFraming} className="aspect-[16/10] w-full rounded-lg" />
            <div className="min-w-0">
              <p className="text-lg font-semibold">{sledIdentity(sled.description, sled.nickname)}</p>
              <p className="text-sm text-muted">
                Deleted <LocalDate iso={sled.deletedAt} />
              </p>
              {sled.daysLeft > 0 ? (
                <p className="text-sm text-muted">
                  {sled.daysLeft} {sled.daysLeft === 1 ? "day" : "days"} left to restore (until <LocalDate iso={sled.restoreUntil} />)
                </p>
              ) : (
                <p className="text-sm font-semibold text-accent-hot">
                  Can no longer be restored: the 30-day recovery period ended <LocalDate iso={sled.restoreUntil} />.
                </p>
              )}
            </div>
            {sled.daysLeft > 0 ? (
              <div className="col-span-2 sm:col-span-1">
                <RestoreSled sledId={sled.id} version={sled.version} name={sled.name} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
