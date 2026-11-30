"use client";

import { AlertTriangle, CheckCircle2, ClipboardList, Trash2, Wrench } from "lucide-react";
import { useState } from "react";

import { deleteSetup, deleteTrail, finalizeDraft, saveDraft, type SuspensionActionState } from "@/app/garage/suspension-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { draftProgress, replacementChoices, replacementNeedsEquipment, setupDeletionSummary } from "@/lib/suspension/setup-management";
import {
  CARBIDE_LENGTHS,
  INITIAL_SETUP,
  SKI_LABEL,
  SKI_MODELS,
  carbideLabel,
  configName,
  describeEquipment,
  sameEquipment,
  type CarbideLength,
  type Equipment,
  type SkiModel,
  type SuspensionDraft,
  type SuspensionRevision,
  type SuspensionSetting,
} from "@/lib/suspension/types";

import { Choice } from "./equipment";
import { EquipmentText, LocalDate, Panel, useRun } from "./shared";

// Development plan item 4 (Migration 15): the initial setup draft, deleting
// one Trail, deleting the whole setup. Every rule is the database's; these
// screens explain what will happen and ask before anything is deleted.

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * At the top of the Suspension page while the snowmobile has no Trails: the
 * initial setup. Values are entered in Quick Tune below and kept with Save
 * Progress (on any device, across sessions); nothing becomes a Trail until
 * Finalize Initial Setup.
 */
export function InitialSetupPanel({
  draft,
  settings,
  installed,
  canAdjust,
  canDiscard,
  dirty,
  onEquipment,
  onFinalize,
  onDiscard,
}: {
  draft: SuspensionDraft | null;
  settings: SuspensionSetting[];
  installed: Equipment;
  canAdjust: boolean;
  canDiscard: boolean;
  dirty: boolean;
  onEquipment: () => void;
  onFinalize: () => void;
  onDiscard: () => void;
}) {
  const progress = draftProgress(draft?.values ?? {}, settings);
  const equipment = draft && (draft.equipment.ski || draft.equipment.carbide) ? draft.equipment : installed;
  return (
    <Panel className="space-y-4 border-accent/40" data-testid="initial-setup" data-draft={draft ? "true" : "false"}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Active configuration</p>
          <p className="mt-1 flex flex-wrap items-center gap-3">
            <span className="font-display text-4xl font-extrabold uppercase italic leading-none" data-testid="initial-setup-title">
              {INITIAL_SETUP}
            </span>
            <span
              className="inline-flex items-center rounded-full bg-amber-400/15 px-3 py-1 text-sm font-bold uppercase tracking-wide text-amber-100 ring-1 ring-amber-300/40"
              data-testid="initial-setup-status"
            >
              {draft ? "In progress" : "Not started"}
            </span>
          </p>
          <p className="mt-2 text-base text-foreground/90">
            {draft ? (
              <>
                Saved <LocalDate value={draft.updatedAt} withTime /> · {draft.updatedByName}
              </>
            ) : (
              "Enter what's on the snowmobile now in Quick Tune below."
            )}
          </p>
          <p className="mt-1 text-sm text-muted">
            Save Progress keeps your work on any device. Finalize Initial Setup makes it Trail 1; nothing is numbered before then.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-background/40 px-4 py-3 ring-1 ring-white/10" data-testid="initial-setup-progress">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Settings entered</p>
          <p className="mt-0.5 text-lg font-semibold">
            {progress.filled} of {progress.total}
            {progress.blank ? <span className="text-base font-normal text-muted"> · {progress.blank} blank (allowed)</span> : null}
          </p>
          {progress.turnsOnly ? (
            <p className="text-sm text-muted">
              {count(progress.turnsOnly, "Turns only setting")} start{progress.turnsOnly === 1 ? "s" : ""} counting from Trail 1.
            </p>
          ) : null}
        </div>
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-white/10"
          data-testid="active-equipment"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Skis &amp; carbides</p>
            <p className="mt-0.5 text-lg">
              <EquipmentText equipment={equipment} className="font-semibold" />
            </p>
          </div>
          {canAdjust ? (
            <Button
              type="button"
              variant="secondary"
              onClick={onEquipment}
              disabled={dirty}
              aria-label="Set skis and carbides for the initial setup"
            >
              <Wrench aria-hidden className="size-4" />
              Set
            </Button>
          ) : null}
        </div>
      </div>

      {draft?.note ? (
        <p
          className="whitespace-pre-line break-words rounded-lg bg-white/[0.03] px-3 py-2 text-sm text-foreground/90"
          data-testid="initial-setup-note"
        >
          {draft.note}
        </p>
      ) : null}

      {canAdjust ? (
        <div className="flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center">
          <Button type="button" size="lg" onClick={onFinalize} disabled={!draft || dirty} className="sm:min-w-64">
            <CheckCircle2 aria-hidden className="size-5" />
            Finalize Initial Setup…
          </Button>
          {canDiscard && draft ? (
            <Button type="button" variant="ghost" size="lg" onClick={onDiscard} disabled={dirty}>
              <Trash2 aria-hidden className="size-4" />
              Discard initial setup…
            </Button>
          ) : null}
          <p className="text-sm text-muted">
            {dirty
              ? "Save Progress or discard your changes first."
              : draft
                ? "Blank settings are fine; fill them in later with adjustments."
                : "Save Progress once to start the initial setup."}
          </p>
        </div>
      ) : null}
    </Panel>
  );
}

/** The explicit confirmation before the initial setup becomes Trail 1 (it can't be edited afterwards). */
export function FinalizeForm({
  draft,
  settings,
  installed,
  onCancel,
  onDone,
}: {
  draft: SuspensionDraft;
  settings: SuspensionSetting[];
  installed: Equipment;
  onCancel: () => void;
  onDone: (result: SuspensionActionState) => void;
}) {
  const { busy, error, run } = useRun();
  const progress = draftProgress(draft.values, settings);
  const equipment = draft.equipment.ski || draft.equipment.carbide ? draft.equipment : installed;
  return (
    <div className="space-y-5" data-testid="finalize-form">
      <ul className="space-y-2 text-base">
        <li>
          <span className="text-muted">Settings entered: </span>
          <span className="font-semibold">
            {progress.filled} of {progress.total}
          </span>
          {progress.blank ? <span className="text-muted"> ({progress.blank} left blank)</span> : null}
        </li>
        <li>
          <span className="text-muted">Skis &amp; carbides: </span>
          <EquipmentText equipment={equipment} className="font-semibold" />
        </li>
        <li>
          <span className="text-muted">Measurement photos: </span>
          <span className="font-semibold">{draft.measurementPhotos.length}</span>
        </li>
      </ul>
      <p className="rounded-xl bg-white/[0.03] px-4 py-3 text-base">
        The initial setup becomes <strong>Trail 1</strong> and the active configuration. It can&apos;t be edited afterwards: later changes
        are saved as new Trails.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          Keep editing
        </Button>
        <Button type="button" size="lg" disabled={busy} onClick={() => void run(() => finalizeDraft(draft.id, draft.version), onDone)}>
          <CheckCircle2 aria-hidden className="size-5" />
          {busy ? "Finalizing…" : "Finalize as Trail 1"}
        </Button>
      </div>
    </div>
  );
}

/** Skis and carbides of the initial setup (saved with it, and recorded as installed). */
export function DraftEquipmentForm({
  sledId,
  draft,
  installed,
  onDone,
}: {
  sledId: string;
  draft: SuspensionDraft | null;
  installed: Equipment;
  onDone: (result: SuspensionActionState) => void;
}) {
  const start = draft && (draft.equipment.ski || draft.equipment.carbide) ? draft.equipment : installed;
  const [ski, setSki] = useState<SkiModel | null>(start.ski);
  const [carbide, setCarbide] = useState<CarbideLength | null>(start.carbide);
  const { busy, error, run } = useRun();
  const unchanged = sameEquipment({ ski, carbide }, start);
  return (
    <div className="space-y-5" data-testid="draft-equipment-form">
      <Choice legend="Skis" name="draft-ski" options={SKI_MODELS} value={ski} label={(s) => SKI_LABEL[s]} onChange={setSki} />
      <Choice
        legend="Carbides"
        name="draft-carbide"
        options={CARBIDE_LENGTHS}
        value={carbide}
        label={(c) => `${carbideLabel(c)}`}
        onChange={setCarbide}
      />
      <p className="text-sm text-muted">Saved with the initial setup. No Trail is created.</p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={busy || unchanged || !ski || !carbide}
        onClick={() => void run(() => saveDraft({ sledId, changes: {}, ski, carbide, version: draft?.version ?? null }), onDone)}
      >
        {busy ? "Saving…" : "Save skis & carbides"}
      </Button>
    </div>
  );
}

/** Discard the unfinished initial setup (to Recently Deleted; owners and editors). */
export function DiscardDraftForm({
  draft,
  onCancel,
  onDone,
}: {
  draft: SuspensionDraft;
  onCancel: () => void;
  onDone: (result: SuspensionActionState) => void;
}) {
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-5" data-testid="discard-draft-form">
      <p className="text-base">
        The unfinished initial setup moves to Recently Deleted for 30 days, with its photos. Nothing else changes: the settings list and the
        installed skis and carbides stay.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          Keep it
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={busy}
          onClick={() => void run(() => deleteTrail({ revisionId: draft.id, version: draft.version }), onDone)}
        >
          <Trash2 aria-hidden className="size-4" />
          {busy ? "Discarding…" : "Discard initial setup"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Delete one Trail. The active Trail needs another one made active first (the
 * newest is preselected, with the usual skis and carbides check). The last
 * Trail can't be deleted on its own: that's Delete setup.
 */
export function DeleteTrailForm({
  revision,
  revisions,
  activeId,
  installed,
  onCancel,
  onDone,
}: {
  revision: SuspensionRevision;
  revisions: SuspensionRevision[];
  activeId: string | null;
  installed: Equipment;
  onCancel: () => void;
  onDone: (result: SuspensionActionState) => void;
}) {
  const name = configName(revision.configNumber);
  const isActive = revision.id === activeId;
  const choices = replacementChoices(revisions, revision);
  const [nextId, setNextId] = useState<string | null>(choices[0]?.id ?? null);
  const [installedConfirmed, setInstalledConfirmed] = useState(false);
  const { busy, error, run } = useRun();
  const next = choices.find((r) => r.id === nextId);
  const needsEquipment = isActive && replacementNeedsEquipment(next, installed);

  if (!choices.length) {
    return (
      <div className="space-y-5" data-testid="delete-trail-form" data-last="true">
        <p className="flex gap-2 text-base">
          <AlertTriangle aria-hidden className="mt-1 size-5 shrink-0 text-amber-200" />
          <span>
            {name} is the only Trail. To start over, use <strong>Delete suspension setup</strong> at the bottom of this page.
          </span>
        </p>
        <Button type="button" variant="secondary" size="lg" className="w-full" onClick={onCancel}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="delete-trail-form">
      <p className="text-base">
        {name} moves to Recently Deleted for 30 days, with its ride evaluations and photos. Other Trails don&apos;t change, and its number
        isn&apos;t used again.
      </p>
      {isActive ? (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-base font-semibold">{name} is active. Which Trail becomes active?</legend>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {choices.map((choice) => (
              <label
                key={choice.id}
                className={cn(
                  "flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-lg px-4 py-2 ring-1",
                  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
                  nextId === choice.id ? "bg-accent/15 ring-2 ring-accent" : "bg-white/5 ring-white/10",
                )}
                data-testid="next-active-choice"
              >
                <input
                  type="radio"
                  name="next-active"
                  value={choice.id}
                  checked={nextId === choice.id}
                  onChange={() => {
                    setNextId(choice.id);
                    setInstalledConfirmed(false);
                  }}
                  className="sr-only"
                />
                <span className="font-display text-xl font-bold uppercase italic">{configName(choice.configNumber)}</span>
                <span className="text-right text-sm text-muted">
                  <LocalDate value={choice.createdAt} /> · <EquipmentText equipment={choice.equipment} />
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {needsEquipment && next ? (
        <div className="space-y-3 rounded-xl border border-accent/50 bg-accent/10 p-4 text-sm" data-testid="equipment-mismatch">
          <p className="flex gap-2 font-semibold">
            <Wrench aria-hidden className="mt-0.5 size-4 shrink-0" />
            Different skis or carbides
          </p>
          <dl className="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-4">
            <dt className="text-muted">{configName(next.configNumber)} was set up with</dt>
            <dd className="font-semibold">{describeEquipment(next.equipment)}</dd>
            <dt className="text-muted">Installed now</dt>
            <dd className="font-semibold">{describeEquipment(installed)}</dd>
          </dl>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-5 accent-[var(--color-primary)]"
              checked={installedConfirmed}
              onChange={(e) => setInstalledConfirmed(e.target.checked)}
              data-testid="equipment-installed"
            />
            <span>I&apos;ve installed {describeEquipment(next.equipment)}. Update the installed equipment.</span>
          </label>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          Keep {name}
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={busy || (isActive && !next) || (needsEquipment && !installedConfirmed)}
          onClick={() =>
            void run(
              () =>
                deleteTrail({
                  revisionId: revision.id,
                  version: revision.version,
                  nextActiveId: isActive ? (next?.id ?? null) : null,
                  equipmentInstalled: needsEquipment && installedConfirmed,
                }),
              onDone,
            )
          }
        >
          <Trash2 aria-hidden className="size-4" />
          {busy ? "Deleting…" : `Delete ${name}`}
        </Button>
      </div>
    </div>
  );
}

/**
 * Delete the whole suspension setup (owners and editors): every Trail with its
 * ride evaluations, photos and turns history goes to Recently Deleted. The
 * settings list and the installed skis and carbides stay; the next initial
 * setup starts again at Trail 1.
 */
export function DeleteSetupForm({
  sledId,
  revisions,
  settings,
  installed,
  onCancel,
  onDone,
}: {
  sledId: string;
  revisions: SuspensionRevision[];
  settings: SuspensionSetting[];
  installed: Equipment;
  onCancel: () => void;
  onDone: (result: SuspensionActionState) => void;
}) {
  const summary = setupDeletionSummary(revisions, settings);
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-5" data-testid="delete-setup-form">
      <div className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted">Moves to Recently Deleted (30 days)</p>
        <ul className="space-y-1 text-base" data-testid="delete-setup-removes">
          <li>{count(summary.trails, "Trail")}</li>
          <li>{count(summary.evaluations, "ride evaluation")}</li>
          <li>{count(summary.photos, "measurement photo")}</li>
          <li>Turns and measurement history</li>
        </ul>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted">Stays</p>
        <ul className="space-y-1 text-base" data-testid="delete-setup-keeps">
          <li>The settings list ({count(summary.settings, "setting")}, with units and input methods)</li>
          <li>
            Installed skis &amp; carbides: <EquipmentText equipment={installed} className="font-semibold" />
          </li>
        </ul>
      </div>
      <p className="flex gap-2 rounded-xl bg-white/[0.03] px-4 py-3 text-base">
        <ClipboardList aria-hidden className="mt-1 size-5 shrink-0 text-muted" />
        <span>The next initial setup starts again at Trail 1. This setup can be restored only while there are no new Trails.</span>
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          Keep the setup
        </Button>
        <Button type="button" size="lg" disabled={busy} onClick={() => void run(() => deleteSetup(sledId), onDone)}>
          <Trash2 aria-hidden className="size-4" />
          {busy ? "Deleting…" : "Delete suspension setup"}
        </Button>
      </div>
    </div>
  );
}
