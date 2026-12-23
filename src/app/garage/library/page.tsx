import type { Metadata } from "next";
import { Suspense } from "react";

import { Play, Settings2 } from "lucide-react";
import Link from "next/link";

import { createPackage, createTask } from "@/app/garage/library/actions";
import { TaskNotes } from "@/components/library/task-notes";
import { NewTaskForm } from "@/components/library/new-task-form";
import { AddNameForm, NamedRow, PackageCard } from "@/components/service/library";
import { ButtonLink } from "@/components/ui/button";
import { FormSkeleton } from "@/components/sleds/skeletons";
import { requireUser } from "@/lib/auth/session";
import { libraryDefaults, libraryPackageId } from "@/lib/packages/queries";
import { isConfigured, templateSummary } from "@/lib/packages/settings";
import { listLibraryTasks, listPackages, listSledTasks, sledRoles } from "@/lib/service/queries";
import { sledName } from "@/lib/sleds/format";
import { listSleds } from "@/lib/sleds/queries";

export const metadata: Metadata = { title: "Tasks & packages" };

const h2 = "font-display text-2xl font-bold uppercase tracking-wide";

export default function LibraryPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight sm:text-5xl">Tasks &amp; packages</h1>
      <p className="mt-2 text-muted">
        Your own maintenance tasks with their default settings, ready to add to any snowmobile. Packages group tasks you do together.
      </p>
      <Suspense fallback={<div className="mt-8"><FormSkeleton /></div>}>
        <Library />
      </Suspense>
    </div>
  );
}

async function Library() {
  const user = await requireUser("/garage/library");
  const [tasks, packages, sleds, roles, defaults, libraryId] = await Promise.all([
    listLibraryTasks(user.id),
    listPackages(user.id),
    listSleds(),
    sledRoles(user.id),
    libraryDefaults(user.id),
    libraryPackageId(user.id),
  ]);
  const defaultsHref = libraryId ? `/garage/library/packages/${libraryId}` : null;
  const configured = tasks.filter((t) => {
    const d = defaults.get(t.id);
    return d && isConfigured(d.settings);
  }).length;
  const summaryOf = (taskId: string) => {
    const d = defaults.get(taskId);
    return d && isConfigured(d.settings) ? templateSummary(d.settings) : null;
  };
  const manageable = sleds
    .map((s) => ({ id: s.id, name: sledName(s), role: s.ownerId === user.id ? ("owner" as const) : (roles.get(s.id) ?? "viewer") }))
    .filter((s) => s.role === "owner" || s.role === "editor");
  const sledTasks = await listSledTasks(manageable);

  return (
    <div className="mt-8 space-y-12">
      <section aria-labelledby="my-tasks">
        <h2 id="my-tasks" className={h2}>
          My tasks
        </h2>
        <p className="mt-1 text-sm text-muted">Reusable on all your snowmobiles. Set each task&apos;s defaults once, then add them all to a snowmobile in one step.</p>
        {defaultsHref && tasks.length ? (
          <div className="mt-4 rounded-2xl border border-accent/30 bg-accent/5 p-4" data-testid="defaults-card">
            <p className="card-title">Task defaults</p>
            <p className="mt-1 text-sm text-muted" data-testid="defaults-count">
              {configured} of {tasks.length} {tasks.length === 1 ? "task has" : "tasks have"} default settings.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
              <ButtonLink href={defaultsHref} size="lg">
                <Settings2 aria-hidden className="size-4" />
                Set up defaults
              </ButtonLink>
              <ButtonLink href={`${defaultsHref}/apply`} size="lg" variant="secondary">
                <Play aria-hidden className="size-4" />
                Add tasks to a snowmobile
              </ButtonLink>
            </div>
          </div>
        ) : null}
        <div className="mt-4 rounded-2xl border border-white/10 bg-surface/70 p-4">
          {tasks.length ? (
            <ul className="mb-4 divide-y divide-white/10" data-testid="library-tasks">
              {tasks.map((task) => {
                const summary = summaryOf(task.id);
                return (
                  <li key={task.id} className="py-1.5" data-testid="library-task">
                    <NamedRow id={task.id} name={task.name} version={task.version} kind="task" />
                    <p className="flex flex-wrap items-center gap-x-3 pl-1 text-sm">
                      <span className={summary ? "text-foreground/80" : "text-muted"} data-testid="task-defaults">
                        {summary ?? "No defaults"}
                      </span>
                      {defaultsHref ? (
                        <Link href={`${defaultsHref}?edit=${task.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                          {summary ? "Edit defaults" : "Set defaults"}
                          <span className="sr-only"> for {task.name}</span>
                        </Link>
                      ) : null}
                    </p>
                    <TaskNotes id={task.id} name={task.name} version={task.version} notes={task.notes ?? null} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mb-4 text-sm text-muted">No tasks yet.</p>
          )}
          <NewTaskForm existing={tasks.map((t) => ({ id: t.id, name: t.name, summary: summaryOf(t.id) }))} defaultsHref={defaultsHref} />
        </div>
      </section>

      <section aria-labelledby="packages">
        <h2 id="packages" className={h2}>
          Packages
        </h2>
        <p className="mt-1 text-sm text-muted">For example a preseason service. Apply one to a service to add all its tasks.</p>
        {packages.length ? (
          <ul className="mt-4 space-y-4">
            {packages.map((pkg) => (
              <PackageCard key={pkg.id} pkg={pkg} libraryTasks={tasks} />
            ))}
          </ul>
        ) : null}
        <div className="mt-4">
          <AddNameForm action={createPackage} label="New package" button="Add package" placeholder="e.g. Preseason service" />
        </div>
      </section>

      {sledTasks.length ? (
        <section aria-labelledby="sled-tasks">
          <h2 id="sled-tasks" className={h2}>
            Snowmobile tasks
          </h2>
          <p className="mt-1 text-sm text-muted">Tasks that only apply to one snowmobile.</p>
          <div className="mt-4 space-y-4">
            {sledTasks.map((group) => (
              <div key={group.sledId} className="rounded-2xl border border-white/10 bg-surface/70 p-4" data-testid="sled-task-group">
                <h3 className="font-semibold">{group.sledName}</h3>
                {group.tasks.length ? (
                  <ul className="my-3 divide-y divide-white/10">
                    {group.tasks.map((task) => (
                      <li key={task.id} className="py-1.5">
                        <NamedRow id={task.id} name={task.name} version={task.version} kind="task" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="my-3 text-sm text-muted">No tasks for this snowmobile yet.</p>
                )}
                <AddNameForm
                  action={createTask}
                  sledId={group.sledId}
                  label={`New task for ${group.sledName}`}
                  button="Add"
                  existing={[...tasks, ...group.tasks].map((t) => ({ id: t.id, name: t.name }))}
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
