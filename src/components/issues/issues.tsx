"use client";

import { AlertTriangle, Camera, CheckCircle2, ChevronDown, Pencil, Plus, RotateCcw, Trash2, Wrench, X } from "lucide-react";
import Link from "next/link";
import { useActionState, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  addIssuePhoto,
  deleteIssue,
  loadResolvableServices,
  removeIssuePhoto,
  reopenIssue,
  resolveIssue,
  saveIssue,
  type IssueActionState,
} from "@/app/garage/issue-actions";
import { Sheet } from "@/components/board/sheet";
import { useRegisterIssueOpener } from "@/components/issues/critical-warning";
import { PartsNeeded, useIssueParts } from "@/components/issues/parts-needed";
import { PRIORITY_STYLE, PriorityBadge } from "@/components/issues/priority-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CheckboxField, Field, SelectField, TextareaField } from "@/components/ui/field";
import { FormActions } from "@/components/ui/form-actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { defaultSource, type NeededPart } from "@/lib/issues/parts";
import type { ServiceOption } from "@/lib/issues/queries";
import { PhotoError, uploadIssuePhoto } from "@/lib/issues/photo-upload";
import { MAX_ISSUE_PHOTOS, PRIORITIES, PRIORITY_LABEL, issueDetailLine, type Issue, type IssuePriority } from "@/lib/issues/types";
import type { SledRole } from "@/lib/sleds/constants";
import { formatDate, formatMiles } from "@/lib/sleds/format";
import { serviceCapabilities } from "@/lib/sleds/permissions";
import { useLocalToday, useTimeZone } from "@/lib/sleds/use-local-today";
import { conditionLabel, formatQuantity } from "@/lib/parts/types";
import { randomUuid } from "@/lib/uuid";

/**
 * The issue log for one sled: open issues, a collapsed history of resolved
 * ones, and sheets to report, view, edit, resolve, reopen and delete. Used on
 * the sled page and on the Garage Board (Cards, Compact and Wall Display).
 * Every change goes through the issue server actions, as the signed-in user.
 */


type Props = {
  sledId: string;
  sledName: string;
  issues: Issue[];
  role: SledRole;
  userId: string;
  currentOdometer: number | null;
  /** Sled page: full list and history. Board: Report issue only (ActiveIssues lists the open issues). */
  variant: "page" | "board";
  big?: boolean;
};

type OpenSheet =
  | { kind: "report" }
  | { kind: "detail"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "resolve"; id: string }
  | null;

export function SledIssues(props: Props) {
  const { sledId, sledName, issues, role, userId, variant, big = false } = props;
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [session, setSession] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  // Close sheets when the page is hidden (Next.js keeps it mounted).
  useLayoutEffect(() => () => setSheet(null), []);

  const open = issues.filter((i) => i.status === "open");
  const resolved = issues.filter((i) => i.status === "resolved");
  const canReport = role !== "viewer";
  const show = (next: OpenSheet) => {
    setSession((n) => n + 1);
    setSheet(next);
  };
  const close = () => setSheet(null);
  // The open-issues panel (ActiveIssues) elsewhere on the page opens an issue's details here.
  const openDetail = useCallback((id: string) => {
    setSession((n) => n + 1);
    setSheet({ kind: "detail", id });
  }, []);
  useRegisterIssueOpener(openDetail);
  const current = sheet && "id" in sheet ? issues.find((i) => i.id === sheet.id) : undefined;

  const list = (items: Issue[]) => (
    <ul className="space-y-2" data-testid="open-issues">
      {items.map((issue) => (
        <IssueRow key={issue.id} issue={issue} big={big} onOpen={() => show({ kind: "detail", id: issue.id })} />
      ))}
    </ul>
  );

  return (
    <div data-testid="sled-issues" data-sled-id={sledId}>
      {variant === "page" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="issues-heading" className="font-display text-2xl font-bold uppercase tracking-wide">
            Issues
          </h2>
          {canReport ? (
            <Button type="button" variant="secondary" onClick={() => show({ kind: "report" })} aria-label={`Report issue on ${sledName}`}>
              <Plus aria-hidden className="size-4" />
              Report issue
            </Button>
          ) : null}
        </div>
      ) : null}

      {variant === "page" ? (
        open.length ? (
          <div className="mt-4">{list(open)}</div>
        ) : (
          <p className="mt-4 text-muted">No open issues.</p>
        )
      ) : null}

      {variant === "board" && canReport ? (
        <div className="flex flex-wrap gap-2">
          {canReport ? (
            <Button
              type="button"
              variant="secondary"
              size={big ? "lg" : "md"}
              className={cn(big && "h-14")}
              aria-label={`Report issue on ${sledName}`}
              onClick={() => show({ kind: "report" })}
            >
              <AlertTriangle aria-hidden className="size-4" />
              Report issue
            </Button>
          ) : null}
        </div>
      ) : null}

      {variant === "page" && resolved.length ? (
        <div className="mt-4">
          <button
            type="button"
            className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-foreground"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((s) => !s)}
          >
            <ChevronDown aria-hidden className={cn("size-4 transition-transform", showHistory && "rotate-180")} />
            Resolved issues ({resolved.length})
          </button>
          {showHistory ? (
            <ul className="mt-3 space-y-2" data-testid="resolved-issues">
              {resolved.map((issue) => (
                <IssueRow key={issue.id} issue={issue} big={big} onOpen={() => show({ kind: "detail", id: issue.id })} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <Sheet open={sheet?.kind === "report"} onClose={close} title="Report issue" description={sledName}>
        {sheet?.kind === "report" ? <IssueForm key={session} {...props} onDone={close} /> : null}
      </Sheet>

      <Sheet open={sheet?.kind === "edit" && Boolean(current)} onClose={close} title="Edit issue" description={sledName}>
        {sheet?.kind === "edit" && current ? (
          <IssueForm key={session} {...props} issue={current} onDone={() => show({ kind: "detail", id: current.id })} />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "resolve" && Boolean(current)} onClose={close} title="Resolve issue" description={current?.title}>
        {sheet?.kind === "resolve" && current ? (
          <ResolveForm key={session} sledId={sledId} issue={current} onDone={() => show({ kind: "detail", id: current.id })} />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "detail" && Boolean(current)} onClose={close} title={current?.title ?? "Issue"} description={sledName}>
        {sheet?.kind === "detail" && current ? (
          <IssueDetail
            key={`${current.id}-${current.version}`}
            sledId={sledId}
            issue={current}
            role={role}
            userId={userId}
            onEdit={() => show({ kind: "edit", id: current.id })}
            onResolve={() => show({ kind: "resolve", id: current.id })}
            onClosed={close}
          />
        ) : null}
      </Sheet>
    </div>
  );
}


function IssueRow({ issue, big, onOpen }: { issue: Issue; big: boolean; onOpen: () => void }) {
  const thumb = issue.photos[0]?.url;
  return (
    <li data-testid="issue-row" data-priority={issue.priority} data-status={issue.status}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`View issue ${issue.title}`}
        className={cn(
          "flex w-full min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-background/40 p-3 text-left hover:border-white/25",
          big && "min-h-16 p-4",
        )}
      >
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <PriorityBadge priority={issue.priority} />
            <span className={"min-w-0 card-title"} data-testid="issue-title">
              {issue.title}
            </span>
          </span>
          <span className={"mt-0.5 block card-detail text-muted"}>
            {issueDetailLine(issue)}
          </span>
        </span>
      </button>
    </li>
  );
}

function abilities(role: SledRole, issue: Issue, userId: string) {
  const can = serviceCapabilities(role, issue.createdBy, userId);
  return { canEdit: can.canEdit, canDelete: can.canDelete };
}

function IssueDetail({
  sledId,
  issue,
  role,
  userId,
  onEdit,
  onResolve,
  onClosed,
}: {
  sledId: string;
  issue: Issue;
  role: SledRole;
  userId: string;
  onEdit: () => void;
  onResolve: () => void;
  onClosed: () => void;
}) {
  const { canEdit, canDelete } = abilities(role, issue, userId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<IssueActionState>, after?: () => void) => {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (result.error) setError(result.error);
    else after?.();
  };

  return (
    <div className="space-y-5" data-testid="issue-detail" data-status={issue.status}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge priority={issue.priority} />
        <span className={cn("text-sm font-semibold", issue.status === "open" ? "text-amber-200" : "text-emerald-300")}>
          {issue.status === "open" ? "Open" : "Resolved"}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-[0.15em] text-muted">Reported</dt>
          <dd>{formatDate(issue.reportedOn)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.15em] text-muted">Mileage</dt>
          <dd>{issue.odometer != null ? formatMiles(issue.odometer) : "Not recorded"}</dd>
        </div>
      </dl>
      {issue.description ? <p className="whitespace-pre-line break-words text-foreground/90">{issue.description}</p> : null}
      {issue.photos.length ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="issue-photos">
          {issue.photos.map((photo, n) => (
            <li key={photo.id} className="relative">
              {photo.url ? (
                <a href={photo.url} target="_blank" rel="noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={`Photo ${n + 1} of ${issue.title}`} className="aspect-square w-full rounded-lg object-cover" />
                </a>
              ) : (
                <div className="grid aspect-square place-items-center rounded-lg bg-white/5 text-xs text-muted">Photo unavailable</div>
              )}
              {canDelete ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Remove this photo? It can be restored from Recently Deleted for 30 days."))
                      void run(() => removeIssuePhoto(photo.id, photo.version));
                  }}
                  aria-label={`Remove photo ${n + 1}`}
                  className="absolute right-1 top-1 grid size-9 place-items-center rounded-full bg-black/70 text-foreground hover:bg-black"
                >
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {issue.status === "resolved" ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm" data-testid="issue-resolution">
          <p className="font-semibold text-emerald-200">Resolved {formatDate(issue.resolvedOn)}</p>
          {issue.resolvedEntry ? (
            <p className="mt-1">
              <Wrench aria-hidden className="mr-1 inline size-4" />
              {issue.resolvedEntry.deleted ? (
                "By a service record that was later deleted."
              ) : (
                <>
                  By service:{" "}
                  <Link href={`/garage/${sledId}#service-history`} className="font-semibold underline underline-offset-4">
                    {issue.resolvedEntry.title}
                  </Link>{" "}
                  ({formatDate(issue.resolvedEntry.performedOn)})
                </>
              )}
            </p>
          ) : null}
          {issue.resolutionNotes ? <p className="mt-2 whitespace-pre-line break-words text-foreground/90">{issue.resolutionNotes}</p> : null}
        </div>
      ) : null}

      <PartsNeeded issue={issue} role={role} userId={userId} />

      {canEdit || canDelete ? (
        <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
          {canEdit && issue.status === "open" ? (
            <Button type="button" size="lg" onClick={onResolve} disabled={busy}>
              <CheckCircle2 aria-hidden className="size-4" />
              Resolve
            </Button>
          ) : null}
          {canEdit && issue.status === "resolved" ? (
            <Button type="button" variant="secondary" size="lg" disabled={busy} onClick={() => void run(() => reopenIssue(issue.id, issue.version))}>
              <RotateCcw aria-hidden className="size-4" />
              Reopen
            </Button>
          ) : null}
          {canEdit ? (
            <Button type="button" variant="secondary" size="lg" onClick={onEdit} disabled={busy}>
              <Pencil aria-hidden className="size-4" />
              Edit
            </Button>
          ) : null}
          {canDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Delete “${issue.title}”? It can be restored from Recently Deleted for 30 days.`))
                  void run(() => deleteIssue(issue.id, issue.version), onClosed);
              }}
            >
              <Trash2 aria-hidden className="size-4" />
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PriorityChoice({ value, onChange, error }: { value: IssuePriority; onChange: (p: IssuePriority) => void; error?: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-foreground/90">Priority</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[...PRIORITIES].reverse().map((p) => (
          <label
            key={p}
            className={cn(
              "flex h-12 cursor-pointer items-center justify-center rounded-lg text-sm font-bold uppercase tracking-wide ring-1 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
              value === p ? PRIORITY_STYLE[p] + " ring-2" : "bg-white/5 text-muted ring-white/10",
            )}
          >
            <input type="radio" name="priority" value={p} checked={value === p} onChange={() => onChange(p)} className="sr-only" />
            {PRIORITY_LABEL[p]}
          </label>
        ))}
      </div>
      {error ? <p className="mt-1 text-sm text-accent-hot">{error}</p> : null}
    </fieldset>
  );
}

/** Report a new issue, or edit one (photos are added after the issue is saved). */
function IssueForm({
  sledId,
  issue,
  currentOdometer,
  onDone,
}: Props & { issue?: Issue; onDone: () => void }) {
  const today = useLocalToday();
  const timeZone = useTimeZone();
  const [priority, setPriority] = useState<IssuePriority>(issue?.priority ?? "medium");
  const [files, setFiles] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [moreOpened, setMoreOpened] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const existing = issue?.photos.length ?? 0;
  const room = MAX_ISSUE_PHOTOS - existing;

  const [state, action] = useActionState<IssueActionState, FormData>(async (prev, formData) => {
    setPhotoError(null);
    const result = await saveIssue(prev, formData);
    if (!result.ok || !result.issueId) return result;
    // The issue is saved; now its new photos, one by one.
    for (const [n, file] of files.entries()) {
      try {
        const path = await uploadIssuePhoto(sledId, result.issueId, file);
        const added = await addIssuePhoto(sledId, result.issueId, path, existing + n);
        if (added.error) throw new PhotoError(added.error);
      } catch (error) {
        setPhotoError(
          `The issue was saved, but ${error instanceof PhotoError ? error.message.replace(/^A photo/, "a photo") : "a photo couldn't be added"}. You can add photos by editing it.`,
        );
        return { ok: true, issueId: result.issueId, savedAt: Date.now() };
      }
    }
    onDone();
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const v = state.values;

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="sledId" value={sledId} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {issue ? (
        <>
          <input type="hidden" name="issueId" value={issue.id} />
          <input type="hidden" name="version" value={issue.version} />
        </>
      ) : null}
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      {photoError ? <Alert tone="error">{photoError}</Alert> : null}
      <Field label="Title" name="title" maxLength={200} autoComplete="off" defaultValue={v?.title ?? issue?.title ?? ""} error={errors.title?.[0]} placeholder="e.g. Track squeaks at low speed" />
      <PriorityChoice value={priority} onChange={setPriority} error={errors.priority?.[0]} />
      <TextareaField label="Description (optional)" name="description" maxLength={10_000} defaultValue={v?.description ?? issue?.description ?? ""} error={errors.description?.[0]} />
      <Field
        label="Mileage (odometer)"
        name="odometer"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={v?.odometer ?? (issue ? (issue.odometer?.toString() ?? "") : (currentOdometer?.toString() ?? ""))}
        hint={issue ? undefined : "The current reading. Change it if the issue started earlier."}
        error={errors.odometer?.[0]}
      />
      <details
        className="rounded-xl border border-white/10 p-3 text-sm"
        open={moreOpened || Boolean(errors.reportedOn)}
        onToggle={(event) => setMoreOpened(event.currentTarget.open)}
      >
        <summary className="cursor-pointer font-medium">More options</summary>
        <div className="mt-3">
          <Field
            key={today}
            label="Date noticed"
            name="reportedOn"
            type="date"
            required
            max={today || undefined}
            defaultValue={v?.reportedOn || issue?.reportedOn || today}
            error={errors.reportedOn?.[0]}
          />
        </div>
      </details>
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground/90">Photos (optional)</p>
        {room > 0 ? (
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Add photos"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                setFiles((current) => [...current, ...picked].slice(0, room));
                event.target.value = "";
              }}
            />
            <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()} disabled={files.length >= room}>
              <Camera aria-hidden className="size-4" />
              Add photos
            </Button>
            <p className="text-sm text-muted">
              Up to {MAX_ISSUE_PHOTOS} per issue{existing ? ` (${existing} already added)` : ""}.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">This issue already has {MAX_ISSUE_PHOTOS} photos.</p>
        )}
        {files.length ? (
          <ul className="flex flex-wrap gap-2" data-testid="new-issue-photos">
            {files.map((file, n) => (
              <PendingPhoto key={`${file.name}-${n}`} file={file} onRemove={() => setFiles((list) => list.filter((_, i) => i !== n))} />
            ))}
          </ul>
        ) : null}
      </div>
      <FormActions>
        <SubmitButton pendingText="Saving…">{issue ? "Save changes" : "Save issue"}</SubmitButton>
      </FormActions>
    </form>
  );
}

function PendingPhoto({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    const timer = window.setTimeout(() => setUrl(objectUrl), 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);
  return (
    <li className="relative">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={file.name} className="size-20 rounded-lg object-cover" />
      ) : (
        <div className="size-20 rounded-lg bg-white/5" />
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Don't add ${file.name}`}
        className="absolute -right-1 -top-1 grid size-8 place-items-center rounded-full bg-black/80 text-foreground"
      >
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}

/** Resolve manually (with optional notes) or by linking a completed service record. */
function ResolveForm({ sledId, issue, onDone }: { sledId: string; issue: Issue; onDone: () => void }) {
  const today = useLocalToday();
  const timeZone = useTimeZone();
  const [how, setHow] = useState<"manual" | "service">("manual");
  const [services, setServices] = useState<ServiceOption[] | null>(null);
  const [entryId, setEntryId] = useState("");
  const [resolvedOn, setResolvedOn] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadResolvableServices(sledId)
      .then((list) => live && setServices(list))
      .catch(() => live && setServices([]));
    return () => {
      live = false;
    };
  }, [sledId]);
  const key = useRef<string | null>(null);
  const [state, action] = useActionState<IssueActionState, FormData>(async (prev, formData) => {
    key.current ??= randomUuid();
    formData.set("idempotencyKey", key.current);
    const result = await resolveIssue(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const date = resolvedOn ?? today;
  // Optional: deduct the parts used from the owner's inventory (Stage 2).
  const { data: parts } = useIssueParts(issue.id);

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="issueId" value={issue.id} />
      <input type="hidden" name="version" value={issue.version} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {state.error && !state.fieldErrors ? <Alert tone="error">{state.error}</Alert> : null}
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium text-foreground/90">How was it resolved?</legend>
        {(
          [
            ["manual", "Fixed or checked (add notes if you like)"],
            ["service", "Fixed by a service record"],
          ] as const
        ).map(([value, text]) => (
          <label key={value} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-white/10 px-3 has-[:checked]:border-accent">
            <input type="radio" name="how" value={value} checked={how === value} onChange={() => setHow(value)} className="size-5 accent-[var(--color-accent)]" />
            <span className="text-sm font-medium">{text}</span>
          </label>
        ))}
      </fieldset>
      {how === "service" ? (
        services === null ? (
          <p className="text-sm text-muted">Loading service records…</p>
        ) : services.length ? (
          <SelectField
            label="Service record"
            name="entryId"
            value={entryId}
            error={errors.entryId?.[0]}
            hint="Completed service records on this snowmobile. Nothing is copied: the issue links to it."
            onChange={(event) => {
              setEntryId(event.target.value);
              const picked = services.find((s) => s.id === event.target.value);
              if (picked) setResolvedOn(picked.performedOn > issue.reportedOn ? picked.performedOn : null);
            }}
          >
            <option value="">Choose a service record…</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {formatDate(s.performedOn)} · {s.title}
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="text-sm text-muted" data-testid="no-services">
            There are no completed service records on this snowmobile yet. Log the service first, or resolve it manually.
          </p>
        )
      ) : null}
      <Field
        key={`${today}-${date}`}
        label="Resolved on"
        name="resolvedOn"
        type="date"
        required
        min={issue.reportedOn}
        max={today || undefined}
        defaultValue={state.values?.resolvedOn || date}
        error={errors.resolvedOn?.[0]}
      />
      <TextareaField label="Notes (optional)" name="notes" maxLength={10_000} defaultValue={state.values?.notes ?? ""} error={errors.notes?.[0]} />
      {parts?.owner && parts.lines.some((l) => l.availability?.sources.length) ? (
        how === "manual" ? (
          <ResolveDeductions lines={parts.lines} />
        ) : (
          <p className="text-sm text-muted" data-testid="deductions-by-service">
            Parts used on the linked service record are deducted by that record, so nothing is deducted here.
          </p>
        )
      ) : null}
      <FormActions>
        <SubmitButton pendingText="Saving…">Mark resolved</SubmitButton>
      </FormActions>
    </form>
  );
}

/**
 * "Deduct parts used" when resolving manually (owner, optional): each needed
 * part that is in stock can be deducted from one place, in the same
 * transaction as the resolve. Nothing is deducted unless ticked.
 */
function ResolveDeductions({ lines }: { lines: NeededPart[] }) {
  const usable = lines.filter((l) => l.availability?.sources.some((s) => s.quantity > 0));
  const [rows, setRows] = useState(() =>
    usable.map((l) => {
      const source = defaultSource(l);
      return {
        line: l,
        on: false,
        source: source ? `${source.partId}|${source.locationId}` : "",
        quantity: String(source ? Math.min(l.quantity, source.quantity) : l.quantity),
      };
    }),
  );
  const chosen = rows.flatMap((r) => {
    if (!r.on) return [];
    const [partId, locationId] = r.source.split("|");
    const quantity = Number(r.quantity.replace(/,/g, ""));
    return partId ? [{ partId, locationId: locationId || undefined, quantity }] : [];
  });
  const update = (lineId: string, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r) => (r.line.id === lineId ? { ...r, ...patch } : r)));

  return (
    <fieldset className="space-y-3" data-testid="resolve-deductions">
      <legend className="mb-1 text-sm font-medium text-foreground/90">Deduct parts used (optional)</legend>
      <p className="text-sm text-muted">Tick the parts you used to take them out of your inventory when you save. Nothing is deducted otherwise.</p>
      <input type="hidden" name="deductions" value={JSON.stringify(chosen)} />
      {rows.map((r) => {
        const sources = (r.line.availability?.sources ?? []).filter((s) => s.quantity > 0);
        const picked = sources.find((s) => `${s.partId}|${s.locationId}` === r.source);
        const qty = Number(r.quantity.replace(/,/g, ""));
        const tooMany = r.on && picked && Number.isFinite(qty) && qty > picked.quantity;
        return (
          <div key={r.line.id} className={cn("space-y-2 rounded-xl border p-3", r.on ? "border-accent/60" : "border-white/10")} data-testid="resolve-deduction">
            <CheckboxField
              label={`Deduct ${r.line.name}`}
              name={`deduct-${r.line.id}`}
              checked={r.on}
              onChange={(e) => update(r.line.id, { on: e.target.checked })}
            />
            {r.on ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                <SelectField label="Take from" name={`source-${r.line.id}`} value={r.source} onChange={(e) => update(r.line.id, { source: e.target.value })}>
                  {sources.map((s) => (
                    <option key={`${s.partId}|${s.locationId}`} value={`${s.partId}|${s.locationId}`}>
                      {s.name}
                      {s.condition ? ` (${conditionLabel(s.condition)})` : ""} · {s.location} · {formatQuantity(s.quantity)} on hand
                    </option>
                  ))}
                </SelectField>
                <Field
                  label="Quantity"
                  name={`quantity-${r.line.id}`}
                  inputMode="decimal"
                  value={r.quantity}
                  onChange={(e) => update(r.line.id, { quantity: e.target.value })}
                  error={tooMany ? `Only ${formatQuantity(picked.quantity)} there.` : !Number.isFinite(qty) || qty <= 0 ? "Enter a quantity." : undefined}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}
