import type { ReactNode } from "react";

import Link from "next/link";

import { GarageModeToggle } from "@/components/keyboard/garage-mode";
import { BrandBadge } from "@/components/ui/logo";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex flex-1 flex-col items-center overflow-hidden px-4 pb-10 pt-18 sm:justify-center sm:py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:48px_48px]"
      />
      <div aria-hidden className="absolute inset-x-0 top-0 flex h-1.5">
        <span className="flex-1 bg-accent" />
        <span className="w-24 bg-accent-hot" />
        <span className="w-12 bg-foreground" />
      </div>

      {/* Garage Mode can be switched on before signing in, so the wall screen can sign in by touch. */}
      <GarageModeToggle className="absolute right-3 top-4 z-10" />

      <div className="relative w-full max-w-md">
        <Link href="/" aria-label="SledWerx home" className="mx-auto mb-8 block w-64 sm:w-80">
          <BrandBadge />
        </Link>
        <div className="rounded-2xl border border-white/10 bg-surface/90 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
          {children}
        </div>
      </div>
    </main>
  );
}
