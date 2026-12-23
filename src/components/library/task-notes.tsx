"use client";

import { useActionState, useState } from "react";

import { saveTaskNotes, type LibraryActionState } from "@/app/garage/library/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextareaField } from "@/components/ui/field";

/**
 * A library task's shared notes (Item 7g): shown under the task and in its
 * details on every snowmobile board that uses it. One note per task.
 */
export function TaskNotes({ id, name, version, notes }: { id: string; name: string; version: number; notes: string | null }) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState<LibraryActionState, FormData>(async (prev, formData) => {
    const result = await saveTaskNotes(prev, formData);
    if (result.ok) setEditing(false);
    return result;
  }, {});

  if (editing) {
    return (
      <form action={action} className="space-y-2 pl-1" noValidate data-testid="task-notes-form">
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="version" value={version} />
        <TextareaField
          label={`Notes for ${name}`}
          name="notes"
          maxLength={2000}
          defaultValue={state.values?.notes ?? notes ?? ""}
          error={state.fieldErrors?.notes?.[0]}
          hint="Shared wherever this task is used. Leave empty to remove."
          autoFocus
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            Save notes
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="pl-1 text-sm">
      {notes ? (
        <p className="whitespace-pre-line break-words text-foreground/80" data-testid="task-notes">
          {notes}
        </p>
      ) : null}
      <button type="button" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline" onClick={() => setEditing(true)}>
        {notes ? "Edit notes" : "Add notes"}
        <span className="sr-only"> for {name}</span>
      </button>
    </div>
  );
}
