"use client";

import { CalendarDays, CircleCheck, Copy, MapPin, Pencil, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useState, useTransition } from "react";

import { createChecklist, deleteChecklist } from "@/app/garage/checklists/actions";
import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field } from "@/components/ui/field";
import { activeFirst, checklistTitle, formatDeparture, formatFinished, LIMITS, type ChecklistSummary } from "@/lib/checklists/types";
import { randomUuid } from "@/lib/uuid";

import { ConfirmSheet, Message, Progress, TripFields, useAutoRefresh, type TripValues } from "./shared";

const EMPTY_TRIP: TripValues = { name: "", destination: "", departsOn: "" };

type Dialog =
  | { kind: "start"; templateId: string | null }
  | { kind: "template" }
  | { kind: "delete"; checklist: ChecklistSummary }
  | null;

/** The Trip Checklist page: active checklists and reusable templates. */
export function ChecklistHome({ checklists }: { checklists: ChecklistSummary[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  useLayoutEffect(() => () => setDialog(null), []);
  useAutoRefresh();

  const active = activeFirst(checklists.filter((c) => c.kind === "active"));
  const templates = checklists.filter((c) => c.kind === "template").sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  const duplicate = (t: ChecklistSummary) =>
    startTransition(async () => {
      const r = await createChecklist({ id: randomUuid(), kind: "template", fromId: t.id, name: `${t.name} (copy)` });
      setMessage(r.ok ? { tone: "success", text: `Duplicated “${t.name}”.` } : { tone: "error", text: r.error });
      router.refresh();
    });

  return (
    <div className="mt-6 space-y-10">
      {message ? (
        <Message tone={message.tone} onDismiss={() => setMessage(null)}>
          {message.text}
        </Message>
      ) : null}

      <section aria-labelledby="active-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="active-heading" className="font-display text-2xl font-bold uppercase italic">
            Active checklists
          </h2>
          <Button type="button" size="lg" onClick={() => setDialog({ kind: "start", templateId: null })}>
            <Play aria-hidden className="size-5" />
            Start a checklist
          </Button>
        </div>
        {active.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-muted">
            No active checklists. Start one from a template or from scratch.
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="active-checklists">
            {active.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/garage/checklists/${c.id}`}
                  className={cn(
                    "block h-full space-y-3 rounded-2xl border p-4 transition-colors hover:border-white/25 focus-visible:outline-2 focus-visible:outline-accent",
                    c.finishedAt ? "border-white/5 bg-white/[0.03] text-foreground/75" : "border-white/10 bg-surface/70",
                  )}
                  data-testid="active-checklist"
                  data-finished={c.finishedAt ? "yes" : "no"}
                >
                  <div className="space-y-1">
                    {c.finishedAt ? (
                      <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-semibold text-foreground/85" data-testid="finished-badge">
                        <CircleCheck aria-hidden className="size-4" />
                        {formatFinished(c.finishedAt)}
                      </p>
                    ) : null}
                    <p className="card-title">{checklistTitle(c)}</p>
                    <TripLine checklist={c} />
                    {c.sourceTemplateName ? <p className="card-detail text-muted">From “{c.sourceTemplateName}”</p> : null}
                  </div>
                  <Progress done={c.done} total={c.total} muted={Boolean(c.finishedAt)} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="templates-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="templates-heading" className="font-display text-2xl font-bold uppercase italic">
              Templates
            </h2>
            <p className="text-sm text-muted">Reusable lists. Starting a checklist copies one; your changes never alter the template.</p>
          </div>
          <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "template" })}>
            <Plus aria-hidden className="size-5" />
            New template
          </Button>
        </div>
        {templates.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-muted">
            No templates yet. Make one for the trips you take often.
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2" data-testid="templates">
            {templates.map((t) => (
              <li key={t.id} className="space-y-3 rounded-2xl border border-white/10 bg-surface/70 p-4" data-testid="template">
                <div>
                  <p className="card-title">{t.name}</p>
                  <p className="card-detail text-muted">{t.total === 1 ? "1 item" : `${t.total} items`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="lg" onClick={() => setDialog({ kind: "start", templateId: t.id })} aria-label={`Start ${t.name}`}>
                    <Play aria-hidden className="size-5" />
                    Start
                  </Button>
                  <IconLink href={`/garage/checklists/${t.id}`} label={`Edit ${t.name}`} text="Edit">
                    <Pencil aria-hidden className="size-5" />
                  </IconLink>
                  <IconButton label={`Duplicate ${t.name}`} text="Duplicate" onClick={() => duplicate(t)} disabled={pending}>
                    <Copy aria-hidden className="size-5" />
                  </IconButton>
                  <IconButton label={`Delete ${t.name}`} text="Delete" onClick={() => setDialog({ kind: "delete", checklist: t })}>
                    <Trash2 aria-hidden className="size-5" />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <StartSheet
        open={dialog?.kind === "start"}
        templates={templates}
        initialTemplateId={dialog?.kind === "start" ? dialog.templateId : null}
        onClose={() => setDialog(null)}
      />
      <NewTemplateSheet open={dialog?.kind === "template"} onClose={() => setDialog(null)} />
      <ConfirmSheet
        open={dialog?.kind === "delete"}
        title="Delete this template?"
        description={
          dialog?.kind === "delete"
            ? `“${checklistTitle(dialog.checklist)}” is deleted permanently. Checklists already started from it keep all their items.`
            : undefined
        }
        yes="Delete"
        busy={pending}
        onClose={() => setDialog(null)}
        onYes={() => {
          if (dialog?.kind !== "delete") return;
          const target = dialog.checklist;
          startTransition(async () => {
            const r = await deleteChecklist(target.id);
            setDialog(null);
            setMessage(r.ok ? { tone: "success", text: `Deleted “${checklistTitle(target)}”.` } : { tone: "error", text: r.error });
            router.refresh();
          });
        }}
      />
    </div>
  );
}

export function TripLine({ checklist }: { checklist: { destination: string | null; departsOn: string | null } }) {
  if (!checklist.destination && !checklist.departsOn) return null;
  return (
    <p className="card-detail flex flex-wrap gap-x-4 gap-y-1 text-muted">
      {checklist.destination ? (
        <span className="inline-flex items-center gap-1.5">
          <MapPin aria-hidden className="size-4" />
          {checklist.destination}
        </span>
      ) : null}
      {checklist.departsOn ? (
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays aria-hidden className="size-4" />
          {formatDeparture(checklist.departsOn)}
        </span>
      ) : null}
    </p>
  );
}

const iconButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 text-base font-semibold hover:bg-white/10 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function IconButton({ label, text, onClick, disabled, children }: { label: string; text: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={iconButton}>
      {children}
      <span className="hidden sm:inline">{text}</span>
    </button>
  );
}

function IconLink({ href, label, text, children }: { href: string; label: string; text: string; children: React.ReactNode }) {
  return (
    <Link href={href} aria-label={label} title={label} className={iconButton}>
      {children}
      <span className="hidden sm:inline">{text}</span>
    </Link>
  );
}

/** Start a checklist from a template or from scratch, with optional trip details. */
export function StartSheet({
  open,
  templates,
  initialTemplateId,
  onClose,
}: {
  open: boolean;
  templates: { id: string; name: string | null; total: number }[];
  initialTemplateId: string | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Start a checklist" description="Everything is optional. You can change it later.">
      {open ? <StartForm templates={templates} initialTemplateId={initialTemplateId} onClose={onClose} /> : null}
    </Sheet>
  );
}

function StartForm({
  templates,
  initialTemplateId,
  onClose,
}: {
  templates: { id: string; name: string | null; total: number }[];
  initialTemplateId: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [from, setFrom] = useState<string | null>(initialTemplateId);
  const [trip, setTrip] = useState<TripValues>(EMPTY_TRIP);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [id] = useState(randomUuid);

  const choice = (value: string | null, label: string, detail?: string) => (
    <label
      key={value ?? "blank"}
      className={cn(
        "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2",
        from === value ? "border-accent bg-accent/10" : "border-white/10 bg-white/5",
      )}
    >
      <input type="radio" name="from" className="size-5 accent-accent" checked={from === value} onChange={() => setFrom(value)} />
      <span className="min-w-0">
        <span className="block text-lg font-semibold">{label}</span>
        {detail ? <span className="block text-sm text-muted">{detail}</span> : null}
      </span>
    </label>
  );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await createChecklist({ id, kind: "active", fromId: from, ...trip });
          if (!r.ok) return setError(r.error);
          onClose();
          router.push(`/garage/checklists/${id}`);
        });
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-base font-medium">Start from</legend>
        {templates.map((t) => choice(t.id, t.name ?? "Template", t.total === 1 ? "1 item" : `${t.total} items`))}
        {choice(null, "Blank checklist", "Add your own items")}
      </fieldset>
      <TripFields values={trip} onChange={setTrip} />
      {error ? <p className="text-sm text-accent-hot" role="alert">{error}</p> : null}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        <Play aria-hidden className="size-5" />
        Start checklist
      </Button>
    </form>
  );
}

function NewTemplateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="New template">
      {open ? <NewTemplateForm onClose={onClose} /> : null}
    </Sheet>
  );
}

function NewTemplateForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [id] = useState(randomUuid);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await createChecklist({ id, kind: "template", name });
          if (!r.ok) return setError(r.error);
          onClose();
          router.push(`/garage/checklists/${id}`);
        });
      }}
    >
      <Field
        label="Template name"
        name="templateName"
        value={name}
        required
        maxLength={LIMITS.name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Weekend ride"
        error={error ?? undefined}
      />
      <Button type="submit" size="lg" className="w-full" disabled={pending || !name.trim()}>
        Create template
      </Button>
    </form>
  );
}
