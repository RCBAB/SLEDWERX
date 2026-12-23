"use client";

import { CheckSquare, Square } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Segmented } from "@/components/board/segmented";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field } from "@/components/ui/field";
import { actionsFor, type Action, type PreviewRow, type StartChoice, type StartKind } from "@/lib/packages/plan";
import { settingChanges, templateSummary, type TemplateSettings } from "@/lib/packages/settings";
import { formatDate } from "@/lib/sleds/format";

/** "1 Snowmobiles · 2 Tasks · 3 Starting points · 4 Review" */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Steps">
      {steps.map((step, i) => (
        <li key={step} aria-current={i === current ? "step" : undefined} className={cn("font-semibold", i === current ? "text-accent" : i < current ? "text-foreground/80" : "text-muted")}>
          {i + 1}. {step}
        </li>
      ))}
    </ol>
  );
}

/** Big tappable checkbox rows with Select all / none. */
export function CheckList({
  items,
  selected,
  onChange,
  testId,
}: {
  items: { id: string; label: string; detail?: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  testId?: string;
}) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((i) => i !== id) : [...selected, id]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => onChange(items.map((i) => i.id))}>
          Select all
        </Button>
        <Button type="button" variant="secondary" onClick={() => onChange([])}>
          Deselect all
        </Button>
        <span className="self-center text-sm text-muted">
          {selected.length} of {items.length} selected
        </span>
      </div>
      <ul className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-surface/70" data-testid={testId}>
        {items.map((item) => {
          const on = selected.includes(item.id);
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(item.id)}
                className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent"
              >
                {on ? <CheckSquare aria-hidden className="size-7 shrink-0 text-accent" /> : <Square aria-hidden className="size-7 shrink-0 text-muted" />}
                <span className="min-w-0">
                  <span className="card-title block break-words">{item.label}</span>
                  {item.detail ? <span className="card-detail block text-muted">{item.detail}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const START_OPTIONS: { value: StartKind; label: string }[] = [
  { value: "tracking", label: "Start tracking now" },
  { value: "known", label: "Known" },
  { value: "unknown", label: "Unknown" },
];

/** A starting point: start tracking now, known (date, miles, hours), or unknown. */
export function StartPicker({
  legend,
  value,
  onChange,
  today,
  error,
  hint,
}: {
  legend: string;
  value: StartChoice;
  onChange: (value: StartChoice) => void;
  today: string;
  error?: string | null;
  hint?: string;
}) {
  const name = `start-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <div className="space-y-3">
      <Segmented<StartKind>
        legend={legend}
        name={name}
        value={value.kind}
        onChange={(kind) => onChange({ ...value, kind })}
        options={START_OPTIONS}
        hint={
          hint ??
          (value.kind === "tracking"
            ? "Counts from today and each snowmobile's current mileage and hours. Not recorded as done."
            : value.kind === "unknown"
              ? "No starting point: shown as no record yet (checks ask for an initial check)."
              : "When it was last done. Leave any part empty if you don't know it.")
        }
      />
      {value.kind === "known" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field
            label="Last done: date"
            name={`${name}-on`}
            type="date"
            max={today || undefined}
            value={value.on ?? ""}
            onChange={(e) => onChange({ ...value, on: e.target.value })}
            className="col-span-2 sm:col-span-1"
          />
          <Field label="Miles then" name={`${name}-mi`} inputMode="decimal" value={value.mi ?? ""} onChange={(e) => onChange({ ...value, mi: e.target.value })} />
          <Field
            label="Hours then"
            name={`${name}-hours`}
            inputMode="decimal"
            value={value.hours ?? ""}
            onChange={(e) => onChange({ ...value, hours: e.target.value })}
          />
        </div>
      ) : null}
      {error ? <p className="text-sm text-accent-hot">{error}</p> : null}
    </div>
  );
}

/** Current and package settings side by side; only what would change. */
export function Compare({
  current,
  proposed,
  currentLabel = "On this snowmobile",
  proposedLabel = "Package",
}: {
  current: TemplateSettings;
  proposed: TemplateSettings;
  currentLabel?: string;
  proposedLabel?: string;
}) {
  const changes = settingChanges(current, proposed);
  if (!changes.length) return <p className="text-sm text-muted">The settings already match the package.</p>;
  return (
    <div className="overflow-hidden rounded-xl border border-white/10" data-testid="compare">
      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 bg-white/5 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>Setting</span>
        <span>{currentLabel}</span>
        <span>{proposedLabel}</span>
      </div>
      <dl className="divide-y divide-white/10">
        {changes.map((c) => (
          <div key={c.label} className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 px-3 py-2 text-sm">
            <dt className="text-muted">{c.label}</dt>
            <dd className="break-words">{c.current}</dd>
            <dd className="break-words font-semibold text-emerald-300">{c.proposed}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "yellow" | "red" | "green" | "blue"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
        tone === "yellow" && "bg-amber-400/15 text-amber-300",
        tone === "red" && "bg-red-500/15 text-red-300",
        tone === "green" && "bg-emerald-500/15 text-emerald-300",
        tone === "blue" && "bg-sky-400/15 text-sky-300",
        tone === "neutral" && "bg-white/10 text-muted",
      )}
    >
      {children}
    </span>
  );
}

/** One task on one snowmobile in a preview: what's there now, the choices, and the comparison. */
export function OutcomeRow({
  row,
  action,
  onAction,
  start,
  packageId,
}: {
  row: PreviewRow;
  action: Action;
  onAction: (action: Action) => void;
  /** The starting point a new item gets, with a way to change it for this task. */
  start?: ReactNode;
  packageId: string;
}) {
  const [comparing, setComparing] = useState(false);
  const name = `action-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const options = actionsFor(row.outcome);
  const current = row.outcome === "on_board" ? row.planSettings : row.outcome === "recently_deleted" ? row.deletedPlanSettings : null;

  return (
    <li className="space-y-3 py-3" data-testid="outcome-row" data-outcome={row.outcome}>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="card-title">{row.taskName}</span>
        {row.outcome === "new" ? <Badge tone="green">New</Badge> : null}
        {row.outcome === "on_board" ? <Badge>Already on the board</Badge> : null}
        {row.outcome === "on_board" && row.customized ? <Badge tone="yellow">Changed on this snowmobile</Badge> : null}
        {row.outcome === "on_board" && row.planFromPackageId && row.planFromPackageId !== packageId ? <Badge tone="blue">From another package</Badge> : null}
        {row.outcome === "same_name" ? <Badge tone="yellow">Same name: “{row.sameNameTask}” is on the board</Badge> : null}
        {row.outcome === "recently_deleted" ? (
          <Badge tone="red">In Recently Deleted{row.deletedAt ? ` since ${formatDate(row.deletedAt.slice(0, 10))}` : ""}</Badge>
        ) : null}
        {row.newlyAdded ? <Badge tone="blue">New in package</Badge> : null}
      </div>
      <p className="card-detail text-muted">Package: {templateSummary(row.proposed)}</p>
      {current ? <p className="card-detail text-muted">{row.outcome === "on_board" ? "On the board" : "Before it was deleted"}: {templateSummary(current)}</p> : null}
      <Segmented<Action> legend={`What to do with ${row.taskName}`} legendHidden name={name} value={action} onChange={onAction} options={options} />
      {current ? (
        <div>
          <Button type="button" variant="ghost" onClick={() => setComparing((c) => !c)} aria-expanded={comparing}>
            {comparing ? "Hide comparison" : "Compare settings"}
          </Button>
          {comparing ? (
            <div className="mt-2">
              <Compare current={current} proposed={row.proposed} currentLabel={row.outcome === "on_board" ? "On the board" : "Previous"} />
              {row.outcome === "recently_deleted" ? (
                <p className="mt-2 text-sm text-muted">Restoring keeps its previous starting points and history.</p>
              ) : (
                <p className="mt-2 text-sm text-muted">Updating changes the schedule only. Starting points, history and pause are kept.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {(action === "add" && start) || null}
    </li>
  );
}
