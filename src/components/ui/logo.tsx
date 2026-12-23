import Image from "next/image";
import Link from "next/link";

import { cn } from "./cn";

// Official SledWerx artwork, extracted unchanged from the vector master
// (Sledwerx 2026 NEW.pdf) into public/brand. Sizes are each file's viewBox,
// so the proportions are always the original ones.
const LOGO = { src: "/brand/sledwerx-logo.svg", width: 1102, height: 242 };
const BADGE = { src: "/brand/sledwerx-badge.svg", width: 1257, height: 342 };
const DOMAIN = { src: "/brand/mysledwerx-com.svg", width: 2514, height: 403 };

/**
 * The primary SledWerx logo (no border): sidebar, header, Garage Mode and
 * the Wall Display. Set its height with className (e.g. h-8); the width follows.
 */
export function Logo({ href = "/", className, priority = true }: { href?: string | null; className?: string; priority?: boolean }) {
  const image = <Image {...LOGO} alt="SledWerx: Wrench smarter, ride longer" priority={priority} className="h-full w-auto max-w-full object-contain object-left" />;
  // min-w-0 + object-contain: in a crowded header (a narrow phone with Garage Mode's
  // extra buttons) the logo scales down in proportion instead of pushing the page sideways.
  const classes = cn("inline-flex min-w-0 items-center", className);
  // href null: the logo alone (the Wall Display, where a stray tap shouldn't leave the board).
  if (href === null) {
    return (
      <span className={classes} data-testid="brand-logo">
        {image}
      </span>
    );
  }
  return (
    <Link href={href} aria-label="SledWerx home" className={classes} data-testid="brand-logo">
      {image}
    </Link>
  );
}

/** The outlined SledWerx badge: sign-in, account pages and the public landing page. */
export function BrandBadge({ className, priority = true }: { className?: string; priority?: boolean }) {
  return <Image {...BADGE} alt="SledWerx: Wrench smarter, ride longer" priority={priority} className={cn("h-auto w-full", className)} data-testid="brand-badge" />;
}

/** The mysledwerx.com artwork with the snowmobile: the public footer. */
export function DomainMark({ className }: { className?: string }) {
  return <Image {...DOMAIN} alt="mysledwerx.com" className={cn("h-auto w-full", className)} data-testid="brand-domain" />;
}
