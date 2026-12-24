import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui/button";
import { BrandBadge, DomainMark } from "@/components/ui/logo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <main className="relative flex flex-1 flex-col overflow-hidden">
      {/* Background: carbon grid + accent glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:48px_48px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[780px] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]"
      />

      {/* Racing stripes */}
      <div aria-hidden className="absolute inset-x-0 top-0 flex h-1.5">
        <span className="flex-1 bg-accent" />
        <span className="w-24 bg-accent-hot" />
        <span className="w-12 bg-foreground" />
      </div>

      <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-24 sm:px-10">
        <p className="font-mono text-xs uppercase tracking-[0.35em] text-muted">
          <span className="mr-3 inline-block h-2 w-2 -skew-x-12 bg-accent align-middle" />
          Garage &amp; Maintenance
        </p>

        {/* The official badge already carries the name, racing stripes and slogan. */}
        <h1 className="mt-6 w-full max-w-md sm:max-w-xl">
          <BrandBadge />
        </h1>

        <p className="mt-8 font-display text-2xl font-semibold uppercase tracking-[0.2em] text-foreground/80 sm:text-3xl">
          Your Snowmobile Garage.
        </p>

        <p className="mt-6 max-w-xl text-base text-muted sm:text-lg">
          Keep every sled&apos;s maintenance, mileage, parts and costs in one logbook.
        </p>

        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/signup" size="lg">
            Get started
          </ButtonLink>
          <ButtonLink href="/login" size="lg" variant="secondary">
            Sign in
          </ButtonLink>
        </div>
      </section>

      <footer className="relative border-t border-white/5 py-6">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-6 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-muted">Personal snowmobile maintenance logbook</p>
          <DomainMark className="w-56 sm:w-64" />
        </div>
      </footer>
    </main>
  );
}
