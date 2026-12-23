"use client";

import { ChevronLeft, ChevronRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { previewPackageSync, syncPackage, type ApplyResult } from "@/app/garage/library/package-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import {
  choiceFor,
  countChoices,
  countsText,
  preselectSync,
  resolveStart,
  startError,
  startFor,
  syncChoice,
  taskKey,
  type Action,
  type LinkedRow,
  type PreviewRow,
  type StartPlan,
} from "@/lib/packages/plan";
import type { OwnedSled, PackageDetail } from "@/lib/packages/queries";
import { templateSummary } from "@/lib/packages/settings";
import { formatDate } from "@/lib/sleds/format";
import { useLocalToday } from "@/lib/sleds/use-local-today";

import { meterText } from "./apply-flow";
import { Badge, CheckList, Compare, OutcomeRow, StartPicker, Steps } from "./flow-parts";
import { StartOverride } from "./start-override";

const STEPS = ["Snowmobiles", "Review"];

/** Added to the package since the last synchronization: offered (and selected); other missing tasks are offered, not selected. */
const additionDefault = (r: PreviewRow): Action => (r.newlyAdded && (r.outcome === "new") ? "add" : "skip");

/**
 * Synchronize package changes to snowmobiles, selectively: out-of-date items
 * (preselected unless changed on that snowmobile), current versus package
 * settings side by side, and tasks added to the package. Only schedule
 * settings change; starting points, history and pause are kept. Nothing is
 * removed from a board.
 */
export function SyncFlow({
  pkg,
  sleds,
  usedOn,
  initialSleds,
  onlyPlan,
  returnTo,
}: {
  pkg: PackageDetail;
  sleds: OwnedSled[];
  usedOn: string[];
  initialSleds: string[];
  onlyPlan: string | null;
  returnTo: string;
}) {
  const today = useLocalToday();
  const candidates = sleds.filter((s) => usedOn.includes(s.id) || initialSleds.includes(s.id));
  const [step, setStep] = useState(0);
  const [sledIds, setSledIds] = useState<string[]>(initialSleds.length ? initialSleds : candidates.map((s) => s.id));
  const [linked, setLinked] = useState<LinkedRow[] | null>(null);
  const [additions, setAdditions] = useState<PreviewRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [actions, setActions] = useState<Record<string, Action>>({});
  const [starts, setStarts] = useState<StartPlan>({ all: { kind: "tracking" }, sleds: {}, tasks: {} });
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ApplyResult[] | null>(null);
  const sledById = new Map(sleds.map((s) => [s.id, s]));

  const load = async () => {
    setBusy(true);
    setError(null);
    setStale(false);
    const result = await previewPackageSync(pkg.id, sledIds);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return false;
    }
    setLinked(result.linked);
    setAdditions(onlyPlan ? [] : result.additions);
    setSelected(result.linked.filter((r) => (onlyPlan ? r.planId === onlyPlan && r.status !== "not_in_package" : preselectSync(r))).map((r) => r.planId));
    setActions(Object.fromEntries(result.additions.map((r) => [taskKey(r.sledId, r.packageTaskId), additionDefault(r)])));
    return true;
  };

  const next = async () => {
    if (!sledIds.length) return setError("Choose at least one snowmobile.");
    if (sledIds.length > 50) return setError("Choose up to 50 snowmobiles at a time.");
    if (await load()) {
      setStep(1);
      window.scrollTo({ top: 0 });
    }
  };

  const actionOf = (r: PreviewRow) => actions[taskKey(r.sledId, r.packageTaskId)] ?? additionDefault(r);
  const bySled = useMemo(() => {
    const ids = [...new Set([...(linked ?? []).map((r) => r.sledId), ...additions.map((r) => r.sledId)])];
    return ids.map((id) => ({
      id,
      linked: (linked ?? []).filter((r) => r.sledId === id).sort((a, b) => a.position - b.position),
      additions: additions.filter((r) => r.sledId === id),
    }));
  }, [linked, additions]);

  const additionActions = additions.map(actionOf);
  const total = countChoices([...selected.map(() => "sync" as Action), ...additionActions.filter((a) => a !== "skip")]);
  const nothing = !selected.length && !additionActions.some((a) => a !== "skip");

  const confirm = async () => {
    const problem = additions
      .filter((r) => actionOf(r) === "add")
      .map((r) => startError(resolveStart(starts, r.sledId, r.packageTaskId), today))
      .find(Boolean);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const choices = [
      ...(linked ?? []).filter((r) => selected.includes(r.planId)).map(syncChoice),
      ...additions
        .filter((r) => actionOf(r) !== "skip")
        .map((r) =>
          choiceFor(r, actionOf(r), () => {
            const s = sledById.get(r.sledId);
            return startFor(resolveStart(starts, r.sledId, r.packageTaskId), { odometer: s?.odometer ?? null, engineHours: s?.engineHours ?? null }, today);
          }),
        ),
    ];
    const result = await syncPackage(pkg.id, choices);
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
      <div className="mt-6 space-y-4" data-testid="sync-done">
        <Alert tone="success">Synchronized. Due statuses are recalculated from the new settings and the existing history.</Alert>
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
    <div className="mt-6 space-y-5" data-testid="sync-flow">
      <Steps steps={STEPS} current={step} />

      {step === 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Which snowmobiles?</h2>
          {candidates.length ? (
            <CheckList testId="sync-sleds" items={candidates.map((s) => ({ id: s.id, label: s.name, detail: meterText(s) }))} selected={sledIds} onChange={setSledIds} />
          ) : (
            <p className="text-muted">{pkg.isLibrary ? "No snowmobile has tasks added from your task defaults yet." : "This package hasn't been applied to a snowmobile yet."}</p>
          )}
        </section>
      ) : null}

      {step === 1 && linked ? (
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Review</h2>
          <div className="rounded-2xl border border-white/10 bg-surface/70 p-4 text-sm" data-testid="sync-summary">
            <p className="font-semibold">{nothing ? "Nothing selected" : countsText({ ...total, skipped: 0 })}</p>
            <p className="mt-1 text-muted">
              Only schedule settings change. Starting points, service records, checks, readings and pause are never touched. Nothing is removed from a board.
            </p>
            {additions.some((r) => actionOf(r) === "add") ? (
              <div className="mt-3">
                <StartPicker legend="Starting point for added tasks" value={starts.all} onChange={(all) => setStarts((s) => ({ ...s, all }))} today={today} error={startError(starts.all, today)} />
              </div>
            ) : null}
          </div>

          {bySled.length === 0 ? <p className="text-muted">{pkg.isLibrary ? "Nothing from your task defaults is on these snowmobiles." : "Nothing from this package is on these snowmobiles."}</p> : null}

          {bySled.map(({ id, linked: items, additions: adds }) => {
            const sled = sledById.get(id);
            const outOfDate = items.filter((r) => r.status === "out_of_date");
            const customizedInSync = items.filter((r) => r.status === "in_sync" && r.customized);
            const inSync = items.filter((r) => r.status === "in_sync" && !r.customized);
            const removed = items.filter((r) => r.status === "not_in_package");
            const lastSync = items.map((r) => r.syncedAt).filter(Boolean).sort().at(-1);
            return (
              <details key={id} open className="rounded-2xl border border-white/10 bg-surface/70" data-testid="sync-sled">
                <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2">
                  <span className="card-title">{sled?.name ?? "Snowmobile"}</span>
                  <span className="text-sm text-muted">
                    {outOfDate.length} out of date · {inSync.length + customizedInSync.length} up to date
                    {adds.length ? ` · ${adds.length} not on the board` : ""}
                    {lastSync ? ` · last synchronized ${formatDate(lastSync.slice(0, 10))}` : ""}
                  </span>
                </summary>
                <div className="space-y-4 px-4 pb-4">
                  {outOfDate.length || customizedInSync.length ? (
                    <ul className="divide-y divide-white/10">
                      {[...outOfDate, ...customizedInSync].map((r) => (
                        <LinkedItem
                          key={r.planId}
                          row={r}
                          checked={selected.includes(r.planId)}
                          onToggle={() => setSelected((ids) => (ids.includes(r.planId) ? ids.filter((i) => i !== r.planId) : [...ids, r.planId]))}
                        />
                      ))}
                    </ul>
                  ) : null}
                  {inSync.length ? (
                    <p className="text-sm text-muted" data-testid="in-sync">
                      Up to date: {inSync.map((r) => r.taskName).join(", ")}
                    </p>
                  ) : null}
                  {removed.length ? (
                    <div className="rounded-xl border border-white/10 p-3 text-sm" data-testid="not-in-package">
                      <p className="font-semibold">{pkg.isLibrary ? "No longer in your library" : "No longer in the package"}</p>
                      <p className="text-muted">{removed.map((r) => r.taskName).join(", ")}</p>
                      <p className="mt-1 text-muted">Left on the board. Remove them from the board individually if you don&apos;t need them.</p>
                    </div>
                  ) : null}
                  {adds.length ? (
                    <div>
                      <h3 className="mt-2 font-semibold">{pkg.isLibrary ? "In your library, not on this board" : "In the package, not on this board"}</h3>
                      <ul className="divide-y divide-white/10">
                        {adds.map((r) => {
                          const key = taskKey(r.sledId, r.packageTaskId);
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
                                  inherited={starts.all}
                                  inheritedFrom="the default"
                                  today={today}
                                  onChange={(v) => setStarts((p) => ({ ...p, tasks: { ...p.tasks, [key]: v } }))}
                                />
                              }
                            />
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </details>
            );
          })}
        </section>
      ) : null}

      {error ? (
        <Alert tone="error">
          {error}
          {stale ? (
            <Button type="button" variant="secondary" className="mt-2" onClick={load} disabled={busy}>
              Review again
            </Button>
          ) : null}
        </Alert>
      ) : null}

      <div className="sticky bottom-20 z-10 flex gap-2 rounded-2xl bg-background/90 py-2 backdrop-blur lg:bottom-4">
        {step > 0 ? (
          <Button type="button" variant="secondary" size="lg" onClick={() => setStep(0)} disabled={busy}>
            <ChevronLeft aria-hidden className="size-4" />
            Back
          </Button>
        ) : (
          <Link href={returnTo} className="inline-flex min-h-12 items-center rounded-lg px-4 font-semibold text-muted hover:text-foreground">
            Cancel
          </Link>
        )}
        {step === 0 ? (
          <Button type="button" size="lg" className="flex-1" onClick={next} disabled={busy || !candidates.length}>
            {busy ? "Loading…" : "Review"}
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        ) : (
          <Button type="button" size="lg" className="flex-1" onClick={confirm} disabled={busy || nothing} data-testid="sync-confirm">
            {busy ? "Synchronizing…" : nothing ? "Nothing selected" : `Synchronize · ${countsText({ ...total, skipped: 0 })}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function LinkedItem({ row, checked, onToggle }: { row: LinkedRow; checked: boolean; onToggle: () => void }) {
  return (
    <li className="space-y-3 py-3" data-testid="sync-item" data-status={row.status} data-customized={row.customized}>
      <label className="flex min-h-12 cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 size-6 shrink-0 accent-[var(--color-accent)]" checked={checked} onChange={onToggle} aria-label={`Synchronize ${row.taskName}`} />
        <span className="min-w-0 space-y-1">
          <span className="flex flex-wrap items-baseline gap-2">
            <span className="card-title">{row.taskName}</span>
            {row.status === "out_of_date" ? <Badge tone="blue">Package updated</Badge> : null}
            {row.customized ? <Badge tone="yellow">Changed on this snowmobile</Badge> : null}
          </span>
          <span className="card-detail block text-muted">On the board: {templateSummary(row.current)}</span>
          {row.proposed ? <span className="card-detail block text-muted">Package: {templateSummary(row.proposed)}</span> : null}
        </span>
      </label>
      {row.customized ? (
        <p className={cn("flex gap-2 rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200")}>
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {row.status === "out_of_date"
            ? "This task was changed on this snowmobile. It isn't selected: synchronizing replaces the snowmobile's own settings."
            : "This task was changed on this snowmobile; the package hasn't changed. Select it only to go back to the package settings."}
        </p>
      ) : null}
      {row.proposed ? <Compare current={row.current} proposed={row.proposed} currentLabel="On the board" /> : null}
    </li>
  );
}
