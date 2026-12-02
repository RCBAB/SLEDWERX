import Link from "next/link";
import type { ComponentProps } from "react";

import { cn } from "./cn";

type Variant = "primary" | "secondary" | "ghost";
type Size = "md" | "lg";

const base =
  "inline-flex max-w-full items-center justify-center gap-2 rounded-lg text-center font-semibold transition-colors [&>svg]:shrink-0 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover active:bg-primary-hover",
  secondary: "border border-white/15 bg-white/5 text-foreground hover:bg-white/10",
  ghost: "text-muted hover:bg-white/5 hover:text-foreground",
};

const sizes: Record<Size, string> = {
  md: "min-h-11 px-4 py-2 text-sm/5",
  lg: "min-h-12 px-6 py-2 text-base/6",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClasses(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant,
  size,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}
