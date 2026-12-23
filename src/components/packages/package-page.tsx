"use client";

import { ArrowDown, ArrowUp, CheckSquare, ClipboardCopy, Copy, ListChecks, Play, Plus, RefreshCw, Settings2, Square, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";

import { addPackageTask, movePackageTask, removePackageTask } from "@/app/garage/library/actions";
import {
  applyDefaultsToPackageTasks,
  boardItemsForCopy,
  copyBoardToPackage,
  copyPackageToLibrary,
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
import { canCopy, copyStatus, defaultsTag, packageImpact, preselectCopy, type CopyStatus, type ImpactItem } from "@/lib/library/defaults";
import type { OwnedSled, PackageDetail, PackageTask, PackageWithSettings } from "@/lib/packages/queries";
import { EMPTY_TEMPLATE, isConfigured, rowFromTemplate, sameTemplate, templateSummary, type TemplateSettings } from "@/lib/packages/settings";
import type { LibraryTask } from "@/lib/service/queries";

const iconButton =
  "grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-foreground disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-accent";
const NO_METERS = { odometer: null, engineHours: null };

type OpenSheet =
  | { kind: "edit"; tasks: PackageTask[] }
  | { kind: "copy" }
  | { kind: "copyPackage" }
  | { kind: "duplicate" }
  | { kind: "useDefaults"; tasks: PackageTask[] }
  | null;
type Review = NonNullable<PackageActionState["review"]>;
type Notice = { text: string; review?: Review };

/**
 * A package's set-up (Migration 19): its tasks in order, each with the same
 * schedule settings as a Maintenance Board item (without starting points),
 * plus edit several at once, copy from a configured board, duplicate, apply
 * and synchronize.
 *
 * The built-in Library package (Migration 24) uses the same page as "Task
 * defaults": every library task, by name, with its default settings; copy
 * from a board or a package (keeping or replacing existing defaults); add to
 * snowmobiles; synchronize. It can't be renamed, deleted or duplicated, and
 * its tasks are added and removed on the Tasks & packages page.
 */
export function PackagePage({
  pkg,
  libraryTasks,
  sleds,
  usage,
  notice,
  defaults = {},
  packages = [],
  editTaskId = null,
}: {
  pkg: PackageDetail;
  libraryTasks: LibraryTask[];
  sleds: OwnedSled[];
  usage: { sleds: string[]; outOfDate: number; additions: number };
  notice: string | null;
  /** Each library task's defaults, by task id (packages show which items use them). */
  defaults?: Record<string, TemplateSettings>;
  /** The owner's packages with their settings (Task defaults: copy from a package, and which packages follow a change). */
  packages?: PackageWithSettings[];
  /** Task defaults: open this task's settings straight away. */
  editTaskId?: string | null;
}) {
  const library = pkg.isLibrary;
  const router = useRouter();
  const [sheet, setSheet] = useState<OpenSheet>(() => {
    const task = editTaskId ? pkg.tasks.find((t) => t.taskId === editTaskId) : null;
    return task ? { kind: "edit", tasks: [task] } : null;
  });
  const [session, setSession] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState<Notice | null>(notice ? { text: notice } : null);
  const [addState, addAction, adding] = useActionState(addPackageTask, {});
  const [moveState, moveAction] = useActionState(movePackageTask, {});
  const [removeState, removeAction] = useActionState(removePackageTask, {});
  const error = addState.fieldErrors?.taskId?.[0] ?? addState.error ?? moveState.error ?? removeState.error;
  const available = libraryTasks.filter((t) => !pkg.tasks.some((i) => i.taskId === t.id));
  const selectedTasks = pkg.tasks.filter((t) => selected.includes(t.id));
  const base = `/garage/library/packages/${pkg.id}`;
  const configured = pkg.tasks.filter((t) => isConfigured(t.settings)).length;
  const differsFromDefaults = selectedTasks.filter((t) => defaultsTag(t.settings, defaults[t.taskId]) === "own");
  const libraryItems = library
    ? packages.flatMap((p) => p.items.map((i) => ({ packageName: p.name, taskId: i.taskId, taskName: i.name, settings: i.settings })))
    : [];
  const currentDefaults = new Map(pkg.tasks.map((t) => [t.taskId, t.settings]));
  const finish = (next: Notice) => {
    close();
    setSelecting(false);
    setSelected([]);
    setMessage(next);
  };

  const open = (next: OpenSheet) => {
    setSession((n) => n + 1);
    setSheet(next);
  };
  const close = () => setSheet(null);
  const toggle = (id: string) => setSelected((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  return (
    <div className="mt-4 space-y-6" data-testid="package-page">
      <div>
        {library ? (
          <>
            <h1 className="font-display text-3xl font-extrabold uppercase italic tracking-tight sm:text-4xl">Task defaults</h1>
            <p className="mt-2 text-muted">
              Each task&apos;s default maintenance settings, set once. They&apos;re used when you add tasks to a snowmobile, and by packages
              that use them.
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">Package</p>
            <div className="font-display text-3xl font-extrabold uppercase italic tracking-tight sm:text-4xl">
              <NamedRow id={pkg.id} name={pkg.name} version={pkg.version} kind="package" onDeleted={() => router.replace("/garage/library")} />
            </div>
          </>
        )}
        <p className="mt-2 text-muted" data-testid="package-usage">
          {pkg.tasks.length} {pkg.tasks.length === 1 ? "task" : "tasks"}
          {library ? ` · ${configured} with defaults` : ""} · Used on {usage.sleds.length}{" "}
          {usage.sleds.length === 1 ? "snowmobile" : "snowmobiles"}
          {usage.outOfDate ? ` · ${usage.outOfDate} out of date` : ""}
          {usage.sleds.length && usage.additions ? ` · ${usage.additions} new in package` : ""}
        </p>
      </div>

      {message ? <NoticePanel notice={message} onDismiss={() => setMessage(null)} /> : null}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <ButtonLink href={`${base}/apply`} size="lg" className={cn(!pkg.tasks.length && "pointer-events-none opacity-60")} aria-disabled={!pkg.tasks.length}>
          <Play aria-hidden className="size-4" />
          {library ? "Add to snowmobiles" : "Apply to snowmobiles"}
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
        {library ? (
          <Button
            type="button"
            size="lg"
            variant="secondary"
            onClick={() => open({ kind: "copyPackage" })}
            disabled={!packages.some((p) => p.items.length)}
          >
            <Copy aria-hidden className="size-4" />
            Copy from a package
          </Button>
        ) : (
          <Button type="button" size="lg" variant="secondary" onClick={() => open({ kind: "duplicate" })}>
            <Copy aria-hidden className="size-4" />
            Duplicate
          </Button>
        )}
      </div>

      <section aria-labelledby="package-tasks" className="rounded-2xl border border-white/10 bg-surface/70 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="package-tasks" className="font-display text-2xl font-bold uppercase tracking-wide">
            {library ? "Your tasks" : "Tasks"}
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
              Deselect all
            </Button>
          </div>
        ) : null}

        {pkg.tasks.length ? (
          <ol className="mt-3 divide-y divide-white/10" data-testid="package-tasks">
            {pkg.tasks.map((task, index) => {
              const isSelected = selected.includes(task.id);
              const summary = templateSummary(task.settings);
              const tag = library ? null : defaultsTag(task.settings, defaults[task.taskId]);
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
                      {library && !isConfigured(task.settings) ? "No defaults" : summary}
                    </span>
                    {tag ? (
                      <span
                        className={cn("mt-0.5 block text-xs font-semibold uppercase tracking-wide", tag === "own" ? "text-amber-300" : "text-muted")}
                        data-testid="defaults-tag"
                      >
                        {tag === "own" ? "Own settings (differs from task defaults)" : "Uses task defaults"}
                      </span>
                    ) : null}
                  </button>
                  {selecting ? null : library ? (
                    <div className="ml-auto flex items-center">
                      <button type="button" className={iconButton} aria-label={`Defaults for ${task.name}`} onClick={() => open({ kind: "edit", tasks: [task] })}>
                        <Settings2 aria-hidden className="size-5" />
                      </button>
                    </div>
                  ) : (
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
          <p className="mt-3 text-sm text-muted">
            {library ? "No tasks yet. Add your first task on Tasks & packages." : "No tasks yet. Add tasks below, or copy them from a configured board."}
          </p>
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
              {library ? `Add to snowmobiles (${selectedTasks.length})` : `Apply (${selectedTasks.length})`}
            </ButtonLink>
            {differsFromDefaults.length ? (
              <Button type="button" size="lg" variant="secondary" className="col-span-2" onClick={() => open({ kind: "useDefaults", tasks: differsFromDefaults })}>
                <Undo2 aria-hidden className="size-4" />
                Use task defaults ({differsFromDefaults.length})
              </Button>
            ) : null}
          </div>
        ) : library ? (
          <Link href="/garage/library#new-task" className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-accent hover:underline">
            <Plus aria-hidden className="size-4" />
            Add a task on Tasks &amp; packages
          </Link>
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
        title={sheet?.kind === "edit" && sheet.tasks.length === 1 ? sheet.tasks[0].name : library ? "Edit defaults" : "Edit settings"}
        description={
          library
            ? "The same schedule options as the Maintenance Board. Starting points are chosen when you add tasks to a snowmobile."
            : "The same schedule options as the Maintenance Board. Starting points are chosen when you apply the package."
        }
      >
        {sheet?.kind === "edit" ? (
          <SettingsForm
            key={session}
            tasks={sheet.tasks}
            impact={library ? packageImpact(libraryItems, currentDefaults, sheet.tasks.map((t) => t.taskId)) : null}
            onDone={finish}
          />
        ) : null}
      </Sheet>

      <Sheet open={sheet?.kind === "useDefaults"} onClose={close} title="Use task defaults" description="These package tasks get their task defaults. Snowmobile boards change only when you synchronize.">
        {sheet?.kind === "useDefaults" ? <UseDefaultsForm key={session} tasks={sheet.tasks} defaults={defaults} onDone={finish} /> : null}
      </Sheet>

      <Sheet
        open={sheet?.kind === "copyPackage"}
        onClose={close}
        title="Copy from a package"
        description="Copies a package's settings into your task defaults. You choose which existing defaults to replace."
      >
        {sheet?.kind === "copyPackage" ? <CopyFromPackageForm key={session} packages={packages} defaults={currentDefaults} onDone={finish} /> : null}
      </Sheet>

      <Sheet
        open={sheet?.kind === "copy"}
        onClose={close}
        title="Copy from a board"
        description={
          library
            ? "Copies a snowmobile's schedule settings into your task defaults. You choose which existing defaults to replace. Starting points and history stay on the board."
            : "Copies schedule settings only. Starting points and history stay on the board."
        }
      >
        {sheet?.kind === "copy" ? <CopyForm key={session} packageId={pkg.id} sleds={sleds} defaults={library ? currentDefaults : null} onDone={finish} /> : null}
      </Sheet>

      <Sheet open={sheet?.kind === "duplicate"} onClose={close} title="Duplicate package" description="Copies every task with its settings and order.">
        {sheet?.kind === "duplicate" ? <DuplicateForm key={session} packageId={pkg.id} name={pkg.name} /> : null}
      </Sheet>
    </div>
  );
}

/** Package items affected by a change to task defaults, as "Package: task". */
function ImpactList({ testId, title, hint, items, empty }: { testId: string; title: string; hint: string; items: ImpactItem[]; empty?: string }) {
  return (
    <div data-testid={testId}>
      <p className="font-semibold">{title}</p>
      {items.length ? (
        <>
          <p className="text-muted">{hint}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {items.map((i) => (
              <li key={`${i.packageName}\u0000${i.taskName}`}>
                {i.packageName}: {i.taskName}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-muted">{empty}</p>
      )}
    </div>
  );
}

/** One task's settings, or several at once (each selected task gets these settings). */
function SettingsForm({
  tasks,
  impact,
  onDone,
}: {
  tasks: PackageTask[];
  /** Task defaults: package items that follow this change, and items that keep their own settings. */
  impact: { follow: ImpactItem[]; own: ImpactItem[] } | null;
  onDone: (notice: Notice) => void;
}) {
  const [state, action] = useActionState<PackageActionState, FormData>(async (prev, formData) => {
    const result = await savePackageSettings(prev, formData);
    if (result.ok) onDone({ text: result.message ?? "Saved.", review: result.review });
    return result;
  }, {});
  const shared = tasks.every((t) => sameTemplate(t.settings, tasks[0].settings)) ? tasks[0].settings : EMPTY_TEMPLATE;
  const several = tasks.length > 1;

  return (
    <form action={action} className="space-y-5" noValidate key={state.values ? JSON.stringify(state.values) : "form"}>
      <input type="hidden" name="items" value={JSON.stringify(tasks.map((t) => ({ id: t.id, version: t.version, taskId: t.taskId })))} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {several ? (
        <div className="rounded-xl border border-white/10 p-3 text-sm" data-testid="bulk-tasks">
          <p className="font-semibold">These settings replace the settings of all {tasks.length} tasks:</p>
          <p className="mt-1 text-muted">{tasks.map((t) => t.name).join(", ")}</p>
        </div>
      ) : null}
      <ScheduleFields row={rowFromTemplate(shared)} state={state} current={NO_METERS} template />
      {impact ? (
        <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-3 text-sm" data-testid="defaults-impact">
          <ImpactList
            testId="impact-follow"
            title={`Will change with these defaults (${impact.follow.length})`}
            hint="These package items use the current defaults."
            items={impact.follow}
            empty="No package items use these defaults."
          />
          {impact.own.length ? (
            <ImpactList
              testId="impact-own"
              title={`Keep their own settings, not changed (${impact.own.length})`}
              hint="These package items were set differently."
              items={impact.own}
            />
          ) : null}
          <p className="text-muted">Snowmobile boards don&apos;t change until you review them in Synchronize. History and starting points are never changed.</p>
        </div>
      ) : null}
      <SubmitButton pendingText="Saving…">{several ? `Save for ${tasks.length} tasks` : impact ? "Save defaults" : "Save settings"}</SubmitButton>
    </form>
  );
}

function CopyForm({
  packageId,
  sleds,
  defaults,
  onDone,
}: {
  packageId: string;
  sleds: OwnedSled[];
  /** Task defaults: the current defaults, so existing ones are shown and kept unless chosen. */
  defaults: Map<string, TemplateSettings> | null;
  onDone: (notice: Notice) => void;
}) {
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
      setChosen(result.items.filter((i) => (defaults ? preselectCopy(copyStatus(defaults.get(i.taskId), i.settings)) : true)).map((i) => i.planId));
    }
  };

  const copy = async () => {
    setBusy(true);
    const taskIds = (items ?? []).filter((i) => chosen.includes(i.planId)).map((i) => i.taskId);
    const result = await copyBoardToPackage(packageId, sledId, chosen, taskIds);
    setBusy(false);
    if (result.ok) onDone({ text: result.message ?? "Copied.", review: result.review });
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
      {items && defaults ? (
        items.length ? (
          <CopyChoices
            entries={items.map((i) => ({ key: i.planId, name: i.taskName, settings: i.settings, status: copyStatus(defaults.get(i.taskId), i.settings), current: defaults.get(i.taskId) }))}
            chosen={chosen}
            setChosen={setChosen}
            busy={busy}
            onCopy={copy}
          />
        ) : (
          <p className="text-sm text-muted">Nothing on that board yet.</p>
        )
      ) : items ? (
        items.length ? (
          <>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setChosen(items.map((i) => i.planId))}>
                Select all
              </Button>
              <Button type="button" variant="ghost" onClick={() => setChosen([])}>
                Deselect all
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

/** A saved change, with links to review snowmobile boards that may now be out of date. */
function NoticePanel({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return (
    <div className="space-y-2" data-testid="notice">
      <div onClick={onDismiss}>
        <Alert tone="success">{notice.text}</Alert>
      </div>
      {notice.review?.length ? (
        <div className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-3 text-sm" data-testid="review-boards">
          <p className="font-semibold">Snowmobile boards weren&apos;t changed. Review them when you&apos;re ready:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {notice.review.map((r) => (
              <li key={r.packageId}>
                <Link
                  href={`/garage/library/packages/${r.packageId}/sync`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 font-semibold hover:bg-white/10"
                >
                  <RefreshCw aria-hidden className="size-4" />
                  {r.isLibrary ? "Task defaults" : r.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const COPY_STATUS_TEXT: Record<CopyStatus, string> = {
  no_defaults: "No defaults yet",
  same: "Same as the current defaults",
  different: "Has other defaults: tick to replace them",
  not_in_library: "Snowmobile-only task: can't have defaults",
};

/** Copying into the task defaults: tasks without defaults start selected; existing defaults are kept unless ticked. */
function CopyChoices({
  entries,
  chosen,
  setChosen,
  busy,
  onCopy,
}: {
  entries: { key: string; name: string; settings: TemplateSettings; status: CopyStatus; current: TemplateSettings | undefined }[];
  chosen: string[];
  setChosen: (keys: string[]) => void;
  busy: boolean;
  onCopy: () => void;
}) {
  const selectable = entries.filter((e) => canCopy(e.status));
  const replacing = entries.filter((e) => e.status === "different" && chosen.includes(e.key)).length;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" onClick={() => setChosen(selectable.map((e) => e.key))}>
          Select all
        </Button>
        <Button type="button" variant="ghost" onClick={() => setChosen([])}>
          Deselect all
        </Button>
        <Button type="button" variant="ghost" onClick={() => setChosen(selectable.filter((e) => e.status === "no_defaults").map((e) => e.key))}>
          Only tasks without defaults
        </Button>
      </div>
      <ul className="divide-y divide-white/10 rounded-xl border border-white/10" data-testid="copy-items">
        {entries.map((e) => {
          const enabled = canCopy(e.status);
          return (
            <li key={e.key} data-status={e.status}>
              <label className={cn("flex min-h-12 items-start gap-3 px-3 py-2", enabled ? "cursor-pointer" : "opacity-60")}>
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
                  disabled={!enabled}
                  checked={enabled && chosen.includes(e.key)}
                  onChange={() => setChosen(chosen.includes(e.key) ? chosen.filter((k) => k !== e.key) : [...chosen, e.key])}
                  aria-label={`Copy ${e.name}`}
                />
                <span className="min-w-0">
                  <span className="block font-semibold">{e.name}</span>
                  <span className="block text-sm">{templateSummary(e.settings)}</span>
                  <span className={cn("block text-xs font-semibold uppercase tracking-wide", e.status === "different" ? "text-amber-300" : "text-muted")}>
                    {COPY_STATUS_TEXT[e.status]}
                  </span>
                  {e.status === "different" && e.current ? (
                    <span className="block text-sm text-muted">Current defaults: {templateSummary(e.current)}</span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">
        Packages that use the current defaults follow the new ones. Snowmobile boards change only when you synchronize.
        {replacing ? ` ${replacing} existing ${replacing === 1 ? "default" : "defaults"} will be replaced.` : ""}
      </p>
      <Button type="button" size="lg" className="w-full" disabled={!chosen.length || busy} onClick={onCopy}>
        {busy ? "Copying…" : `Copy ${chosen.length} to task defaults`}
      </Button>
    </>
  );
}

function CopyFromPackageForm({
  packages,
  defaults,
  onDone,
}: {
  packages: PackageWithSettings[];
  defaults: Map<string, TemplateSettings>;
  onDone: (notice: Notice) => void;
}) {
  const choices = packages.filter((p) => p.items.length);
  const [packageId, setPackageId] = useState(choices.length === 1 ? choices[0].id : "");
  const pkg = choices.find((p) => p.id === packageId) ?? null;
  const entries = (pkg?.items ?? []).map((i) => ({
    key: i.id,
    taskId: i.taskId,
    name: i.name,
    settings: i.settings,
    status: copyStatus(defaults.get(i.taskId), i.settings),
    current: defaults.get(i.taskId),
  }));
  const [chosen, setChosen] = useState<string[]>(() => entries.filter((e) => preselectCopy(e.status)).map((e) => e.key));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (id: string) => {
    setPackageId(id);
    setError(null);
    const next = choices.find((p) => p.id === id);
    setChosen((next?.items ?? []).filter((i) => preselectCopy(copyStatus(defaults.get(i.taskId), i.settings))).map((i) => i.id));
  };

  const copy = async () => {
    if (!pkg) return;
    setBusy(true);
    const result = await copyPackageToLibrary(
      pkg.id,
      chosen,
      entries.filter((e) => chosen.includes(e.key)).map((e) => e.taskId),
    );
    setBusy(false);
    if (result.ok) onDone({ text: result.message ?? "Copied.", review: result.review });
    else setError(result.error ?? "Something went wrong.");
  };

  return (
    <div className="space-y-4">
      <SelectField label="Package" name="copyPackageId" value={packageId} onChange={(e) => choose(e.target.value)}>
        <option value="">Choose a package…</option>
        {choices.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {pkg ? <CopyChoices entries={entries} chosen={chosen} setChosen={setChosen} busy={busy} onCopy={copy} /> : null}
    </div>
  );
}

/** Package items back to their task defaults, after showing what changes. */
function UseDefaultsForm({ tasks, defaults, onDone }: { tasks: PackageTask[]; defaults: Record<string, TemplateSettings>; onDone: (notice: Notice) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const result = await applyDefaultsToPackageTasks(tasks.map((t) => ({ id: t.id, version: t.version, taskId: t.taskId })));
    setBusy(false);
    if (result.ok) onDone({ text: result.message ?? "Saved.", review: result.review });
    else setError(result.error ?? "Something went wrong.");
  };
  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ul className="divide-y divide-white/10 rounded-xl border border-white/10 text-sm" data-testid="use-defaults-list">
        {tasks.map((t) => (
          <li key={t.id} className="px-3 py-2">
            <p className="font-semibold">{t.name}</p>
            <p className="text-muted">Now: {templateSummary(t.settings)}</p>
            <p>Task defaults: {templateSummary(defaults[t.taskId] ?? EMPTY_TEMPLATE)}</p>
          </li>
        ))}
      </ul>
      <Button type="button" size="lg" className="w-full" disabled={busy} onClick={save}>
        {busy ? "Saving…" : `Use task defaults for ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`}
      </Button>
    </div>
  );
}
