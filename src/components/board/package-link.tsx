import { Package, RefreshCw } from "lucide-react";
import Link from "next/link";

import type { PackageLink } from "@/lib/packages/queries";
import { formatDate } from "@/lib/sleds/format";

/**
 * A board item's package source and sync state (task details, Migration 19):
 * "From package: Preseason · synchronized Dec 5, 2026" and one status. Owners
 * get "Synchronize from package". Others only see that it came from a package.
 */
export function packageStatusText(link: PackageLink): { text: string; tone: "ok" | "warn" | "muted" } {
  if (link.status === "package_removed") return { text: "Package removed", tone: "muted" };
  if (link.status === "not_in_package") return { text: link.isLibrary ? "No longer in your library" : "No longer in the package", tone: "muted" };
  if (link.outOfDate) {
    return { text: link.isLibrary ? "Defaults updated since: review in Synchronize" : "Package updated since: review in Synchronize", tone: "warn" };
  }
  if (link.customized) return { text: "Changed on this snowmobile", tone: "warn" };
  return { text: "Up to date", tone: "ok" };
}

export function PackageLinkPanel({
  sledId,
  planId,
  link,
  onNavigate,
}: {
  sledId: string;
  planId: string;
  link: PackageLink;
  /** Close the sheet first: a modal left open would block the next page. */
  onNavigate?: () => void;
}) {
  if (link.status == null) {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-xl bg-black/20 p-3 text-sm text-muted" data-testid="package-link">
        <Package aria-hidden className="size-4 shrink-0" />
        Set up from a package
      </p>
    );
  }
  const status = packageStatusText(link);
  const canSync = link.status === "in_package" && link.packageId;
  return (
    <div className="mb-4 space-y-2 rounded-xl border border-white/10 bg-black/20 p-3 text-sm" data-testid="package-link">
      <p className="flex flex-wrap items-center gap-x-2">
        <Package aria-hidden className="size-4 shrink-0 text-muted" />
        <span>
          {link.isLibrary ? (
            <span className="font-semibold">From your task defaults</span>
          ) : (
            <>
              From package: <span className="font-semibold">{link.packageName ?? "Removed package"}</span>
            </>
          )}
          {link.syncedAt ? <span className="text-muted"> · synchronized {formatDate(link.syncedAt.slice(0, 10))}</span> : null}
        </span>
      </p>
      <p
        className={status.tone === "warn" ? "font-semibold text-amber-300" : status.tone === "ok" ? "font-semibold text-emerald-300" : "text-muted"}
        data-testid="package-link-status"
      >
        {status.text}
        {status.tone === "warn" && link.customized && link.outOfDate ? " · also changed on this snowmobile" : ""}
      </p>
      {canSync ? (
        <Link
          href={`/garage/library/packages/${link.packageId}/sync?sled=${sledId}&plan=${planId}&from=board`}
          onClick={onNavigate}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 font-semibold hover:bg-white/10"
        >
          <RefreshCw aria-hidden className="size-4" />
          {link.isLibrary ? "Synchronize from defaults" : "Synchronize from package"}
        </Link>
      ) : null}
    </div>
  );
}
