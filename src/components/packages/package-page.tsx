"use client";

import { ArrowDown, ArrowUp, CheckSquare, ClipboardCopy, Copy, ListChecks, Play, RefreshCw, Settings2, Square, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";

import { addPackageTask, movePackageTask, removePackageTask } from "@/app/garage/library/actions";
import {
  boardItemsForCopy,
  copyBoardToPackage,
  duplicatePackage,
  savePackageSettings,
  type BoardItemForCopy,
  type PackageActionState,
} from "@/app/garage/library/package-actions";
import { ScheduleFields } from "@/components/board/schedule-fields";
import { Sheet } from "@/components/board/sheet";
import { NamedRow } from "@/components/service/library";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, SelectField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { OwnedSled, PackageDetail, PackageTask } from "@/lib/packages/queries";
import { EMPTY_TEMPLATE, rowFromTemplate, sameTemplate, templateSummary } from "@/lib/packages/settings";
import type { LibraryTask } from "@/lib/service/queries";

const iconButton =
  "grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-foreground disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-accent";
const NO_METERS = { odometer: null, engineHours: null };

type OpenSheet = { kind: "edit"; tasks: PackageTask[] } | { kind: "copy" } | { kind: "duplicate" } | null;

/**
 * A package's set-up (Migration 19): its tasks in order, each with the same
 * schedule settings as a Maintenance Board item (without starting points),
 * plus edit several at once, copy from a configured board, duplicate, apply
 * and synchronize.
 */
export function PackagePage({
  pkg,
  libraryTasks,
  sleds,
  usage,
  notice,
}: {
  pkg: PackageDetail;
  libraryTasks: LibraryTask[];
  sleds: OwnedSled[];
  usage: { sleds: string[]; outOfDate: number; additions: number };
  notice: string | null;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [session, setSession] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(notice);
  const [addState, addAction, adding] = useActionState(addPackageTask, {});
  const [moveState, moveAction] = useActionState(movePackageTask, {});
  const [removeState, removeAction] = useActionState(removePackageTask, {});
  const error = addState.fieldErrors?.taskId?.[0] ?? addState.error ?? moveState.error ?? removeState.error;
  const available = libraryTasks.filter((t) => !pkg.tasks.some((i) => i.taskId === t.id));
  const selectedTasks = pkg.tasks.filter((t) => selected.includes(t.id));
  const base = `/garage/library/packages/${pkg.id}`;

  const open = (next: OpenSheet) => {
    setSession((n) => n + 1);
    setSheet(next);
  };
  const close = () => setSheet(null);
  const toggle = (id: string) => setSelected((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  return (
    <div className="mt-4 space-y-6" data-testid="package-page">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">Package</p>
        <div className="font-display text-3xl font-extrabold uppercase italic tracking-tight sm:text-4xl">
          <NamedRow id={pkg.id} name={pkg.name} version={pkg.version} kind="package" onDeleted={() => router.replace("/garage/library")} />
        </div>
        <p className="mt-2 text-muted" data-testid="package-usage">
          {pkg.tasks.length} {pkg.tasks.length === 1 ? "task" : "tasks"} · Used on {usage.sleds.length}{" "}
          {usage.sleds.length === 1 ? "snowmobile" : "snowmobiles"}
          {usage.outOfDate ? ` · ${usage.outOfDate} out of date` : ""}
          {usage.sleds.length && usage.additions ? ` · ${usage.additions} new in package` : ""}
        </p>
      </div>

      {message ? (
        <div onClick={() => setMessage(null)}>
          <Alert tone="success">{message}</Alert>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <ButtonLink href={`${base}/apply`} size="lg" className={cn(!pkg.tasks.length && "pointer-events-none opacity-60")} aria-disabled={!pkg.tasks.length}>
          <Play aria-hidden className="size-4" />
          Apply to snowmobiles
        </ButtonLink>
        <ButtonLink
          href={`${base}/sync`}
          size="lg"
          variant="secondary"
          className={cn(!usage.sleds.length && "pointer-events-none opacity-60")}
          aria-disabled={!usage.sleds.length}
        >
          <RefreshCw aria-hidden className="size-4" />
          Synchronize
        </ButtonLink>
        <Button type="button" size="lg" variant="secondary" onClick={() => open({ kind: "copy" })} disabled={!sleds.length}>
          <ClipboardCopy aria-hidden className="size-4" />
          Copy from a board
        </Button>
        <Button type="button" size="lg" variant="secondary" onClick={() => open({ kind: "duplicate" })}>
          <Copy aria-hidden className="size-4" />
          Duplicate
        </Button>
      </div>

      <section aria-labelledby="package-tasks" className="rounded-2xl border border-white/10 bg-surface/70 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="package-tasks" className="font-display text-2xl font-bold uppercase tracking-wide">
            Tasks
          </h2>
          {pkg.tasks.length ? (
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
        </div>
        {selecting ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={() => setSelected(pkg.tasks.map((t) => t.id))}>
              Select all
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSelected([])}>
              Select none
            </Button>
          </div>
        ) : null}

        {pkg.tasks.length ? (
          <ol className="mt-3 divide-y divide-white/10" data-testid="package-tasks">
            {pkg.tasks.map((task, index) => {
              const isSelected = selected.includes(task.id);
              const summary = templateSummary(task.settings);
              return (
                <li key={task.id} className={cn("flex flex-wrap items-center gap-1 py-2", isSelected && "bg-white/5")} data-testid="package-task">
                  {selecting ? (
                    <button
                      type="button"
                      onClick={() => toggle(task.id)}
                      aria-pressed={isSelected}
                      aria-label={`Select ${task.name}`}
                      className={iconButton}
                    >
                      {isSelected ? <CheckSquare aria-hidden className="size-6 text-accent" /> : <Square aria-hidden className="size-6" />}
                    </button>
                  ) : (
                    <span className="w-7 shrink-0 text-center tabular-nums text-muted">{index + 1}.</span>
                  )}
                  <button
                    type="button"
                    className="min-w-[11rem] flex-1 rounded-lg px-1 py-1 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent"
                    onClick={() => (selecting ? toggle(task.id) : open({ kind: "edit", tasks: [task] }))}
                  >
                    <span className="card-title block break-words">{task.name}</span>
                    <span className={cn("card-detail block", summary === "Not scheduled" ? "text-muted" : "text-foreground/80")} data-testid="package-task-summary">
                      {summary}
                    </span>
                  </button>
                  {selecting ? null : (
                    <div className="ml-auto flex items-center">
                      <button type="button" className={iconButton} aria-label={`Settings for ${task.name}`} onClick={() => open({ kind: "edit", tasks: [task] })}>
                        <Settings2 aria-hidden className="size-5" />
                      </button>
                      <div className="flex">
                        {(["up", "down"] as const).map((direction) => (
                          <form key={direction} action={moveAction}>
                            <input type="hidden" name="id" value={task.id} />
                            <input type="hidden" name="packageId" value={pkg.id} />
                            <input type="hidden" name="direction" value={direction} />
                            <button
                              type="submit"
                              className={iconButton}
                              aria-label={`Move ${task.name} ${direction}`}
                              disabled={direction === "up" ? index === 0 : index === pkg.tasks.length - 1}
                            >
                              {direction === "up" ? <ArrowUp aria-hidden className="size-4" /> : <ArrowDown aria-hidden className="size-4" />}
                            </button>
                          </form>
                        ))}
                      </div>
                      <form
                        action={removeAction}
                        onSubmit={(event) => {
                          if (!window.confirm(`Remove “${task.name}” from ${pkg.name}? Boards that already have it keep it.`)) event.preventDefault();
                        }}
                      >
                        <input type="hidden" name="id" value={task.id} />
                        <input type="hidden" name="version" value={task.version} />
                        <button type="submit" className={iconButton} aria-label={`Remove ${task.name} from ${pkg.name}`}>
                          <X aria-hidden className="size-4" />
                        </button>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted">No tasks yet. Add tasks below, or copy them from a configured board.</p>
        )}

        {selecting ? (
          <div className="sticky bottom-20 z-10 mt-3 grid grid-cols-2 gap-2 lg:bottom-4">
            <Button type="button" size="lg" disabled={!selectedTasks.length} onClick={() => open({ kind: "edit", tasks: selectedTasks })}>
              <Settings2 aria-hidden className="size-4" />
              Edit settings ({selectedTasks.length})
            </Button>
            <ButtonLink
              href={`${base}/apply?tasks=${selectedTasks.map((t) => t.id).join(",")}`}
              size="lg"
              variant="secondary"
              className={cn(!selectedTasks.length && "pointer-events-none opacity-60")}
              aria-disabled={!selectedTasks.length}
            >
              <Play aria-hidden className="size-4" />
              Apply ({selectedTasks.length})
            </ButtonLink>
          </div>
        ) : available.length ? (
          <form action={addAction} className="mt-3 flex items-end gap-2" key={addState.savedAt ?? "add"}>
            <input type="hidden" name="packageId" value={pkg.id} />
            <SelectField label={`Add a task to ${pkg.name}`} name="taskId" defaultValue="" className="min-w-0 flex-1">
              <option value="">Choose a task…</option>
              {available.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectField>
            <Button type="submit" variant="secondary" className="h-12" disabled={adding}>
              Add
            </Button>
          </form>
        ) : libraryTasks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Add tasks to your library first.</p>
        ) : null}
        {error ? <p className="mt-2 text-sm text-accent-hot">{error}</p> : null}
      </section>

      <Sheet
        open={sheet?.kind === "edit"}
        onClose={close}
        title={sheet?.kind === "edit" && sheet.tasks.length === 1 ? sheet.tasks[0].name : "Edit settings"}
        description="The same schedule options as the Maintenance Board. Starting points are chosen when you apply the package."
      >
        {sheet?.kind === "edit" ? (
          <SettingsForm
            key={session}
            tasks={sheet.tasks}
            onDone={(text) => {
              close();
              setSelecting(false);
              setSelected([]);
              setMessage(text);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "copy"} onClose={close} title="Copy from a board" description="Copies schedule settings only. Starting points and history stay on the board.">
        {sheet?.kind === "copy" ? (
          <CopyForm
            key={session}
            packageId={pkg.id}
            sleds={sleds}
            onDone={(text) => {
              close();
              setMessage(text);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "duplicate"} onClose={close} title="Duplicate package" description="Copies every task with its settings and order.">
        {sheet?.kind === "duplicate" ? <DuplicateForm key={session} packageId={pkg.id} name={pkg.name} /> : null}
      </Sheet>
    </div>
  );
}

/** One task's settings, or several at once (each selected task gets these settings). */
function SettingsForm({ tasks, onDone }: { tasks: PackageTask[]; onDone: (message: string) => void }) {
  const [state, action] = useActionState<PackageActionState, FormData>(async (prev, formData) => {
    const result = await savePackageSettings(prev, formData);
    if (result.ok) onDone(result.message ?? "Saved.");
    return result;
  }, {});
  const shared = tasks.every((t) => sameTemplate(t.settings, tasks[0].settings)) ? tasks[0].settings : EMPTY_TEMPLATE;
  const several = tasks.length > 1;

  return (
    <form action={action} className="space-y-5" noValidate key={state.values ? JSON.stringify(state.values) : "form"}>
      <input type="hidden" name="items" value={JSON.stringify(tasks.map((t) => ({ id: t.id, version: t.version })))} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {several ? (
        <div className="rounded-xl border border-white/10 p-3 text-sm" data-testid="bulk-tasks">
          <p className="font-semibold">These settings replace the settings of all {tasks.length} tasks:</p>
          <p className="mt-1 text-muted">{tasks.map((t) => t.name).join(", ")}</p>
        </div>
      ) : null}
      <ScheduleFields row={rowFromTemplate(shared)} state={state} current={NO_METERS} template />
      <SubmitButton pendingText="Saving…">{several ? `Save for ${tasks.length} tasks` : "Save settings"}</SubmitButton>
    </form>
  );
}

function CopyForm({ packageId, sleds, onDone }: { packageId: string; sleds: OwnedSled[]; onDone: (message: string) => void }) {
  const [sledId, setSledId] = useState("");
  const [items, setItems] = useState<BoardItemForCopy[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (id: string) => {
    setSledId(id);
    setItems(null);
    setChosen([]);
    setError(null);
    if (!id) return;
    setBusy(true);
    const result = await boardItemsForCopy(id);
    setBusy(false);
    if ("error" in result) setError(result.error);
    else {
      setItems(result.items);
      setChosen(result.items.map((i) => i.planId));
    }
  };

  const copy = async () => {
    setBusy(true);
    const result = await copyBoardToPackage(packageId, sledId, chosen);
    setBusy(false);
    if (result.ok) onDone(result.message ?? "Copied.");
    else setError(result.error ?? "Something went wrong.");
  };

  return (
    <div className="space-y-4">
      <SelectField label="Snowmobile" name="sledId" value={sledId} onChange={(e) => load(e.target.value)}>
        <option value="">Choose a snowmobile…</option>
        {sleds.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </SelectField>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {busy && !items ? <p className="text-sm text-muted">Loading…</p> : null}
      {items ? (
        items.length ? (
          <>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setChosen(items.map((i) => i.planId))}>
                Select all
              </Button>
              <Button type="button" variant="ghost" onClick={() => setChosen([])}>
                Select none
              </Button>
            </div>
            <ul className="divide-y divide-white/10 rounded-xl border border-white/10" data-testid="copy-items">
              {items.map((item) => (
                <li key={item.planId}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-[var(--color-accent)]"
                      checked={chosen.includes(item.planId)}
                      onChange={() => setChosen((ids) => (ids.includes(item.planId) ? ids.filter((i) => i !== item.planId) : [...ids, item.planId]))}
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold">{item.taskName}</span>
                      <span className="block text-sm text-muted">{item.summary}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">Tasks already in the package get these settings; others are added at the end.</p>
            <Button type="button" size="lg" className="w-full" disabled={!chosen.length || busy} onClick={copy}>
              {busy ? "Copying…" : `Copy ${chosen.length} to package`}
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">Nothing on that board yet.</p>
        )
      ) : null}
    </div>
  );
}

function DuplicateForm({ packageId, name }: { packageId: string; name: string }) {
  const [state, action] = useActionState(duplicatePackage, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="packageId" value={packageId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="New package name" name="name" maxLength={120} defaultValue={`${name} (copy)`} error={state.fieldErrors?.name?.[0]} autoFocus />
      <SubmitButton pendingText="Duplicating…">Duplicate</SubmitButton>
    </form>
  );
}
