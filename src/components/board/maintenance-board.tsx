"use client";

import { Check, CheckSquare, ClipboardList, ListChecks, PackagePlus, Plus, Settings2, Square } from "lucide-react";
import Link from "next/link";
import { useActionState, useLayoutEffect, useState } from "react";

import { addToBoard, removeFromBoard, saveSchedule, type BoardActionState } from "@/app/garage/board-actions";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, SelectField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { STATUS_LABEL, STATUS_TONE, lastDoneLine, scheduleSummary, statusLine } from "@/lib/board/describe";
import { checksDue, itemState, itemTone, quickCheckItems, tracksInspection, type CheckItem } from "@/lib/board/tracking";
import type { BoardRow } from "@/lib/board/types";
import type { PackageLink } from "@/lib/packages/queries";
import { isConfigured, rowFromTemplate, templateSummary, type TemplateSettings } from "@/lib/packages/settings";
import { useTimeZone } from "@/lib/sleds/use-local-today";

import { hasSimilar, SimilarHint } from "@/components/library/similar-hint";

import { CheckForm } from "./check-form";
import { PackageLinkPanel } from "./package-link";
import { CompleteForm, PackageForm, TONE_BAR, TONE_TEXT, type CompletionContext, type TaskRef } from "./complete-form";
import { ScheduleFields } from "./schedule-fields";
import { Sheet } from "./sheet";
import { TrackingButtons, TrackingLines } from "./tracking-card";
import { useRefreshOnReturn } from "./use-refresh-on-return";

type Props = CompletionContext & {
  rows: BoardRow[];
  canManage: boolean;
  canComplete: boolean;
  /** Owners can apply and synchronize packages (Migration 19). */
  isOwner?: boolean;
  /** Each board item's package source and sync state, by plan id. */
  packageLinks?: Record<string, PackageLink>;
  /** Shared notes of library tasks (Item 7g), by task id. */
  taskNotes?: Record<string, string>;
  /** Owner: their library tasks' defaults, by task id (Migration 24), used to fill in Add to board. */
  taskDefaults?: Record<string, TemplateSettings>;
  /** Owner: their task defaults (built-in Library package), to add many tasks in one step. */
  libraryPackageId?: string | null;
};

type OpenSheet =
  | { kind: "done"; tasks: TaskRef[]; title?: string; choose?: boolean; replaced?: boolean }
  | { kind: "check"; items: CheckItem[]; single?: string }
  | { kind: "schedule"; row: BoardRow }
  | { kind: "add" }
  | { kind: "package" }
  | { kind: "addPackage" }
  | null;

export function MaintenanceBoard(props: Props) {
  const { rows, canManage, canComplete, packages, isOwner, packageLinks = {}, libraryPackageId = null, taskNotes = {} } = props;
  const libraryApply = isOwner && libraryPackageId ? `/garage/library/packages/${libraryPackageId}/apply?sled=${props.sledId}&from=board` : null;
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [session, setSession] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  const open = (next: OpenSheet) => {
    setSession((n) => n + 1);
    setSheet(next);
  };
  const close = () => setSheet(null);
  // Next.js keeps a page hidden (not unmounted) after navigating away; close
  // any open sheet then, so it isn't still open on return.
  useLayoutEffect(() => () => setSheet(null), []);
  useRefreshOnReturn();
  const toggle = (planId: string) =>
    setSelected((ids) => (ids.includes(planId) ? ids.filter((i) => i !== planId) : [...ids, planId]));
  const selectedRows = rows.filter((r) => selected.includes(r.planId));
  const due = checksDue(rows);

  return (
    <section className="mt-8" aria-labelledby="board-heading" data-testid="maintenance-board">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="board-heading" className="font-display text-3xl font-extrabold uppercase italic tracking-tight">
          Maintenance board
        </h2>
        <div className="flex flex-wrap gap-2">
          {canComplete && due && !selecting ? (
            <Button type="button" onClick={() => open({ kind: "check", items: quickCheckItems(rows) })}>
              <ClipboardList aria-hidden className="size-4" />
              Quick Check ({due})
            </Button>
          ) : null}
          {canComplete && rows.length ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setSelecting((s) => !s);
                setSelected([]);
              }}
            >
              <ListChecks aria-hidden className="size-4" />
              {selecting ? "Cancel" : "Select"}
            </Button>
          ) : null}
          {canComplete && packages.length && !selecting ? (
            <Button type="button" variant="secondary" onClick={() => open({ kind: "package" })}>
              Complete package
            </Button>
          ) : null}
          {isOwner && (packages.length || libraryApply) && !selecting ? (
            <Button type="button" variant="secondary" onClick={() => open({ kind: "addPackage" })}>
              <PackagePlus aria-hidden className="size-4" />
              Add tasks or package
            </Button>
          ) : null}
          {canManage && !selecting ? (
            <Button type="button" variant="secondary" onClick={() => open({ kind: "add" })}>
              <Plus aria-hidden className="size-4" />
              Add to board
            </Button>
          ) : null}
        </div>
      </div>

      {rows.length ? (
        <ul className="mt-4 space-y-2" data-testid="board-rows">
          {rows.map((row) => {
            const tracked = tracksInspection(row);
            const tone = tracked ? itemTone(row) : STATUS_TONE[row.status];
            const isSelected = selected.includes(row.planId);
            return (
              <li
                key={row.planId}
                data-testid="board-row"
                data-status={tracked ? itemState(row) : row.status}
                data-tracks={row.tracking?.tracks ?? "replacement"}
                className={cn(
                  "flex items-stretch overflow-hidden rounded-2xl border bg-surface/70",
                  isSelected ? "border-accent" : "border-white/10",
                )}
              >
                <span aria-hidden className={cn("w-1.5 shrink-0", TONE_BAR[tone])} />
                <div className={cn("flex min-w-0 flex-1 items-center gap-3 p-3 sm:p-4", tracked && "flex-wrap md:flex-nowrap")}>
                  {/* Select / Done (n) marks replacement-only items done; checks use Quick Check. */}
                  {selecting && !tracked ? (
                    <button
                      type="button"
                      onClick={() => toggle(row.planId)}
                      aria-pressed={isSelected}
                      aria-label={`Select ${row.taskName}`}
                      className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {isSelected ? <CheckSquare aria-hidden className="size-6 text-accent" /> : <Square aria-hidden className="size-6" />}
                    </button>
                  ) : selecting ? (
                    <span aria-hidden className="w-11 shrink-0" />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="card-title">{row.taskName}</span>
                      {tracked ? null : <span className="sr-only">{STATUS_LABEL[row.status]}:</span>}
                    </p>
                    {tracked ? (
                      <TrackingLines row={row} showSchedule />
                    ) : (
                      <>
                        <p className={cn("card-detail font-semibold", TONE_TEXT[tone])} data-testid="board-status">
                          {statusLine(row)}
                        </p>
                        <p className="card-detail text-muted" data-testid="board-last-done">
                          {lastDoneLine(row)}
                        </p>
                        <p className="card-detail text-muted">{scheduleSummary(row)}</p>
                      </>
                    )}
                  </div>
                  {!selecting ? (
                    <div className={cn("flex shrink-0 items-center gap-1", tracked && "w-full md:w-auto")}>
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => open({ kind: "schedule", row })}
                          className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent"
                          aria-label={`Schedule for ${row.taskName}`}
                        >
                          <Settings2 aria-hidden className="size-5" />
                        </button>
                      ) : null}
                      {canComplete && tracked ? (
                        <TrackingButtons
                          row={row}
                          className="flex-1 md:flex-initial"
                          onChecked={() =>
                            open({ kind: "check", single: row.taskName, items: [{ taskId: row.taskId, name: row.taskName, due: true, status: row.tracking.inspectStatus ?? "good" }] })
                          }
                          onReplaced={() => open({ kind: "done", replaced: true, tasks: [{ taskId: row.taskId, name: row.taskName }] })}
                        />
                      ) : canComplete ? (
                        <Button
                          type="button"
                          className="h-11 px-4"
                          aria-label={`Mark ${row.taskName} done`}
                          onClick={() => open({ kind: "done", tasks: [{ taskId: row.taskId, name: row.taskName }] })}
                        >
                          <Check aria-hidden className="size-4" />
                          Done
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-4 rounded-2xl border border-dashed border-white/15 bg-surface/40 px-5 py-8 text-center">
          <p className="font-semibold">Nothing on the board yet</p>
          <p className="mt-1 text-sm text-muted">
            {canManage
              ? "Add the maintenance you want to keep track of, like oil, belts or a preseason check."
              : "The owner hasn't added any maintenance to track yet."}
          </p>
          {libraryApply ? (
            <Link
              href={libraryApply}
              className={buttonClasses("primary", "md", "mt-4 mr-2")}
              data-testid="add-from-library"
            >
              <PackagePlus aria-hidden className="size-4" />
              Add tasks from your library
            </Link>
          ) : null}
          {canManage ? (
            <Button type="button" className="mt-4" variant={libraryApply ? "secondary" : "primary"} onClick={() => open({ kind: "add" })}>
              <Plus aria-hidden className="size-4" />
              Add to board
            </Button>
          ) : null}
        </div>
      )}

      {selecting ? (
        <div className="sticky bottom-20 z-10 mt-3 flex justify-end lg:bottom-4">
          <Button
            type="button"
            size="lg"
            disabled={!selectedRows.length}
            onClick={() =>
              open({ kind: "done", tasks: selectedRows.map((r) => ({ taskId: r.taskId, name: r.taskName })) })
            }
          >
            <Check aria-hidden className="size-4" />
            Done ({selectedRows.length})
          </Button>
        </div>
      ) : null}

      <Sheet
        open={sheet?.kind === "done"}
        onClose={close}
        title={sheet?.kind === "done" && sheet.tasks.length === 1 ? sheet.tasks[0].name : "Mark done"}
        description={
          sheet?.kind === "done" && sheet.replaced
            ? "Replaced: saves a service record and resets both schedules."
            : "Saves a service record and updates the board."
        }
      >
        {sheet?.kind === "done" ? (
          <CompleteForm
            key={session}
            {...props}
            tasks={sheet.tasks}
            title={sheet.title}
            onDone={() => {
              close();
              setSelecting(false);
              setSelected([]);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet
        open={sheet?.kind === "check"}
        onClose={close}
        title={sheet?.kind === "check" && sheet.single ? sheet.single : "Quick Check"}
        description={
          sheet?.kind === "check" && sheet.single
            ? "Checked: saves an inspection record and resets the check schedule."
            : "Saves one inspection record for everything you check."
        }
      >
        {sheet?.kind === "check" ? (
          <CheckForm
            key={session}
            sledId={props.sledId}
            readings={props.readings}
            current={props.current}
            items={sheet.items}
            single={Boolean(sheet.single)}
            onDone={close}
          />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "package"} onClose={close} title="Complete package" description="Tick what you did.">
        {sheet?.kind === "package" ? <PackageForm key={session} {...props} onDone={close} /> : null}
      </Sheet>

      <Sheet open={sheet?.kind === "schedule"} onClose={close} title={sheet?.kind === "schedule" ? sheet.row.taskName : "Schedule"}>
        {sheet?.kind === "schedule" ? (
          <>
            {taskNotes[sheet.row.taskId] ? (
              <div className="mb-4 rounded-xl border border-white/10 bg-black/20 p-3 text-sm" data-testid="board-task-notes">
                <p className="font-semibold">Task notes</p>
                <p className="mt-1 whitespace-pre-line break-words text-foreground/80">{taskNotes[sheet.row.taskId]}</p>
              </div>
            ) : null}
            {packageLinks[sheet.row.planId] ? <PackageLinkPanel sledId={props.sledId} link={packageLinks[sheet.row.planId]} planId={sheet.row.planId} onNavigate={close} /> : null}
            <ScheduleForm key={session} sledId={props.sledId} row={sheet.row} current={props.current} onDone={close} />
          </>
        ) : null}
      </Sheet>

      <Sheet
        open={sheet?.kind === "addPackage"}
        onClose={close}
        title="Add tasks or package"
        description="Add many tasks at once, with their settings. You choose the tasks and starting points, and review everything before it's added."
      >
        {sheet?.kind === "addPackage" ? (
          <ul className="divide-y divide-white/10 rounded-xl border border-white/10" data-testid="add-package-list">
            {libraryApply ? (
              <li>
                <Link href={libraryApply} onClick={close} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-white/5">
                  <span>
                    <span className="card-title block">All your tasks</span>
                    <span className="block text-sm text-muted">With their task defaults</span>
                  </span>
                </Link>
              </li>
            ) : null}
            {packages.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/garage/library/packages/${p.id}/apply?sled=${props.sledId}&from=board`}
                  onClick={close}
                  className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-white/5"
                >
                  <span className="card-title">{p.name}</span>
                  <span className="text-sm text-muted">
                    {p.items.length} {p.items.length === 1 ? "task" : "tasks"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "add"} onClose={close} title="Add to board">
        {sheet?.kind === "add" ? <AddForm key={session} {...props} onDone={close} /> : null}
      </Sheet>
    </section>
  );
}

function ScheduleForm({ sledId, row, current, onDone }: { sledId: string; row: BoardRow; current: CompletionContext["current"]; onDone: () => void }) {
  const timeZone = useTimeZone();
  const [state, action] = useActionState<BoardActionState, FormData>(async (prev, formData) => {
    const result = await saveSchedule(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  const [removeState, removeAction, removing] = useActionState<BoardActionState, FormData>(async (prev, formData) => {
    const result = await removeFromBoard(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-5" noValidate key={state.values ? JSON.stringify(state.values) : "form"}>
        <input type="hidden" name="sledId" value={sledId} />
        <input type="hidden" name="planId" value={row.planId} />
        <input type="hidden" name="version" value={row.version} />
        <input type="hidden" name="timeZone" value={timeZone} />
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}
        <ScheduleFields row={row} state={state} current={current} />
        <SubmitButton pendingText="Saving…">Save schedule</SubmitButton>
      </form>
      <form
        action={removeAction}
        onSubmit={(event) => {
          if (!window.confirm(`Remove “${row.taskName}” from the board? Its service history is kept.`)) event.preventDefault();
        }}
      >
        <input type="hidden" name="sledId" value={sledId} />
        <input type="hidden" name="planId" value={row.planId} />
        <input type="hidden" name="version" value={row.version} />
        {removeState.error ? <p className="mb-2 text-sm text-accent-hot">{removeState.error}</p> : null}
        <Button type="submit" variant="ghost" className="w-full" disabled={removing}>
          Remove from board
        </Button>
      </form>
    </div>
  );
}

function AddForm({ sledId, rows, taskOptions, current, taskDefaults = {}, onDone }: Props & { onDone: () => void }) {
  const timeZone = useTimeZone();
  const onBoard = new Set(rows.map((r) => r.taskId));
  const available = taskOptions.filter((o) => !onBoard.has(o.id));
  const [state, action] = useActionState<BoardActionState, FormData>(async (prev, formData) => {
    const result = await addToBoard(prev, formData);
    if (result.ok) onDone();
    return result;
  }, {});
  const errors = state.fieldErrors ?? {};
  const [taskId, setTaskId] = useState(state.values?.taskId ?? "");
  const [newName, setNewName] = useState(state.values?.newTaskName ?? "");
  // The chosen task's defaults (Migration 24) fill in the schedule; added
  // unchanged, the item is linked to them so later changes can be synchronized.
  const defaults = taskId && !newName.trim() ? taskDefaults[taskId] : undefined;
  const prefill = defaults && isConfigured(defaults) && !state.values ? defaults : null;
  const existing = taskOptions.map((o) => ({
    id: o.id,
    name: o.name,
    summary: onBoard.has(o.id) ? "Already on this board" : taskDefaults[o.id] && isConfigured(taskDefaults[o.id]) ? templateSummary(taskDefaults[o.id]) : null,
  }));

  return (
    <form action={action} className="space-y-5" noValidate key={state.values ? JSON.stringify(state.values) : "form"}>
      <input type="hidden" name="sledId" value={sledId} />
      <input type="hidden" name="timeZone" value={timeZone} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {available.length ? (
        <SelectField label="Task" name="taskId" value={taskId} onChange={(e) => setTaskId(e.target.value)} error={errors.taskId?.[0]}>
          <option value="">Choose a task, or type a new one below…</option>
          {available.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.scope === "sled" ? " (this snowmobile)" : ""}
            </option>
          ))}
        </SelectField>
      ) : null}
      <Field
        label="New task"
        name="newTaskName"
        maxLength={120}
        placeholder="e.g. Change chaincase oil"
        value={newName}
        onChange={(e) => setNewName(e.target.value)}
        autoComplete="off"
        error={errors.newTaskName?.[0] ?? (available.length ? undefined : errors.taskId?.[0])}
      />
      <SimilarHint
        name={newName}
        existing={existing}
        onUse={(task) => {
          setNewName("");
          if (!onBoard.has(task.id)) setTaskId(task.id);
        }}
      />
      {prefill ? (
        <p className="rounded-xl bg-black/20 p-3 text-sm" data-testid="defaults-prefilled">
          Filled in from this task&apos;s defaults. Keep them unchanged to link it to your task defaults, so later changes can be synchronized.
        </p>
      ) : null}
      <ScheduleFields key={prefill ? taskId : "blank"} row={prefill ? rowFromTemplate(prefill) : undefined} state={state} current={current} />
      <SubmitButton pendingText="Adding…">{newName.trim() && hasSimilar(newName, existing) ? "Create anyway and add" : "Add to board"}</SubmitButton>
    </form>
  );
}
