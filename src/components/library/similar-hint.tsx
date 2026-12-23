"use client";

import { Copy } from "lucide-react";

import { similarTasks } from "@/lib/library/similar";

export type ExistingTask = { id: string; name: string; summary?: string | null };

/**
 * Duplicate task detection (Item 7g): before a new task is saved, existing
 * tasks that look the same are suggested, each with "Use this task".
 */
export function SimilarHint({
  name,
  existing,
  onUse,
  useLabel = "Use this task",
}: {
  name: string;
  existing: ExistingTask[];
  onUse: (task: ExistingTask) => void;
  useLabel?: string;
}) {
  const matches = similarTasks(name, existing);
  if (!matches.length) return null;
  return (
    <div className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-3 text-sm" data-testid="similar-tasks" role="status">
      <p className="font-semibold">You may already have this task:</p>
      <ul className="mt-2 space-y-2">
        {matches.map((task) => (
          <li key={task.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block font-semibold">{task.name}</span>
              {task.summary ? <span className="block text-muted">{task.summary}</span> : null}
            </span>
            <button
              type="button"
              onClick={() => onUse(task)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 font-semibold hover:bg-white/10"
            >
              <Copy aria-hidden className="size-4" />
              {useLabel}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-muted">Or keep typing and choose Create anyway.</p>
    </div>
  );
}

export const hasSimilar = (name: string, existing: ExistingTask[]) => similarTasks(name, existing).length > 0;
