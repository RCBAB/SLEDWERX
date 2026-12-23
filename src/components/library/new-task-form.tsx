"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";

import { createTask, type LibraryActionState } from "@/app/garage/library/actions";
import { ScheduleFields } from "@/components/board/schedule-fields";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, TextareaField } from "@/components/ui/field";

import { hasSimilar, SimilarHint, type ExistingTask } from "./similar-hint";

const NO_METERS = { odometer: null, engineHours: null };

/**
 * A new library task (Item 7g): its name, optionally its default settings
 * (the Maintenance Board's own schedule form, without starting points), and
 * suggestions of existing tasks that look the same before anything is saved.
 */
export function NewTaskForm({ existing, defaultsHref }: { existing: ExistingTask[]; defaultsHref: string | null }) {
  const [state, action, pending] = useActionState<LibraryActionState, FormData>(createTask, {});
  // Remounted after each save (empty again) and each refusal (with what was typed).
  return <Form key={state.savedAt ?? JSON.stringify(state.values ?? {})} state={state} action={action} pending={pending} existing={existing} defaultsHref={defaultsHref} />;
}

function Form({
  state,
  action,
  pending,
  existing,
  defaultsHref,
}: {
  state: LibraryActionState;
  action: (formData: FormData) => void;
  pending: boolean;
  existing: ExistingTask[];
  defaultsHref: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(state.values?.name ?? "");
  const [withDefaults, setWithDefaults] = useState(state.values?.withDefaults === "1");
  const similar = hasSimilar(name, existing);

  return (
    <form
      action={action}
      className="space-y-4"
      noValidate
      id="new-task"
      data-testid="new-task-form"
    >
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field
        label="New task"
        name="name"
        maxLength={120}
        placeholder="e.g. Change chaincase oil"
        defaultValue={state.values?.name ?? ""}
        onChange={(e) => setName(e.target.value)}
        error={state.fieldErrors?.name?.[0]}
        autoComplete="off"
      />
      <SimilarHint
        name={name}
        existing={existing}
        useLabel={defaultsHref ? "Open its defaults" : "Use this task"}
        onUse={(task) => {
          if (defaultsHref) router.push(`${defaultsHref}?edit=${task.id}`);
        }}
      />
      <TextareaField
        label="Notes (optional)"
        name="notes"
        maxLength={2000}
        defaultValue={state.values?.notes ?? ""}
        error={state.fieldErrors?.notes?.[0]}
        hint="Shared wherever this task is used, e.g. oil type or torque specs."
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          name="withDefaults"
          value="1"
          className="size-5 accent-[var(--color-accent)]"
          checked={withDefaults}
          onChange={(e) => setWithDefaults(e.target.checked)}
        />
        <span className="font-semibold">Set its default maintenance settings now</span>
      </label>
      {withDefaults ? (
        <div className="rounded-xl border border-white/10 p-3" data-testid="new-task-defaults">
          <ScheduleFields state={state} current={NO_METERS} template />
        </div>
      ) : null}
      <Button type="submit" variant={similar ? "secondary" : "primary"} className="h-12" disabled={pending}>
        <Plus aria-hidden className="size-4" />
        {similar ? "Create anyway" : "Add task"}
      </Button>
    </form>
  );
}
