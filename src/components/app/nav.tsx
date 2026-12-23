"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useLayoutEffect, useState } from "react";

import { Sheet } from "@/components/board/sheet";
import { cn } from "@/components/ui/cn";

import { NAV_ITEMS } from "./nav-items";

function matches(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Only the most specific matching item is active ("/garage/library" over "/garage"). */
function isActive(pathname: string | null, href: string) {
  if (pathname == null || !matches(pathname, href)) return false;
  return !NAV_ITEMS.some((item) => item.href.length > href.length && matches(pathname, item.href));
}

// The current path is request data on dynamic routes (e.g. /garage/[sledId]),
// so the active state streams in behind Suspense. The fallback is the same
// navigation without highlighting, so nothing moves.

/** Desktop sidebar navigation. */
export function SideNav() {
  return (
    <Suspense fallback={<SideNavView pathname={null} />}>
      <SideNavLive />
    </Suspense>
  );
}

function SideNavLive() {
  return <SideNavView pathname={usePathname()} />;
}

function SideNavView({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Main" className="space-y-1">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-base/5 font-semibold transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
              active ? "bg-accent/15 text-foreground" : "text-muted hover:bg-white/5 hover:text-foreground",
            )}
          >
            <Icon aria-hidden className={cn("size-5 shrink-0", active && "text-accent")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Mobile bottom navigation, sized for gloved thumbs. */
export function BottomNav() {
  return (
    <Suspense fallback={<BottomNavView pathname={null} />}>
      <BottomNavLive />
    </Suspense>
  );
}

function BottomNavLive() {
  return <BottomNavView pathname={usePathname()} />;
}

const barLink =
  "flex min-h-16 w-full flex-col items-center justify-center gap-1 px-0.5 py-2 text-center text-xs/4 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

function BottomNavView({ pathname }: { pathname: string | null }) {
  const [moreOpen, setMoreOpen] = useState(false);
  // Close More before leaving: hidden pages stay mounted, so an open dialog
  // would otherwise reappear over the next page.
  useLayoutEffect(() => () => setMoreOpen(false), []);
  const more = NAV_ITEMS.filter((item) => item.inMore);
  const moreActive = more.some(({ href }) => isActive(pathname, href));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto flex max-w-md">
        {NAV_ITEMS.filter((item) => !item.inMore).map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="min-w-0 flex-1">
              <Link href={href} aria-current={active ? "page" : undefined} className={cn(barLink, active ? "text-foreground" : "text-muted")}>
                <Icon aria-hidden className={cn("size-6 shrink-0", active && "text-accent")} />
                {label}
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-current={moreActive ? "page" : undefined}
            className={cn(barLink, moreActive ? "text-foreground" : "text-muted")}
          >
            <Ellipsis aria-hidden className={cn("size-6 shrink-0", moreActive && "text-accent")} />
            More
          </button>
        </li>
      </ul>
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <ul className="grid gap-2">
          {more.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onNavigate={() => setMoreOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 items-center gap-3 rounded-xl border px-4 text-lg font-semibold",
                    active ? "border-accent/60 bg-accent/15" : "border-white/10 bg-white/5 hover:bg-white/10",
                  )}
                >
                  <Icon aria-hidden className={cn("size-6 shrink-0", active && "text-accent")} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </nav>
  );
}
