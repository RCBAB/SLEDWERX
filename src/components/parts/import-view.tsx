"use client";

import { Download, FileUp, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { importParts } from "@/app/garage/parts/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { TextareaField } from "@/components/ui/field";
import { IMPORT_TEMPLATE, importPayload, planImport, readImport, type ImportChoice, type ReadImport } from "@/lib/parts/csv";
import { conditionLabel, formatQuantity, type PartGroup } from "@/lib/parts/types";
import { formatUsd } from "@/lib/service/costs";
import { randomUuid } from "@/lib/uuid";

/**
 * CSV bulk import: choose or paste a file, check the preview (errors, likely
 * duplicates, stock added to existing parts, new locations), then import. Nothing
 * is saved until "Import"; the import is all or nothing.
 */
export function ImportView({ groups, locations }: { groups: PartGroup[]; locations: string[] }) {
  const [text, setText] = useState("");
  const [read, setRead] = useState<ReadImport | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<number, ImportChoice>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const plan = read && !read.error ? planImport(read.rows, groups, locations, choices) : null;
  const errorRows = plan?.rows.filter((r) => r.errors.length).length ?? 0;
  const adds = plan?.rows.filter((r) => r.action.kind === "add" || r.action.kind === "group").length ?? 0;
  const creates = plan?.rows.filter((r) => r.action.kind === "new").length ?? 0;
  const undecided = plan?.rows.filter((r) => r.action.kind === "choose").length ?? 0;

  function check(content: string) {
    setText(content);
    setRead(readImport(content));
    setChoices({});
    setError(null);
    setDone(null);
    key.current = null;
  }

  async function save() {
    if (!plan?.valid) return;
    setSaving(true);
    setError(null);
    key.current ??= randomUuid();
    const result = await importParts(JSON.stringify(importPayload(plan)), key.current).catch(() => ({ error: "The import didn't reach the server. Try again." }) as const);
    setSaving(false);
    if ("error" in result && result.error) {
      // The server undid this attempt: the next one is a new import.
      key.current = null;
      return setError(result.error);
    }
    const r = result as { created?: number; stocked?: number; locationsCreated?: number; grouped?: number };
    setDone(
      r.created === undefined
        ? "This file was already imported."
        : `Imported: ${r.created} new part${r.created === 1 ? "" : "s"}${r.grouped ? `, ${r.grouped} condition${r.grouped === 1 ? "" : "s"} grouped under existing parts` : ""}, stock added on ${r.stocked} row${r.stocked === 1 ? "" : "s"}${r.locationsCreated ? `, ${r.locationsCreated} new location${r.locationsCreated === 1 ? "" : "s"}` : ""}.`,
    );
    setRead(null);
    setText("");
    setFileName(null);
    if (file.current) file.current.value = "";
  }

  return (
    <div className="space-y-6">
      {done ? (
        <div className="space-y-3" data-testid="import-done">
          <Alert tone="success">{done}</Alert>
          <Link href="/garage/parts" className="font-semibold underline underline-offset-4">
            Open the inventory
          </Link>
        </div>
      ) : null}

      <section className="space-y-4 rounded-2xl border border-white/10 bg-surface/70 p-5 sm:p-6">
        <p className="text-sm text-muted">
          One part per line, with a header line. Columns: <strong>name</strong> (required), part_number, manufacturer, category, condition (new, used or
          rebuilt), unit_price, min_quantity, quantity, location and notes. Up to 500 parts. Photos, compatibility and more part numbers are added on each
          part&rsquo;s page afterwards.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATE)}`}
            download="sledwerx-parts-template.csv"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:border-white/30"
          >
            <Download aria-hidden className="size-4" />
            Download template
          </a>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white">
            <FileUp aria-hidden className="size-4" />
            Choose CSV file
            <input
              ref={file}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              data-testid="import-file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 2_000_000) {
                  setRead({ rows: [], error: "That file is too large (2 MB at most).", ignored: [] });
                  return;
                }
                setFileName(f.name);
                check(await f.text());
              }}
            />
          </label>
        </div>
        {fileName ? <p className="text-sm text-muted">File: {fileName}</p> : null}
        <TextareaField
          label="Or paste CSV"
          name="csv"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="font-mono"
          placeholder={IMPORT_TEMPLATE.split("\n").slice(0, 2).join("\n")}
        />
        <Button type="button" variant="secondary" onClick={() => check(text)} disabled={!text.trim()}>
          Check
        </Button>
      </section>

      {read?.error ? <Alert tone="error">{read.error}</Alert> : null}

      {plan ? (
        <section className="space-y-4" data-testid="import-preview" aria-labelledby="import-preview-heading">
          <h2 id="import-preview-heading" className="font-display text-2xl font-bold uppercase tracking-wide">
            Preview
          </h2>
          <ul className="flex flex-wrap gap-2 text-sm" data-testid="import-summary">
            <li className="rounded-full bg-white/10 px-3 py-1">{plan.rows.length} rows</li>
            <li className="rounded-full bg-white/10 px-3 py-1">{creates} new parts</li>
            <li className="rounded-full bg-white/10 px-3 py-1">{adds} add stock to existing parts</li>
            {undecided ? <li className="rounded-full bg-amber-400/20 px-3 py-1 text-amber-200">{undecided} to choose</li> : null}
            {errorRows ? <li className="rounded-full bg-red-500/20 px-3 py-1 text-red-200">{errorRows} with errors</li> : null}
          </ul>
          {read?.ignored.length ? <p className="text-sm text-muted">Columns not imported: {read.ignored.join(", ")}.</p> : null}
          {plan.newLocations.length ? (
            <div className="rounded-xl border border-sky-400/30 bg-sky-400/10 p-3 text-sm" data-testid="import-new-locations">
              <p className="font-semibold">New locations that will be created</p>
              <p>{plan.newLocations.join(", ")}</p>
            </div>
          ) : null}
          <ul className="space-y-2" data-testid="import-rows">
            {plan.rows.map((r) => (
              <li
                key={r.line}
                data-testid="import-row"
                data-action={r.action.kind}
                className={cn("rounded-xl border p-3 text-sm", r.errors.length ? "border-red-500/50 bg-red-500/5" : "border-white/10 bg-black/10")}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="min-w-0 font-semibold">
                    <span className="mr-2 text-xs text-muted">Line {r.line}</span>
                    {r.name || "(no name)"}
                    {r.condition ? <span className="font-normal text-muted"> · {conditionLabel(r.condition)}</span> : null}
                  </p>
                  <p className="tabular-nums text-muted">
                    {formatQuantity(r.quantity)}
                    {r.location ? ` · ${r.location}` : " · Unassigned"}
                  </p>
                </div>
                <p className="text-muted">
                  {[r.partNumber, r.manufacturer, r.category, r.unitPrice != null ? formatUsd(r.unitPrice) : ""].filter(Boolean).join(" · ")}
                </p>
                {r.errors.length ? (
                  <ul className="mt-1 list-inside list-disc text-red-200">
                    {r.errors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                ) : null}
                {r.match ? (
                  <fieldset className="mt-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2" data-testid="import-match">
                    <legend className="sr-only">Line {r.line}: what to do</legend>
                    <p>
                      Part number already in your inventory: <strong>{r.match.name}</strong>
                      {r.match.recordId ? ` (${conditionLabel(r.condition)}).` : `, but not as ${conditionLabel(r.condition)}.`}
                    </p>
                    {(
                      [
                        r.match.recordId
                          ? ["existing", `Add the quantity to ${r.match.name} (${conditionLabel(r.condition)})`]
                          : ["group", `Group under ${r.match.name} as ${conditionLabel(r.condition)}`],
                        ["new", "Create a separate part"],
                      ] as const
                    ).map(([value, text]) => {
                      const checked = value === "new" ? r.action.kind === "new" : value === "group" ? r.action.kind === "group" : r.action.kind === "add";
                      return (
                        <label key={value} className="mt-1 flex min-h-11 cursor-pointer items-center gap-2">
                          <input
                            type="radio"
                            name={`import-line-${r.line}`}
                            className="size-5 accent-[var(--color-accent)]"
                            checked={checked}
                            onChange={() =>
                              setChoices((c) => {
                                const next = { ...c };
                                if (value === "existing") delete next[r.line];
                                else next[r.line] = value as ImportChoice;
                                return next;
                              })
                            }
                          />
                          {text}
                        </label>
                      );
                    })}
                    {r.action.kind === "choose" ? <p className="mt-1 font-semibold text-amber-200">Choose one to import this line.</p> : null}
                  </fieldset>
                ) : null}
                {r.sameAsLine ? <p className="mt-1 text-amber-200">Same part number as line {r.sameAsLine}.</p> : null}
              </li>
            ))}
          </ul>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {errorRows ? <Alert tone="error">Fix the rows with errors in your file, then check it again. Nothing has been imported.</Alert> : null}
          {!errorRows && undecided ? (
            <Alert tone="error">Choose whether to group or create a separate part for each highlighted line. Nothing has been imported.</Alert>
          ) : null}
          <Button type="button" size="lg" onClick={() => void save()} disabled={!plan.valid || saving}>
            <Upload aria-hidden className="size-4" />
            {saving ? "Importing…" : `Import ${plan.rows.length} row${plan.rows.length === 1 ? "" : "s"}`}
          </Button>
        </section>
      ) : null}
    </div>
  );
}
