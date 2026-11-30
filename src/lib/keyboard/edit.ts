/**
 * The Garage Mode keyboard's editing rules, kept free of the DOM so they can
 * be unit tested. A key edits the field's text at the cursor (or replaces the
 * selection), exactly like typing would. Nothing here keeps or reports what
 * is typed.
 */

/** Which layout a field gets: a number pad (whole or decimal) or a full keyboard (text, email, password). */
export type KeyboardMode = "decimal" | "numeric" | "text" | "email" | "password";

export type EditState = { value: string; start: number; end: number };

export type KeyAction =
  | { kind: "char"; char: string }
  | { kind: "backspace" }
  | { kind: "clear" }
  | { kind: "negate" }
  | { kind: "left" }
  | { kind: "right" }
  | { kind: "selectAll" };

/** Whether a mode uses the number pad (otherwise the full keyboard). */
export const isNumberPad = (mode: KeyboardMode) => mode === "decimal" || mode === "numeric";

/**
 * Whether a number field takes negative values, so the number pad offers a
 * ± key. Opt-in per field (data-allow-negative="true"): suspension values and
 * the ride temperature use it; mileage, hours and other numbers never get it.
 */
export function allowsNegative(el: { dataset?: Record<string, string | undefined> }): boolean {
  return el.dataset?.allowNegative === "true";
}

/** Which keyboard a field gets, or null for fields with their own touch controls. */
export function keyboardModeFor(el: {
  tagName: string;
  type?: string;
  inputMode?: string;
  readOnly?: boolean;
  disabled?: boolean;
  dataset?: Record<string, string | undefined>;
}): KeyboardMode | null {
  if (el.readOnly || el.disabled) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea") return "text";
  if (tag !== "input") return null;
  const type = (el.type || "text").toLowerCase();
  if (!["text", "search", "email", "url", "tel", "number", "password"].includes(type)) return null;
  if (type === "password") return "password";
  // While the keyboard is showing, the field's inputmode is "none"; the original is kept here.
  const inputMode = (el.dataset?.wallKeyboardInputmode ?? el.inputMode ?? "").toLowerCase();
  if (inputMode === "decimal") return "decimal";
  if (inputMode === "numeric" || type === "number" || type === "tel") return "numeric";
  if (inputMode === "email" || type === "email") return "email";
  return "text";
}

/** Whether a character may be typed in this mode, given the text it would go into. */
export function allowedChar(mode: KeyboardMode, char: string, valueWithoutSelection: string): boolean {
  if (!isNumberPad(mode)) return true;
  if (/^[0-9]$/.test(char)) return true;
  if (mode === "decimal" && char === ".") return !valueWithoutSelection.includes(".");
  return false;
}

export function applyKey(state: EditState, action: KeyAction, mode: KeyboardMode, maxLength?: number): EditState {
  const start = Math.max(0, Math.min(state.start, state.value.length));
  const end = Math.max(start, Math.min(state.end, state.value.length));
  const before = state.value.slice(0, start);
  const after = state.value.slice(end);

  if (action.kind === "clear") return { value: "", start: 0, end: 0 };
  if (action.kind === "selectAll") return { value: state.value, start: 0, end: state.value.length };
  // Arrows: a selection collapses to its start (left) or end (right); otherwise one character.
  if (action.kind === "left") {
    const caret = start !== end ? start : Math.max(0, start - 1);
    return { value: state.value, start: caret, end: caret };
  }
  if (action.kind === "right") {
    const caret = start !== end ? end : Math.min(state.value.length, end + 1);
    return { value: state.value, start: caret, end: caret };
  }
  // ± flips the sign of the whole number, wherever the cursor is; the cursor stays on the same digit.
  if (action.kind === "negate") {
    if (!isNumberPad(mode)) return { value: state.value, start, end };
    if (state.value.startsWith("-")) return { value: state.value.slice(1), start: Math.max(0, start - 1), end: Math.max(0, end - 1) };
    if (maxLength != null && maxLength >= 0 && state.value.length + 1 > maxLength) return { value: state.value, start, end };
    return { value: `-${state.value}`, start: start + 1, end: end + 1 };
  }
  if (action.kind === "backspace") {
    if (start !== end) return { value: before + after, start, end: start };
    if (start === 0) return { value: state.value, start: 0, end: 0 };
    return { value: before.slice(0, -1) + after, start: start - 1, end: start - 1 };
  }
  if (!allowedChar(mode, action.char, before + after)) return { value: state.value, start, end };
  if (maxLength != null && maxLength >= 0 && (before + action.char + after).length > maxLength) return { value: state.value, start, end };
  // Negative numbers (± fields): the minus stays the first character. A digit or
  // point typed in front of it goes right after it, so "4-12" can't be typed.
  if (isNumberPad(mode) && before === "" && after.startsWith("-")) {
    const value = `-${action.char}${after.slice(1)}`;
    return { value, start: 1 + action.char.length, end: 1 + action.char.length };
  }
  const value = before + action.char + after;
  const caret = start + action.char.length;
  return { value, start: caret, end: caret };
}

export type ShiftState = "off" | "once" | "lock";

/** Shift: one tap for one capital, a second quick tap locks caps, a tap when locked turns it off. */
export function nextShift(current: ShiftState, doubleTap: boolean): ShiftState {
  if (current === "lock") return "off";
  if (current === "once") return doubleTap ? "lock" : "off";
  return "once";
}

/** After typing a letter, a one-time shift is used up. */
export function afterChar(current: ShiftState): ShiftState {
  return current === "once" ? "off" : current;
}
