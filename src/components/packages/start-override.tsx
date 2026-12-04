"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { startError, startLabel, type StartChoice } from "@/lib/packages/plan";

import { StartPicker } from "./flow-parts";

/** "Starting point: Start tracking now (default) · Change": a per-task override. */
export function StartOverride({
  value,
  inherited,
  onChange,
  today,
  inheritedFrom,
}: {
  value: StartChoice | undefined;
  inherited: StartChoice;
  onChange: (value: StartChoice | undefined) => void;
  today: string;
  inheritedFrom: string;
}) {
  const [open, setOpen] = useState(false);
  const shown = value ?? inherited;
  return (
    <div className="rounded-xl bg-black/20 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          Starting point: <span className="font-semibold">{startLabel(shown)}</span>
          {value ? null : <span className="text-muted"> ({inheritedFrom})</span>}
        </span>
        <Button type="button" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Done" : "Change"}
        </Button>
        {value ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onChange(undefined);
              setOpen(false);
            }}
          >
            Use {inheritedFrom}
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-3">
          <StartPicker legend="Starting point for this task" value={shown} onChange={onChange} today={today} error={startError(shown, today)} />
        </div>
      ) : null}
    </div>
  );
}
