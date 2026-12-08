import Link from "next/link";

import { cn } from "@/components/ui/cn";

const TABS = [
  { href: "/garage/parts", label: "Inventory" },
  { href: "/garage/parts/locations", label: "Locations" },
  { href: "/garage/parts/shopping", label: "Shopping list" },
] as const;

/** Inventory / Locations / Shopping list. */
export function PartsTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Parts" className="mt-4 flex gap-1 overflow-x-auto rounded-xl bg-white/5 p-1">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === current ? "page" : undefined}
          className={cn(
            "flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-semibold",
            tab.href === current ? "bg-primary text-white" : "text-muted hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
