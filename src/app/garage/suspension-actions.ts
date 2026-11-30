"use server";

import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { suspensionCapabilities } from "@/lib/sleds/permissions";
import { suspensionPhotoUploadsEnabled } from "@/lib/suspension/photo-flag";
import { getSled } from "@/lib/sleds/queries";
import { changedValues } from "@/lib/suspension/diff";
import { suspensionErrorMessage, type SuspensionSubject } from "@/lib/suspension/errors";
import { isSchemaMissing, parseSnapshot } from "@/lib/suspension/queries";
import { SUGGESTED_SETTINGS } from "@/lib/suspension/template";
import { MAX_MEASUREMENT_PHOTOS, isCarbideLength, isSkiModel, isZone, settingsInZone, type SettingValueType } from "@/lib/suspension/types";
import { parseTurns } from "@/lib/suspension/turns";
import { adjustmentSchema, checkSettingValue, feedbackSchema, settingSchema, uuidSchema } from "@/lib/suspension/validation";
import { futureDateError } from "@/lib/sleds/validation";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsOf, formValues } from "@/lib/validation/auth";

// Suspension changes run as the signed-in user through Row Level Security,
// the Migration 7 triggers and its functions: who may manage setups and
// settings, record adjustments, add feedback and photos is decided there.
// The checks here only give friendlier messages, next to the right field.

export type SuspensionActionState = {
  error?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string | undefined>;
  ok?: boolean;
  /** The saved setup, setting, revision or feedback. */
  id?: string;
  /** Saved, but with something to tell (e.g. a photo couldn't be added). */
  warning?: string;
  /** The saved or activated configuration's number ("Trail N"). */
  configNumber?: number;
  savedAt?: number;
};

const SCHEMA_MISSING = "Suspension Quick Tune needs a database update that hasn't been applied yet.";

type DbError = { code?: string; message?: string; hint?: string } | null | undefined;

const PHOTO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|webp)$/;
/** Prefix of the form fields that carry setting values ("value.<setting id>"). */
const VALUE_FIELD = "value.";

async function signedInUser() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fgarage");
  return user;
}

function idFrom(formData: FormData, key: string) {
  const parsed = uuidSchema.safeParse(formData.get(key));
  return parsed.success ? parsed.data : null;
}

function versionFrom(formData: FormData) {
  return validVersion(Number(formData.get("version")));
}

function validVersion(version: number) {
  return Number.isInteger(version) && version > 0 ? version : null;
}

function done(id?: string): SuspensionActionState {
  refresh();
  return { ok: true, id, savedAt: Date.now() };
}

function failed(error: DbError, subject: SuspensionSubject, extra?: Partial<SuspensionActionState>): SuspensionActionState {
  return { error: suspensionErrorMessage(error ?? { code: "42501" }, subject), ...extra };
}

/** A soft delete or restore of one row, with the version check. */
async function setDeleted(
  table:
    | "suspension_setups"
    | "suspension_settings"
    | "suspension_feedback"
    | "suspension_photos"
    | "sled_measurement_photos"
    | "suspension_revisions",
  id: string,
  version: number,
  deleted: boolean,
  subject: SuspensionSubject,
): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(id).success || !validVersion(version)) return { error: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .update({ deleted_at: deleted ? new Date().toISOString() : null, version })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed(error, subject);
  return done(id);
}

// ---------------------------------------------------------------------------
// Setups (Migration 7). Quick Tune keeps one numbered sequence per sled, so
// setups are no longer created or managed in the app; one deleted earlier can
// still be brought back from Recently Deleted.
// ---------------------------------------------------------------------------

/** Bring a setup and its whole history back from Recently Deleted (within 30 days). Owners and editors. */
export async function restoreSetup(setupId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_setups", setupId, version, false, "setup");
}

// ---------------------------------------------------------------------------
// Setup management (Migration 15): the initial setup draft, deleting one
// Trail, deleting the whole setup. The database decides who may do what and
// enforces every rule (one draft, no Trail beside it, the active Trail is
// replaced first, the last Trail goes only with its setup, numbers never
// reused); these give friendly messages.
// ---------------------------------------------------------------------------

export type DraftInput = {
  sledId: string;
  /** Setting id -> new value ("" or null clears it). Only changed settings. */
  changes: Record<string, string | null>;
  ski?: string | null;
  carbide?: string | null;
  /** Unchanged when null or undefined; "" clears it. */
  note?: string | null;
  odometer?: string | number | null;
  engineHours?: string | number | null;
  /** The draft's version as last loaded (null when starting it). */
  version: number | null;
};

/**
 * Save Progress on the initial setup: creates the draft or merges the changes
 * into it. Nothing becomes a Trail. A stale version (changed on another
 * device) is refused. Owners, editors and mechanics (a mechanic only on a
 * draft they started).
 */
export async function saveDraft(input: DraftInput): Promise<SuspensionActionState> {
  await signedInUser();
  const sledId = uuidSchema.safeParse(input.sledId);
  if (!sledId.success || (input.version !== null && !validVersion(input.version))) return { error: "Reload the page and try again." };
  const meta = adjustmentSchema.safeParse({
    note: input.note ?? "",
    odometer: input.odometer == null ? "" : String(input.odometer),
    engineHours: input.engineHours == null ? "" : String(input.engineHours),
    idempotencyKey: randomUUID(),
  });
  if (!meta.success) return { fieldErrors: fieldErrorsOf(meta.error) };
  if (input.ski != null && !isSkiModel(input.ski)) return { error: "Choose a ski model." };
  if (input.carbide != null && !isCarbideLength(input.carbide)) return { error: "Choose a carbide length." };

  const supabase = await createClient();
  const checked = await checkedChanges(supabase, sledId.data, input.changes ?? {});
  if (!("changes" in checked)) return checked;

  const { data, error } = await supabase.rpc("save_suspension_draft", {
    p_sled_id: sledId.data,
    p_changes: checked.changes,
    ...(input.ski ? { p_ski_model: input.ski } : {}),
    ...(input.carbide ? { p_carbide_length: input.carbide } : {}),
    // null keeps the note; "" clears it.
    ...(input.note == null ? {} : { p_note: meta.data.note ?? "" }),
    ...(meta.data.odometer != null ? { p_odometer_mi: meta.data.odometer } : {}),
    ...(meta.data.engineHours != null ? { p_engine_hours: meta.data.engineHours } : {}),
    ...(input.version !== null ? { p_version: input.version } : {}),
  });
  const saved = data as { revision_id?: string } | null;
  if (error || !saved?.revision_id) return { error: suspensionErrorMessage(error, "configuration") };
  refresh();
  return { ok: true, id: saved.revision_id, savedAt: Date.now() };
}

/** Finalize Initial Setup (after the user confirmed): the draft becomes the next Trail and the active one. */
export async function finalizeDraft(revisionId: string, version: number): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(revisionId).success || !validVersion(version)) return { error: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finalize_suspension_draft", {
    p_revision_id: revisionId,
    p_version: version,
    p_confirm: true,
  });
  if (error) return { error: suspensionErrorMessage(error, "configuration") };
  const result = data as { config_number?: number } | null;
  refresh();
  return { ok: true, id: revisionId, configNumber: result?.config_number, savedAt: Date.now() };
}

/**
 * Delete one Trail (to Recently Deleted with its ride evaluations and photos),
 * or discard the initial setup draft. The active Trail needs the Trail that
 * becomes active instead (with the usual skis and carbides check). Owners and
 * editors.
 */
export async function deleteTrail(input: {
  revisionId: string;
  version: number;
  nextActiveId?: string | null;
  equipmentInstalled?: boolean;
}): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(input.revisionId).success || !validVersion(input.version)) return { error: "Reload the page and try again." };
  if (input.nextActiveId != null && !uuidSchema.safeParse(input.nextActiveId).success)
    return { error: "Choose which Trail becomes active." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_suspension_trail", {
    p_revision_id: input.revisionId,
    p_version: input.version,
    ...(input.nextActiveId ? { p_next_active_revision_id: input.nextActiveId } : {}),
    p_equipment_installed: input.equipmentInstalled === true,
  });
  if (error) return { error: suspensionErrorMessage(error, "configuration") };
  const result = data as { config_number?: number } | null;
  refresh();
  return { ok: true, id: input.revisionId, configNumber: result?.config_number ?? undefined, savedAt: Date.now() };
}

/** Bring a Trail (or a discarded draft) back from Recently Deleted. The active Trail never changes. Owners and editors. */
export async function restoreTrail(revisionId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_revisions", revisionId, version, false, "configuration");
}

/**
 * Delete the whole suspension setup (after the user confirmed): every Trail,
 * the draft, ride evaluations, photos and turns history go to Recently
 * Deleted. The settings list and the installed skis and carbides stay; the
 * next initial setup starts again at Trail 1. Owners and editors.
 */
export async function deleteSetup(sledId: string): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(sledId).success) return { error: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_suspension_setup", { p_sled_id: sledId, p_confirm: true });
  if (error) return { error: suspensionErrorMessage(error, "setup") };
  return done();
}

// ---------------------------------------------------------------------------
// Settings (the sled's one list, shared by all its setups)
// ---------------------------------------------------------------------------

/** Add a setting to the sled's list, or edit one. Owners and editors. */
export async function saveSetting(_prev: SuspensionActionState, formData: FormData): Promise<SuspensionActionState> {
  await signedInUser();
  const raw = formValues(formData, ["name", "zone", "valueType", "inputMethods", "unit", "notes"] as const);
  const parsed = settingSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values: raw };
  const input = parsed.data;
  const fields = {
    name: input.name,
    zone: input.zone,
    value_type: input.valueType,
    unit: input.unit ?? null,
    notes: input.notes ?? null,
    // Migration 12: only sent when chosen, so the form works before it is applied.
    ...(input.inputMethods ? { input_methods: input.valueType === "text" ? "measurement" : input.inputMethods } : {}),
  };
  const supabase = await createClient();
  const nameError = (error: DbError) =>
    error?.code === "23505"
      ? { fieldErrors: { name: [suspensionErrorMessage(error, "setting")] }, values: raw }
      : error?.hint === "turns_outstanding"
        ? { fieldErrors: { inputMethods: [suspensionErrorMessage(error, "setting")] }, values: raw }
        : { values: raw };

  const settingId = idFrom(formData, "settingId");
  if (settingId) {
    const version = versionFrom(formData);
    if (!version) return { error: "Reload the page and try again.", values: raw };
    const { data: current } = await supabase.from("suspension_settings").select("zone, sled_id").eq("id", settingId).maybeSingle();
    if (!current) return { error: "Setting not found. Reload the page and try again.", values: raw };
    // Moving to another zone puts it at the end of that zone.
    const position = current.zone === input.zone ? undefined : await nextPosition(supabase, current.sled_id, input.zone);
    const { data, error } = await supabase
      .from("suspension_settings")
      .update({ ...fields, ...(position === undefined ? {} : { position }), version })
      .eq("id", settingId)
      .select("id")
      .maybeSingle();
    if (error || !data) return failed(error, "setting", nameError(error));
    return done(settingId);
  }

  const sledId = idFrom(formData, "sledId");
  if (!sledId) return { error: "Snowmobile not found." };
  const { data, error } = await supabase
    .from("suspension_settings")
    .insert({ sled_id: sledId, ...fields, position: await nextPosition(supabase, sledId, input.zone) })
    .select("id")
    .single();
  if (error || !data) return failed(error, "setting", nameError(error));
  return done(data.id);
}

async function nextPosition(supabase: Awaited<ReturnType<typeof createClient>>, sledId: string, zone: string): Promise<number> {
  const { data } = await supabase
    .from("suspension_settings")
    .select("position")
    .eq("sled_id", sledId)
    .eq("zone", zone)
    .is("deleted_at", null)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return Math.min(999, (data?.position ?? -10) + 10);
}

/** Move a setting up or down within its zone. Owners and editors. */
export async function moveSetting(settingId: string, direction: "up" | "down"): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(settingId).success || (direction !== "up" && direction !== "down")) return { error: "Setting not found." };
  const supabase = await createClient();
  const { data: setting } = await supabase.from("suspension_settings").select("sled_id, zone").eq("id", settingId).maybeSingle();
  if (!setting || !isZone(setting.zone)) return { error: "Setting not found. Reload the page and try again." };
  const { data: rows, error: loadError } = await supabase
    .from("suspension_settings")
    .select("id, name, zone, position, version")
    .eq("sled_id", setting.sled_id)
    .eq("zone", setting.zone)
    .is("deleted_at", null);
  if (loadError || !rows) return failed(loadError, "setting");

  const zone = setting.zone;
  const ordered = settingsInZone(
    rows.map((r) => ({ ...r, zone })),
    zone,
  );
  const from = ordered.findIndex((r) => r.id === settingId);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= ordered.length) return done(settingId);
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];

  for (const [n, row] of ordered.entries()) {
    const position = Math.min(999, n * 10);
    if (row.position === position) continue;
    const { data, error } = await supabase
      .from("suspension_settings")
      .update({ position, version: row.version })
      .eq("id", row.id)
      .select("id")
      .maybeSingle();
    if (error || !data) return failed(error, "setting");
  }
  return done(settingId);
}

/**
 * Start a sled with the one suggested settings list (names, places and units;
 * no values). Only while the list is empty. Owners and editors.
 */
export async function applySuggestedSettings(sledId: string): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(sledId).success) return { error: "Snowmobile not found." };
  const supabase = await createClient();
  const { count, error: countError } = await supabase
    .from("suspension_settings")
    .select("id", { count: "exact", head: true })
    .eq("sled_id", sledId)
    .is("deleted_at", null);
  if (countError) return failed(countError, "setting");
  if (count) return { error: "This snowmobile already has settings. Add or change them in the settings list." };
  const positions = new Map<string, number>();
  const rows = SUGGESTED_SETTINGS.map((t) => {
    const position = positions.get(t.zone) ?? 0;
    positions.set(t.zone, position + 10);
    return { sled_id: sledId, name: t.name, zone: t.zone, value_type: t.valueType, unit: t.unit, position };
  });
  // One statement: all or nothing.
  const { error } = await supabase.from("suspension_settings").insert(rows);
  if (error) return failed(error, "setting");
  return done();
}

/** Move a setting (and its reference photos) to Recently Deleted. History keeps its values. Owners and editors. */
export async function deleteSetting(settingId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_settings", settingId, version, true, "setting");
}

/** Bring a setting and its reference photos back (within 30 days). Owners and editors. */
export async function restoreSetting(settingId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_settings", settingId, version, false, "setting");
}

// ---------------------------------------------------------------------------
// Configurations (Migration 9): each save is the next "Trail N" and becomes
// the active one. Owners, editors and mechanics.
// ---------------------------------------------------------------------------

export type ConfigurationInput = {
  sledId: string;
  /** The active configuration the changes were made on (null before the first save). */
  baseRevisionId: string | null;
  /** Setting id -> new value ("" or null clears it). Only changed settings. */
  changes: Record<string, string | null>;
  /** Setting id -> turns adjustment (signed, two decimals; Migration 12). 0 is no change. */
  turns?: Record<string, string | number>;
  ski?: string | null;
  carbide?: string | null;
  note?: string | null;
  odometer?: string | number | null;
  engineHours?: string | number | null;
  idempotencyKey: string;
};

const NO_TRAILS_YET = "This snowmobile has no Trails yet. Enter the initial setup on its Suspension page and finalize it as Trail 1.";

/** Changed values, checked per setting for friendly messages (the database checks them again). */
async function checkedChanges(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sledId: string,
  input: Record<string, string | null>,
): Promise<{ changes: Record<string, string | null> } | SuspensionActionState> {
  const ids = Object.keys(input);
  const changes: Record<string, string | null> = {};
  const fieldErrors: Record<string, string[]> = {};
  if (!ids.length) return { changes };
  if (ids.length > 200 || !ids.every((id) => uuidSchema.safeParse(id).success)) return { error: "Reload the page and try again." };
  const { data: rows, error } = await supabase
    .from("suspension_settings")
    .select("id, name, value_type")
    .eq("sled_id", sledId)
    .in("id", ids)
    .is("deleted_at", null);
  if (error) return failed(error, "revision");
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  for (const id of ids) {
    const setting = byId.get(id);
    if (!setting) continue; // removed meanwhile: nothing to change
    const check = checkSettingValue(setting.value_type as SettingValueType, input[id] ?? "", setting.name);
    if (check.ok) changes[id] = check.value;
    else fieldErrors[`${VALUE_FIELD}${id}`] = [check.error];
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: Object.values(fieldErrors)[0][0] };
  return { changes };
}

/**
 * Save the next numbered configuration. Values are checked here for friendly
 * messages (per setting), then by the database, which also carries every
 * unchanged value forward, refuses a save with nothing changed, and refuses a
 * save from a configuration that is no longer active.
 */
async function saveConfigurationCore(input: ConfigurationInput): Promise<SuspensionActionState> {
  await signedInUser();
  const sledId = uuidSchema.safeParse(input.sledId);
  const base = input.baseRevisionId == null ? { success: true as const, data: null } : uuidSchema.safeParse(input.baseRevisionId);
  if (!sledId.success || !base.success) return { error: "Reload the page and try again." };
  const meta = adjustmentSchema.safeParse({
    note: input.note ?? "",
    odometer: input.odometer == null ? "" : String(input.odometer),
    engineHours: input.engineHours == null ? "" : String(input.engineHours),
    idempotencyKey: input.idempotencyKey,
  });
  if (!meta.success) return { fieldErrors: fieldErrorsOf(meta.error) };
  if (input.ski != null && !isSkiModel(input.ski)) return { error: "Choose a ski model." };
  if (input.carbide != null && !isCarbideLength(input.carbide)) return { error: "Choose a carbide length." };

  const supabase = await createClient();
  // Migration 15: the first Trail comes only from finalizing the initial setup.
  if (!base.data) {
    const { count, error } = await supabase
      .from("suspension_revisions")
      .select("id", { count: "exact", head: true })
      .eq("sled_id", sledId.data)
      .eq("is_draft", false)
      .is("deleted_at", null);
    if (error && !isSchemaMissing(error)) return failed(error, "revision");
    if (!error && !count) return { error: NO_TRAILS_YET };
  }
  const checked = await checkedChanges(supabase, sledId.data, input.changes ?? {});
  if (!("changes" in checked)) return checked;
  const changes = checked.changes;
  const fieldErrors: Record<string, string[]> = {};
  // Migration 12: turns adjustments (checked again by the database).
  const turns: Record<string, number> = {};
  const turnIds = Object.keys(input.turns ?? {});
  if (turnIds.length > 200 || !turnIds.every((id) => uuidSchema.safeParse(id).success)) return { error: "Reload the page and try again." };
  for (const id of turnIds) {
    const amount = parseTurns(String(input.turns![id]));
    if (amount === null) fieldErrors[`${VALUE_FIELD}${id}`] = ["Enter the turns as a number with at most two decimals."];
    else if (amount !== 0) turns[id] = amount;
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: Object.values(fieldErrors)[0][0] };

  const { data, error } = Object.keys(turns).length
    ? await supabase.rpc("save_suspension_configuration", {
        p_sled_id: sledId.data,
        p_base_revision_id: base.data as string,
        p_changes: changes,
        p_ski_model: (input.ski ?? null) as string,
        p_carbide_length: (input.carbide ?? null) as string,
        p_note: (meta.data.note ?? null) as string,
        p_odometer_mi: (meta.data.odometer ?? null) as number,
        p_engine_hours: (meta.data.engineHours ?? null) as number,
        p_idempotency_key: meta.data.idempotencyKey,
        p_turns: turns,
      })
    : await supabase.rpc("save_suspension_configuration", {
        p_sled_id: sledId.data,
        ...(base.data ? { p_base_revision_id: base.data } : {}),
        p_changes: changes,
        ...(input.ski ? { p_ski_model: input.ski } : {}),
        ...(input.carbide ? { p_carbide_length: input.carbide } : {}),
        ...(meta.data.note ? { p_note: meta.data.note } : {}),
        ...(meta.data.odometer != null ? { p_odometer_mi: meta.data.odometer } : {}),
        ...(meta.data.engineHours != null ? { p_engine_hours: meta.data.engineHours } : {}),
        p_idempotency_key: meta.data.idempotencyKey,
      });
  const saved = data as { revision_id?: string; config_number?: number } | null;
  if (error || !saved?.revision_id) {
    if (isSchemaMissing(error)) return { error: SCHEMA_MISSING };
    return { error: suspensionErrorMessage(error, "configuration") };
  }
  refresh();
  return { ok: true, id: saved.revision_id, configNumber: saved.config_number, savedAt: Date.now() };
}

/** Quick Tune: save several changed values at once as the next configuration. */
export async function saveConfiguration(input: ConfigurationInput): Promise<SuspensionActionState> {
  return saveConfigurationCore({ ...input, ski: null, carbide: null });
}

/**
 * Document the actual measurement of a setting on the active Trail after turns
 * (Migration 12): no new Trail; clears Measurement Needed only. Repeating with
 * another value is a correction (every record is kept). Owners, editors and
 * mechanics.
 */
export async function recordMeasurement(input: { revisionId: string; settingId: string; value: string }): Promise<SuspensionActionState> {
  await signedInUser();
  const revisionId = uuidSchema.safeParse(input.revisionId);
  const settingId = uuidSchema.safeParse(input.settingId);
  if (!revisionId.success || !settingId.success) return { error: "Reload the page and try again." };
  const supabase = await createClient();
  const { data: setting } = await supabase.from("suspension_settings").select("name").eq("id", settingId.data).maybeSingle();
  if (!setting) return { error: "Setting not found. Reload the page and try again." };
  const check = checkSettingValue("number", input.value, setting.name);
  if (!check.ok) return { fieldErrors: { [`${VALUE_FIELD}${settingId.data}`]: [check.error] }, error: check.error };
  if (check.value === null) return { error: `Enter the measurement for ${setting.name}.` };
  const { data, error } = await supabase.rpc("record_suspension_measurement", {
    p_revision_id: revisionId.data,
    p_setting_id: settingId.data,
    p_value: check.value,
  });
  if (error || !data) {
    if (isSchemaMissing(error)) return { error: SCHEMA_MISSING };
    return { error: suspensionErrorMessage(error, "configuration") };
  }
  refresh();
  return { ok: true, id: revisionId.data, savedAt: Date.now() };
}

/**
 * Change the installed skis and/or carbides (after the user confirmed): the
 * next configuration keeps every suspension value and records the new
 * equipment; it becomes active. Earlier configurations keep theirs.
 */
export async function changeEquipment(input: {
  sledId: string;
  baseRevisionId: string | null;
  ski: string;
  carbide: string;
  idempotencyKey: string;
}): Promise<SuspensionActionState> {
  if (!isSkiModel(input.ski)) return { error: "Choose a ski model." };
  if (!isCarbideLength(input.carbide)) return { error: "Choose a carbide length." };
  return saveConfigurationCore({ ...input, changes: {} });
}

/**
 * The Record adjustment form (Suspension Map, snowmobile page, Garage Board):
 * values typed per setting; only those that differ from the active
 * configuration are sent.
 */
export async function saveAdjustment(_prev: SuspensionActionState, formData: FormData): Promise<SuspensionActionState> {
  await signedInUser();
  const sledId = idFrom(formData, "sledId");
  if (!sledId) return { error: "Snowmobile not found. Reload the page and try again." };
  const baseRevisionId = idFrom(formData, "baseRevisionId");
  const meta = formValues(formData, ["note", "odometer", "engineHours", "idempotencyKey"] as const);
  const typed: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith(VALUE_FIELD) && typeof value === "string") typed[key.slice(VALUE_FIELD.length)] = value;
  }
  const values = { ...meta, ...Object.fromEntries(Object.entries(typed).map(([id, v]) => [`${VALUE_FIELD}${id}`, v])) };
  const parsed = adjustmentSchema.safeParse(meta);
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values };

  const supabase = await createClient();
  let current: ReturnType<typeof parseSnapshot> = {};
  if (baseRevisionId) {
    const { data: base } = await supabase
      .from("suspension_revisions")
      .select("setting_values")
      .eq("id", baseRevisionId)
      .eq("sled_id", sledId)
      .maybeSingle();
    if (!base) return { error: "The active configuration was changed by someone else. Reload it and try again.", values };
    current = parseSnapshot(base.setting_values);
    // Migration 12: a measurement documented on that Trail is its current value.
    const { data: documented, error: documentedError } = await supabase
      .from("sled_trail_settings")
      .select("setting_id, measurement")
      .eq("revision_id", baseRevisionId)
      .not("measurement", "is", null);
    if (documentedError && !isSchemaMissing(documentedError)) return failed(documentedError, "revision", { values });
    for (const d of documented ?? []) {
      if (d.measurement != null)
        current[d.setting_id] = {
          ...(current[d.setting_id] ?? { name: "", zone: "rear_general", unit: null, type: "number" }),
          value: d.measurement,
        };
    }
  }
  const { data: settingRows, error: settingsError } = await supabase
    .from("suspension_settings")
    .select("id, name, value_type")
    .eq("sled_id", sledId)
    .is("deleted_at", null);
  if (settingsError) return failed(settingsError, "revision", { values });
  const settings = new Map((settingRows ?? []).map((s) => [s.id, s]));

  const edited: Record<string, string | null> = {};
  const fieldErrors: Record<string, string[]> = {};
  for (const [id, value] of Object.entries(typed)) {
    const setting = settings.get(id);
    if (!setting) continue;
    const check = checkSettingValue(setting.value_type as SettingValueType, value, setting.name);
    if (check.ok) edited[id] = check.value;
    else fieldErrors[`${VALUE_FIELD}${id}`] = [check.error];
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors, values };

  const changes = changedValues(current, edited);
  if (!Object.keys(changes).length) return { error: "Nothing changed. Change at least one value to save an adjustment.", values };
  const result = await saveConfigurationCore({
    sledId,
    baseRevisionId,
    changes,
    note: parsed.data.note ?? null,
    odometer: parsed.data.odometer ?? null,
    engineHours: parsed.data.engineHours ?? null,
    idempotencyKey: parsed.data.idempotencyKey,
  });
  return result.ok ? result : { ...result, values };
}

/**
 * Make an earlier configuration active. Never creates one. If it was saved with
 * other skis or carbides, `equipmentInstalled` must confirm the user has
 * fitted them (the installed equipment then follows). Owners, editors and mechanics.
 */
export async function activateConfiguration(revisionId: string, equipmentInstalled: boolean): Promise<SuspensionActionState> {
  await signedInUser();
  if (!uuidSchema.safeParse(revisionId).success) return { error: "Configuration not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("activate_suspension_configuration", {
    p_revision_id: revisionId,
    p_equipment_installed: equipmentInstalled === true,
  });
  if (error) {
    if (isSchemaMissing(error)) return { error: SCHEMA_MISSING };
    return { error: suspensionErrorMessage(error, "configuration") };
  }
  const result = data as { config_number?: number } | null;
  refresh();
  return { ok: true, id: revisionId, configNumber: result?.config_number, savedAt: Date.now() };
}

// ---------------------------------------------------------------------------
// Ride evaluations (several per configuration; never a new configuration)
// ---------------------------------------------------------------------------

/** Add a ride evaluation to a configuration, or edit one (owners and editors any, mechanics their own). */
export async function saveFeedback(_prev: SuspensionActionState, formData: FormData): Promise<SuspensionActionState> {
  await signedInUser();
  const raw = formValues(formData, ["rating", "riddenOn", "note", "highTemp"] as const);
  const conditions = formData.getAll("conditions").filter((c): c is string => typeof c === "string");
  const values = { ...raw, conditions: conditions.join(",") };
  const parsed = feedbackSchema.safeParse({ ...raw, conditions });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error), values };
  const dateError = futureDateError(parsed.data.riddenOn, formData.get("timeZone"));
  if (dateError) return { fieldErrors: { riddenOn: [dateError] }, values };
  const fields = {
    rating: parsed.data.rating,
    ridden_on: parsed.data.riddenOn,
    conditions: parsed.data.conditions,
    high_temp_f: parsed.data.highTemp ?? null,
    note: parsed.data.note ?? null,
  };
  const supabase = await createClient();

  const feedbackId = idFrom(formData, "feedbackId");
  if (feedbackId) {
    const version = versionFrom(formData);
    if (!version) return { error: "Reload the page and try again.", values };
    const { data, error } = await supabase
      .from("suspension_feedback")
      .update({ ...fields, version })
      .eq("id", feedbackId)
      .select("id")
      .maybeSingle();
    if (error || !data) return isSchemaMissing(error) ? { error: SCHEMA_MISSING, values } : failed(error, "feedback", { values });
    return done(feedbackId);
  }

  const revisionId = idFrom(formData, "revisionId");
  const sledId = idFrom(formData, "sledId");
  if (!revisionId || !sledId) return { error: "Configuration not found. Reload the page and try again." };
  const { data, error } = await supabase
    .from("suspension_feedback")
    .insert({ revision_id: revisionId, sled_id: sledId, ...fields })
    .select("id")
    .single();
  if (error || !data) return isSchemaMissing(error) ? { error: SCHEMA_MISSING, values } : failed(error, "feedback", { values });
  return done(data.id);
}

/**
 * Bring removed feedback back (within 30 days), unchanged: author, ride date,
 * rating, note and revision stay as they were. Owners and editors. The page
 * only offers feedback whose revision is still in the history; feedback that
 * went to Recently Deleted with its setup comes back with the setup.
 */
export async function restoreFeedback(feedbackId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_feedback", feedbackId, version, false, "feedback");
}

/** Remove feedback (Recently Deleted). Owners and editors. */
export async function deleteFeedback(feedbackId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_feedback", feedbackId, version, true, "feedback");
}

// ---------------------------------------------------------------------------
// Photos (the file is uploaded from the browser with the user's own session;
// this records it). Reference photos: owners and editors. Adjustment photos:
// owners, editors and mechanics. Both refuse while the photo-upload feature
// flag is off (lib/suspension/photo-flag.ts); removing photos still works.
// ---------------------------------------------------------------------------
const PHOTO_UPLOADS_OFF = "Adding photos is turned off for now.";
const LEGACY_PHOTOS_OFF = "Reference and adjustment photos can no longer be added. Use measurement photos instead.";

export type PhotoRoom = { error?: string; room: number; canRemoveFiles: boolean };

/**
 * Checked BEFORE any file is uploaded, so an upload that the database would
 * refuse afterwards (parent removed, no permission, already 6 photos) never
 * leaves a file behind. Returns how many more photos fit, and whether this
 * user may remove files (owners and editors; storage policy), which decides
 * whether a file can be cleaned up if saving its record still fails.
 */
export async function prepareSuspensionPhotos(sledId: string, parent: { kind: "setting" | "revision"; id: string }): Promise<PhotoRoom> {
  await signedInUser();
  void sledId;
  void parent;
  // Measurement photos (Migration 10) replace reference and adjustment photos: none are added any more,
  // whatever the photo-upload flag says. Existing ones stay viewable and removable.
  return { error: LEGACY_PHOTOS_OFF, room: 0, canRemoveFiles: false };
}

/** Refused: reference and adjustment photos are no longer added (see prepareSuspensionPhotos). */
export async function addSuspensionPhoto(
  sledId: string,
  parent: { kind: "setting" | "revision"; id: string },
  path: string,
  position: number,
): Promise<SuspensionActionState> {
  await signedInUser();
  void [sledId, parent, path, position];
  return { error: LEGACY_PHOTOS_OFF };
}

// ---------------------------------------------------------------------------
// Measurement photos (Migration 10): up to 2 per setting per configuration.
// Never creates a configuration or changes values, numbers or the active
// one. The file is uploaded from the browser into the configuration's
// folder; these record it. Add: owners, editors, mechanics. Replace and
// remove: owners and editors. Adding and replacing need the photo-upload
// feature flag; removing doesn't.
// ---------------------------------------------------------------------------
export type MeasurementPhotoCheck = { error?: string; canRemoveFiles: boolean };

/**
 * Checked BEFORE a file is uploaded: the configuration and setting still
 * exist, the user may add (or replace), and there's room (2 at most) unless
 * replacing.
 */
export async function prepareMeasurementPhoto(
  sledId: string,
  revisionId: string,
  settingId: string,
  replacing: boolean,
): Promise<MeasurementPhotoCheck> {
  const user = await signedInUser();
  const none = (error: string): MeasurementPhotoCheck => ({ error, canRemoveFiles: false });
  if (!suspensionPhotoUploadsEnabled()) return none(PHOTO_UPLOADS_OFF);
  if (![sledId, revisionId, settingId].every((id) => uuidSchema.safeParse(id).success)) return none("Photo not found.");
  const sled = await getSled(sledId, user.id);
  if (!sled) return none("Snowmobile not found.");
  const can = suspensionCapabilities(sled.role, { photoUploads: true });
  if (replacing ? !can.canReplaceMeasurementPhotos : !can.canAddMeasurementPhotos) {
    return none(replacing ? "Only the owner or an editor can replace photos." : "You can't add photos here.");
  }
  const supabase = await createClient();
  const [{ data: revision }, { data: setting }] = await Promise.all([
    supabase.from("suspension_revisions").select("id").eq("id", revisionId).eq("sled_id", sledId).is("deleted_at", null).maybeSingle(),
    supabase.from("suspension_settings").select("id").eq("id", settingId).eq("sled_id", sledId).is("deleted_at", null).maybeSingle(),
  ]);
  if (!revision || !setting) return none("This was removed meanwhile. Reload the page and try again.");
  if (!replacing) {
    const { count, error } = await supabase
      .from("sled_measurement_photos")
      .select("id", { count: "exact", head: true })
      .eq("revision_id", revisionId)
      .eq("setting_id", settingId)
      .is("deleted_at", null);
    if (error) return none(isSchemaMissing(error) ? SCHEMA_MISSING : "Something went wrong. Please try again.");
    if ((count ?? 0) >= MAX_MEASUREMENT_PHOTOS) {
      // Migration 12: a new photo may take the place of an outdated previous-Trail photo.
      const { count: outdated } = await supabase
        .from("sled_measurement_photos")
        .select("id", { count: "exact", head: true })
        .eq("revision_id", revisionId)
        .eq("setting_id", settingId)
        .is("deleted_at", null)
        .not("carried_from_id", "is", null)
        .eq("outdated", true);
      if (!outdated) return none(`At most ${MAX_MEASUREMENT_PHOTOS} photos per measurement.`);
    }
  }
  return { canRemoveFiles: can.canRemove };
}

const pathFor = (sledId: string, revisionId: string, path: string) => PHOTO_PATH.test(path) && path.startsWith(`${sledId}/${revisionId}/`);

/** Record an uploaded file as the next photo of a measurement on one configuration. */
export async function addMeasurementPhoto(
  sledId: string,
  revisionId: string,
  settingId: string,
  path: string,
): Promise<SuspensionActionState> {
  await signedInUser();
  if (!suspensionPhotoUploadsEnabled()) return { error: PHOTO_UPLOADS_OFF };
  if (![sledId, revisionId, settingId].every((id) => uuidSchema.safeParse(id).success)) return { error: "Photo not found." };
  if (!pathFor(sledId, revisionId, path)) return { error: "That photo can't be used." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_suspension_measurement_photo", {
    p_revision_id: revisionId,
    p_setting_id: settingId,
    p_path: path,
  });
  const saved = data as { id?: string } | null;
  if (error || !saved?.id) return isSchemaMissing(error) ? { error: SCHEMA_MISSING } : failed(error, "photo");
  return done(saved.id);
}

/** Replace one photo of one configuration with an uploaded file (other configurations keep theirs). Owners and editors. */
export async function replaceMeasurementPhoto(
  sledId: string,
  revisionId: string,
  photoId: string,
  version: number,
  path: string,
): Promise<SuspensionActionState> {
  await signedInUser();
  if (!suspensionPhotoUploadsEnabled()) return { error: PHOTO_UPLOADS_OFF };
  if (!uuidSchema.safeParse(photoId).success || !validVersion(version)) return { error: "Reload the page and try again." };
  if (!pathFor(sledId, revisionId, path)) return { error: "That photo can't be used." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("replace_suspension_measurement_photo", {
    p_photo_id: photoId,
    p_version: version,
    p_path: path,
  });
  const saved = data as { id?: string } | null;
  if (error || !saved?.id) return isSchemaMissing(error) ? { error: SCHEMA_MISSING } : failed(error, "photo");
  return done(saved.id);
}

/** Remove one photo of one configuration (Recently Deleted; the file stays for other configurations). Owners and editors. */
export async function removeMeasurementPhoto(photoId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("sled_measurement_photos", photoId, version, true, "photo");
}

/** Remove a photo (Recently Deleted, like other records). Owners and editors. */
export async function removeSuspensionPhoto(photoId: string, version: number): Promise<SuspensionActionState> {
  return setDeleted("suspension_photos", photoId, version, true, "photo");
}
