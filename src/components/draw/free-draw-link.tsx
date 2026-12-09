"use client";

import { Palette } from "lucide-react";
import { useRouter } from "next/navigation";

import { useGarageMode } from "@/components/keyboard/garage-mode";
import { cn } from "@/components/ui/cn";
import { freeDrawHref } from "@/lib/draw/return-to";

/**
 * "Free Draw" in the app header, shown only while Garage Mode is on for this
 * device. Return to Garage comes back to the page it was opened from.
 */
export function FreeDrawLink({ className }: { className?: string }) {
  const { on } = useGarageMode();
  const router = useRouter();
  if (!on) return null;
  return (
    <button
      type="button"
      onClick={() => router.push(freeDrawHref(window.location.pathname + window.location.search))}
      className={cn(
        // Hidden on the narrowest phones (under 360px), where the header has no room;
        // the wall display's Free Draw tab is still there.
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-3 text-sm max-[359px]:hidden font-semibold text-muted transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className,
      )}
      data-testid="free-draw-link"
    >
      <Palette aria-hidden className="size-4" />
      <span className="sr-only md:not-sr-only">Free Draw</span>
    </button>
  );
}
