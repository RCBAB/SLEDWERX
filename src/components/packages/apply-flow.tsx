"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { applyPackage, previewApply, type ApplyResult } from "@/app/garage/library/package-actions";
import { Segmented } from "@/components/board/segmented";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  choiceFor,
  countChoices,
  countsText,
  defaultAction,
  resolveStart,
  startError,
  startFor,
  startLabel,
  taskKey,
  type Action,
  type Outcome,
  type PreviewRow,
  type StartChoice,
  type StartPlan,
} from "@/lib/packages/plan";
import type { OwnedSled, PackageDetail } from "@/lib/packages/queries";
import { templateSummary } from "@/lib/packages/settings";
import { formatHours, formatMiles } from "@/lib/sleds/format";
import { useLocalToday } from "@/lib/sleds/use-local-today";

import { CheckList, OutcomeRow, StartPicker, Steps } from "./flow-parts";
import { StartOverride } from "./start-override";

const STEPS = ["Snowmobiles", "Tasks", "Starting points", "Review"];

export function meterText(s: OwnedSled): string {
  const parts = [s.odometer != null ? formatMiles(s.odometer) : null, s.engineHours != null ? formatHours(s.engineHours) : null].filter(Boolean);
  return parts.length ? `Now ${parts.join(" · ")}` : "No mileage yet";
}

/**
 * Apply a package (or some of its tasks) to one or several snowmobiles:
 * choose snowmobiles and tasks, the starting points (for everything, per
 * snowmobile, per task), then review every outcome and confirm. One
 * transaction; a change made elsewhere since the preview refuses it.
 */
export function ApplyFlow({
  pkg,
  sleds,
  initialSleds,
  initialTasks,
  returnTo,
}: {
  pkg: PackageDetail;
  sleds: OwnedSled[];
  initialSleds: string[];
  initialTasks: string[] | null;
  returnTo: string;
}) {
  const today = useLocalToday();
  const [step, setStep] = useState(initialSleds.length ? 1 : 0);
  const [sledIds, setSledIds] = useState<string[]>(initialSleds.length ? initialSleds : sleds.length === 1 ? [sleds[0].id] : []);
  const [taskIds, setTaskIds] = useState<string[]>(initialTasks ?? pkg.tasks.map((t) => t.id));
  const [starts, setStarts] = useState<StartPlan>({ all: { kind: "tracking" }, sleds: {}, tasks: {} });
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [actions, setActions] = useState<Record<string, Action>>({});
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ApplyResult[] | null>(null);

  const chosenSleds = sleds.filter((s) => sledIds.includes(s.id));
  const sledById = new Map(sleds.map((s) => [s.id, s]));
  const allTasks = taskIds.length === pkg.tasks.length;

  const startProblems = [
    startError(starts.all, today),
    ...chosenSleds.map((s) => (starts.sleds[s.id] ? startError(starts.sleds[s.id]!, today) : null)),
    ...Object.values(starts.tasks).map((c) => (c ? startError(c, today) : null)),
  ].filter(Boolean);

  const loadPreview = async () => {
    setBusy(true);
    setError(null);
    setStale(false);
    const result = await previewApply(pkg.id, sledIds, allTasks ? null : taskIds);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return false;
    }
    setRows(result.rows);
    setActions(Object.fromEntries(result.rows.map((r) => [taskKey(r.sledId, r.packageTaskId), defaultAction(r.outcome)])));
    return true;
  };

  const next = async () => {
    setError(null);
    if (step === 0 && !sledIds.length) return setError("Choose at least one snowmobile.");
    if (step === 0 && sledIds.length > 50) return setError("Choose up to 50 snowmobiles at a time.");
    if (step === 1 && !taskIds.length) return setError("Choose at least one task.");
    if (step === 2) {
      if (startProblems.length) return setError(startProblems[0]!);
      if (!(await loadPreview())) return;
    }
    setStep((s) => s + 1);
    window.scrollTo({ top: 0 });
  };

  const back = () => {
    setError(null);
    setStep((s) => Math.max(0, s - 1));
    window.scrollTo({ top: 0 });
  };

  const grouped = useMemo(() => {
    const bySled = new Map<string, PreviewRow[]>();
    for (const r of rows ?? []) bySled.set(r.sledId, [...(bySled.get(r.sledId) ?? []), r]);
    return [...bySled.entries()];
  }, [rows]);

  const actionOf = (r: PreviewRow) => actions[taskKey(r.sledId, r.packageTaskId)] ?? defaultAction(r.outcome);
  const setAll = (outcome: Outcome, action: Action) =>
    setActions((a) => ({ ...a, ...Object.fromEntries((rows ?? []).filter((r) => r.outcome === outcome).map((r) => [taskKey(r.sledId, r.packageTaskId), action])) }));
  const countOf = (outcome: Outcome) => (rows ?? []).filter((r) => r.outcome === outcome).length;
  const total = countChoices((rows ?? []).map(actionOf));

  const confirm = async () => {
    if (!rows) return;
    const problem = (rows ?? [])
      .filter((r) => actionOf(r) === "add")
      .map((r) => startError(resolveStart(starts, r.sledId, r.packageTaskId), today))
      .find(Boolean);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const choices = rows.map((r) =>
      choiceFor(r, actionOf(r), () => {
        const sled = sledById.get(r.sledId);
        return startFor(resolveStart(starts, r.sledId, r.packageTaskId), { odometer: sled?.odometer ?? null, engineHours: sled?.engineHours ?? null }, today);
      }),
    );
    const result = await applyPackage(pkg.id, choices);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      setStale(Boolean(result.stale));
      return;
    }
    setResults(result.results);
    window.scrollTo({ top: 0 });
  };

  if (results) {
    return (
      <div className="mt-6 space-y-4" data-testid="apply-done">
        <Alert tone="success">{pkg.isLibrary ? "Tasks added with their defaults." : `${pkg.name} applied.`}</Alert>
        <ul className="space-y-2">
          {results.map((r) => (
            <li key={r.sledId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-surface/70 p-4">
              <span>
                <span className="card-title block">{sledById.get(r.sledId)?.name ?? "Snowmobile"}</span>
                <span className="card-detail text-muted">{countsText(r)}</span>
              </span>
              <Link href={`/garage/${r.sledId}#board-heading`} className="inline-flex min-h-11 items-center rounded-lg border border-white/15 bg-white/5 px-4 text-sm font-semibold hover:bg-white/10">
                Open board
              </Link>
            </li>
          ))}
        </ul>
        <Link href={returnTo} className="inline-flex min-h-11 items-center text-sm font-semibold text-muted hover:text-foreground">
          Back
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-5" data-testid="apply-flow">
      <Steps steps={STEPS} current={step} />

      {step === 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Which snowmobiles?</h2>
          {sleds.length ? (
            <CheckList testId="apply-sleds" items={sleds.map((s) => ({ id: s.id, label: s.name, detail: meterText(s) }))} selected={sledIds} onChange={setSledIds} />
          ) : (
            <p className="text-muted">Packages can be applied to your own snowmobiles. Add a snowmobile first.</p>
          )}
        </section>
      ) : null}

      {step === 1 ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Which tasks?</h2>
          <CheckList
            testId="apply-tasks"
            items={pkg.tasks.map((t) => ({ id: t.id, label: t.name, detail: templateSummary(t.settings) }))}
            selected={taskIds}
            onChange={setTaskIds}
          />
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-5">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Starting points</h2>
          <p className="text-sm text-muted">For tasks added to a board. Tasks already there keep their own starting points and history.</p>
          <div className="rounded-2xl border border-white/10 bg-surface/70 p-4">
            <StartPicker
              legend="For everything"
              value={starts.all}
              onChange={(all) => setStarts((s) => ({ ...s, all }))}
              today={today}
              error={startError(starts.all, today)}
            />
          </div>
          {chosenSleds.length > 1 || starts.sleds[chosenSleds[0]?.id] ? (
            <div className="space-y-3">
              <h3 className="font-semibold">Different for a snowmobile?</h3>
              {chosenSleds.map((s) => (
                <SledStart
                  key={s.id}
                  sled={s}
                  value={starts.sleds[s.id]}
                  onChange={(v) => setStarts((p) => ({ ...p, sleds: { ...p.sleds, [s.id]: v } }))}
                  today={today}
                  all={starts.all}
                />
              ))}
            </div>
          ) : null}
          <p className="text-sm text-muted">You can also change it for single tasks on the next screen.</p>
        </section>
      ) : null}

      {step === 3 && rows ? (
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Review</h2>
          <div className="rounded-2xl border border-white/10 bg-surface/70 p-4 text-sm" data-testid="apply-summary">
            <p className="font-semibold">
              {chosenSleds.length} {chosenSleds.length === 1 ? "snowmobile" : "snowmobiles"} · {countsText(total)}
            </p>
            <p className="mt-1 text-muted">Tasks already on a board, with a same-name task or in Recently Deleted are skipped unless you choose otherwise.</p>
            {countOf("on_board") ? (
              <BulkChoice
                legend={`Already on the board (${countOf("on_board")})`}
                options={[
                  { value: "skip", label: "Skip all" },
                  { value: "update", label: "Update all" },
                ]}
                onChange={(a) => setAll("on_board", a)}
              />
            ) : null}
            {countOf("recently_deleted") ? (
              <BulkChoice
                legend={`In Recently Deleted (${countOf("recently_deleted")}): apply to all`}
                options={[
                  { value: "skip", label: "Skip" },
                  { value: "restore_previous", label: "Restore previous" },
                  { value: "restore_package", label: "Restore with package" },
                ]}
                onChange={(a) => setAll("recently_deleted", a)}
              />
            ) : null}
          </div>

          {grouped.map(([sledId, sledRows]) => {
            const sled = sledById.get(sledId);
            return (
              <details key={sledId} open={grouped.length <= 3} className="rounded-2xl border border-white/10 bg-surface/70" data-testid="review-sled">
                <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2">
                  <span className="card-title">{sled?.name ?? "Snowmobile"}</span>
                  <span className="text-sm text-muted">{countsText(countChoices(sledRows.map(actionOf)))}</span>
                </summary>
                <ul className="divide-y divide-white/10 px-4">
                  {sledRows.map((r) => {
                    const key = taskKey(r.sledId, r.packageTaskId);
                    const fromSled = starts.sleds[r.sledId];
                    return (
                      <OutcomeRow
                        key={key}
                        row={r}
                        packageId={pkg.id}
                        action={actionOf(r)}
                        onAction={(a) => setActions((p) => ({ ...p, [key]: a }))}
                        start={
                          <StartOverride
                            value={starts.tasks[key]}
                            inherited={fromSled ?? starts.all}
                            inheritedFrom={fromSled ? "this snowmobile's choice" : "the default"}
                            today={today}
                            onChange={(v) => setStarts((p) => ({ ...p, tasks: { ...p.tasks, [key]: v } }))}
                          />
                        }
                      />
                    );
                  })}
                </ul>
              </details>
            );
          })}
        </section>
      ) : null}

      {error ? (
        <Alert tone="error">
          {error}
          {stale ? (
            <Button type="button" variant="secondary" className="mt-2" onClick={loadPreview} disabled={busy}>
              Review again
            </Button>
          ) : null}
        </Alert>
      ) : null}

      <div className="sticky bottom-20 z-10 flex gap-2 rounded-2xl bg-background/90 py-2 backdrop-blur lg:bottom-4">
        {step > 0 ? (
          <Button type="button" variant="secondary" size="lg" onClick={back} disabled={busy}>
            <ChevronLeft aria-hidden className="size-4" />
            Back
          </Button>
        ) : (
          <Link href={returnTo} className="inline-flex min-h-12 items-center rounded-lg px-4 font-semibold text-muted hover:text-foreground">
            Cancel
          </Link>
        )}
        {step < 3 ? (
          <Button type="button" size="lg" className="flex-1" onClick={next} disabled={busy}>
            {busy ? "Loading…" : step === 2 ? "Review" : "Next"}
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        ) : (
          <Button type="button" size="lg" className="flex-1" onClick={confirm} disabled={busy || !rows?.length} data-testid="apply-confirm">
            {busy ? "Applying…" : `Apply · ${countsText(total)}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function BulkChoice({ legend, options, onChange }: { legend: string; options: { value: Action; label: string }[]; onChange: (a: Action) => void }) {
  const [value, setValue] = useState<Action | null>(null);
  return (
    <div className="mt-3">
      <Segmented<Action>
        legend={legend}
        name={`bulk-${legend}`}
        value={value}
        options={options}
        onChange={(a) => {
          setValue(a);
          onChange(a);
        }}
      />
    </div>
  );
}

function SledStart({
  sled,
  value,
  onChange,
  today,
  all,
}: {
  sled: OwnedSled;
  value: StartChoice | undefined;
  onChange: (v: StartChoice | undefined) => void;
  today: string;
  all: StartChoice;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-surface/70 p-4" data-testid="sled-start">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="card-title block">{sled.name}</span>
          <span className="card-detail text-muted">{meterText(sled)}</span>
        </span>
        {value ? (
          <Button type="button" variant="ghost" onClick={() => onChange(undefined)}>
            Same as everything
          </Button>
        ) : (
          <Button type="button" variant="secondary" onClick={() => onChange({ ...all })}>
            Change
          </Button>
        )}
      </div>
      {value ? (
        <div className="mt-3">
          <StartPicker legend={`Starting point for ${sled.name}`} value={value} onChange={onChange} today={today} error={startError(value, today)} />
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">{startLabel(all)}</p>
      )}
    </div>
  );
}
