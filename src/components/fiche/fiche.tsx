"use client";

import { BookOpen, Check, Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Sheet } from "@/components/board/sheet";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { type FicheCatalog, catalogForMake } from "@/lib/fiche/catalogs";

/** Opens an external catalog in a new tab, so SledWerx stays open. */
export function CatalogLink({ catalog, className }: { catalog: FicheCatalog; className?: string }) {
  return (
    <a
      href={catalog.url}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonClasses("primary", "lg", className)}
      data-testid={`fiche-open-${catalog.id}`}
    >
      Open {catalog.make} parts catalog
      <ExternalLink aria-hidden className="size-4" />
      <span className="sr-only">(opens {catalog.site} in a new tab)</span>
    </a>
  );
}

export function CatalogNote({ catalog }: { catalog: FicheCatalog }) {
  return (
    <p className="text-sm text-muted">
      Opens {catalog.site} in a new tab. SledWerx isn’t affiliated with {catalog.make} or {catalog.site}, and doesn’t
      send it any of your details.
    </p>
  );
}

type CopyState = "idle" | "copied" | "failed";

/** One detail with a Copy button; the text stays selectable if copying isn't available. */
function CopyRow({ label, value, testId }: { label: string; value: string | null; testId: string }) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">{label}</dt>
        <dd className={cn("mt-0.5 select-all break-all text-lg font-semibold", !value && "text-muted")} data-testid={testId}>
          {value ?? "Not recorded"}
        </dd>
      </div>
      {value ? (
        <Button type="button" variant="secondary" onClick={copy} aria-label={`Copy ${label}`} className="shrink-0">
          {state === "copied" ? <Check aria-hidden className="size-4 text-accent" /> : <Copy aria-hidden className="size-4" />}
          <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select to copy" : "Copy"}</span>
        </Button>
      ) : null}
    </div>
  );
}

export type FicheSled = { make: string; model: string; modelYear: number; vin: string | null };

/**
 * The sled's year, model and VIN to copy, and the catalog for its make. The
 * VIN comes from the sled page, which only people with access to the sled
 * can open; it is shown here and never added to a link.
 */
export function SledFiche({ sled, onNavigate }: { sled: FicheSled; onNavigate?: () => void }) {
  const catalog = catalogForMake(sled.make);
  return (
    <div className="space-y-5" data-testid="sled-fiche">
      <dl className="space-y-3">
        <CopyRow label="Year" value={String(sled.modelYear)} testId="fiche-year" />
        <CopyRow label="Model" value={sled.model} testId="fiche-model" />
        <CopyRow label="VIN / serial" value={sled.vin} testId="fiche-vin" />
      </dl>
      {catalog ? (
        <div className="space-y-3">
          <p className="text-sm">
            In the catalog, choose <strong>{sled.modelYear}</strong> and <strong>{sled.model}</strong> to find your
            diagrams.
          </p>
          <CatalogLink catalog={catalog} className="w-full" />
          <CatalogNote catalog={catalog} />
        </div>
      ) : (
        <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-4 text-sm" data-testid="fiche-no-catalog">
          <p>No parts catalog is set up for {sled.make} yet.</p>
          <p className="text-muted">
            <Link href="/garage/fiche" onClick={onNavigate} className="font-semibold text-foreground underline underline-offset-4">
              Parts Fiche
            </Link>{" "}
            lists the catalogs available.
          </p>
        </div>
      )}
    </div>
  );
}

/** "Parts Fiche" on the sled page: a button and a sheet with SledFiche. */
export function PartsFicheButton({ sled, sledName }: { sled: FicheSled; sledName: string }) {
  const [open, setOpen] = useState(false);
  // Close when the page is hidden (Next.js keeps it mounted), so it isn't open on return.
  useLayoutEffect(() => () => setOpen(false), []);
  return (
    <>
      <Button type="button" variant="secondary" size="lg" onClick={() => setOpen(true)} aria-label={`Parts Fiche for ${sledName}`}>
        <BookOpen aria-hidden className="size-4" />
        Parts Fiche
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Parts Fiche" description={sledName}>
        {/* Close before leaving, so the dialog isn't left open over the next page. */}
        <SledFiche sled={sled} onNavigate={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
