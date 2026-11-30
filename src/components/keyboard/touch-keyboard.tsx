"use client";

import {
  ArrowBigUp,
  ArrowBigUpDash,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  Delete,
  Keyboard,
  KeyboardOff,
  TextSelect,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/components/ui/cn";
import {
  afterChar,
  allowsNegative,
  applyKey,
  isNumberPad,
  keyboardModeFor,
  nextShift,
  type KeyAction,
  type KeyboardMode,
  type ShiftState,
} from "@/lib/keyboard/edit";

/**
 * SledWerx's on-screen keyboard: one keyboard for the whole app, mounted once
 * (in the root layout) while Garage Mode is on for this device.
 *
 * - Any text, number, email or password field on any page or in any dialog
 *   gets it; the field's own settings pick the layout (number pad, decimal,
 *   ±, email, password, full keyboard). No screen has keyboard code.
 * - Keys never take focus (pointerdown is cancelled), so the field keeps its
 *   cursor; each key edits the field and fires a normal "input" event, so
 *   forms, validation and Save behave exactly as with typing.
 * - While it shows, the field's inputmode is "none" so the system touch
 *   keyboard (Windows, iPad) stays closed; the original is put back after.
 * - Hide (or a physical key press) puts it away and leaves the field focused;
 *   "Show keyboard" or tapping the field brings it back. Done also leaves the
 *   field.
 * - The field (with its message, and a dialog's Save row) is kept above it.
 * - It never stores, logs or sends what is typed (passwords included): keys
 *   only change the field's value, as typing does.
 */

type Editable = HTMLInputElement | HTMLTextAreaElement;

const SAVED_INPUTMODE = "wallKeyboardInputmode"; // data-wall-keyboard-inputmode
/** Date and time fields keep the browser's picker; only the system keyboard is kept away from them. */
const PICKER_TYPES = ["date", "time", "datetime-local", "month", "week"];

const LETTERS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const SYMBOLS = ["1234567890", "-/:;()&@\"'", "#$%+=*!?,."];
/** Every other character on a standard keyboard, and the degree sign. */
const MORE_SYMBOLS = ["[]{}<>^~`°", "_\\|€£¥•§¶·", "#$%+=*!?,."];
type Page = "letters" | "symbols" | "more";

const REPEAT_DELAY_MS = 450;
const REPEAT_EVERY_MS = 70;

function isEditable(el: Element | null): el is Editable {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

function isPicker(el: Element | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && PICKER_TYPES.includes(el.type);
}

function modeOf(el: Editable): KeyboardMode | null {
  if (el.dataset.keyboard === "off") return null;
  return keyboardModeFor({
    tagName: el.tagName,
    type: el instanceof HTMLInputElement ? el.type : undefined,
    inputMode: el.inputMode,
    readOnly: el.readOnly,
    disabled: el.disabled,
    dataset: el.dataset,
  });
}

function suppressSystemKeyboard(el: HTMLInputElement | HTMLTextAreaElement) {
  if (el.dataset[SAVED_INPUTMODE] === undefined) {
    el.dataset[SAVED_INPUTMODE] = el.getAttribute("inputmode") ?? "";
    el.setAttribute("inputmode", "none");
  }
}

function restoreSystemKeyboard(el: HTMLInputElement | HTMLTextAreaElement) {
  const saved = el.dataset[SAVED_INPUTMODE];
  if (saved === undefined) return;
  if (saved) el.setAttribute("inputmode", saved);
  else el.removeAttribute("inputmode");
  delete el.dataset[SAVED_INPUTMODE];
}

/** Sets a field's text the way typing does, so React and the form see a normal input. */
function setFieldValue(el: Editable, value: string, caret: number) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  setSelection(el, caret, caret);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function setSelection(el: Editable, start: number, end: number) {
  try {
    el.setSelectionRange(start, end);
  } catch {
    // Some input types have no selection; the value is still set.
  }
}

function selection(el: Editable) {
  try {
    return { start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length };
  } catch {
    return { start: el.value.length, end: el.value.length };
  }
}

/** The nearest scrolling area of an element (a dialog, the wall display, or the page). */
function scrollerOf(el: Element): Element {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDialogElement) return node;
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Keeps the field, with its label, hint and error, visible above the keyboard,
 * on long pages and in dialogs; in a dialog, its Save row too where it fits.
 */
function reveal(el: Editable, keyboardTop: number) {
  const field = (el.closest("label")?.parentElement as HTMLElement | null) ?? el;
  const scroller = scrollerOf(el);
  const view = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
  const visibleBottom = Math.min(view.bottom, keyboardTop) - 12;
  const visibleTop = view.top + 8;
  const box = field.getBoundingClientRect();
  let by = 0;
  if (box.bottom > visibleBottom) by = box.bottom - visibleBottom;
  if (box.top - by < visibleTop) by = box.top - visibleTop; // A tall field: its top first.
  if (by !== 0) scroller.scrollBy({ top: by });
  const dialog = el.closest("dialog");
  const actions = dialog?.querySelector<HTMLElement>("[data-form-actions]");
  if (dialog && actions) {
    const overlap = field.getBoundingClientRect().bottom - actions.getBoundingClientRect().top;
    if (overlap > 0) dialog.scrollTop += overlap + 12;
  }
}

export function TouchKeyboard() {
  const [target, setTarget] = useState<Editable | null>(null);
  /** A field that is focused while the keyboard is put away ("Show keyboard" brings it back). */
  const [resting, setResting] = useState<Editable | null>(null);
  const [mode, setMode] = useState<KeyboardMode>("text");
  /** The number pad shows ± only for fields that take negative values. */
  const [signed, setSigned] = useState(false);
  const [page, setPage] = useState<Page>("letters");
  const [shift, setShift] = useState<ShiftState>("off");
  const lastShiftTap = useRef(0);
  const panel = useRef<HTMLDivElement>(null);
  const targetRef = useRef<Editable | null>(null);
  const physical = useRef(false);

  const hide = useCallback((keepFocus: boolean) => {
    const el = targetRef.current;
    if (el) restoreSystemKeyboard(el);
    targetRef.current = null;
    setTarget(null);
    setResting(keepFocus && el && document.activeElement === el ? el : null);
  }, []);

  const show = useCallback((el: Editable, nextMode: KeyboardMode) => {
    if (targetRef.current && targetRef.current !== el) restoreSystemKeyboard(targetRef.current);
    suppressSystemKeyboard(el);
    targetRef.current = el;
    setTarget(el);
    setResting(null);
    setMode(nextMode);
    setSigned(allowsNegative(el));
    setPage("letters");
    setShift("off");
  }, []);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const el = event.target as Element | null;
      // Date and time pickers: the browser's own picker, without the system keyboard over it.
      if (isPicker(el)) {
        suppressSystemKeyboard(el);
        return;
      }
      if (!isEditable(el)) return;
      const nextMode = modeOf(el);
      if (!nextMode) return;
      if (physical.current) setResting(el);
      else show(el, nextMode);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (isPicker(event.target as Element | null)) restoreSystemKeyboard(event.target as HTMLInputElement);
      // Wait for focus to land: a key press never moves it, anything else hides the keyboard.
      window.setTimeout(() => {
        const active = document.activeElement;
        if (isEditable(active) && modeOf(active)) return; // focusin handles it
        if (targetRef.current) hide(false);
        setResting(null);
      }, 0);
    };
    // A real key press means a physical keyboard is in use: get out of the way
    // and let it type normally. Esc puts the keyboard away first (a second Esc
    // closes the dialog as usual).
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      if (event.key === "Escape") {
        if (!targetRef.current) return;
        event.preventDefault();
        hide(true);
        return;
      }
      if (["Tab", "Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key)) return;
      if (!isEditable(event.target as Element | null)) return;
      physical.current = true;
      if (targetRef.current) hide(true);
    };
    // Tapping a field (touch or pen) brings the keyboard back after physical typing or Hide.
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      const el = event.target as Element | null;
      if (!isEditable(el)) return;
      physical.current = false;
      const nextMode = modeOf(el);
      if (nextMode && document.activeElement === el) show(el, nextMode);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    // A field already focused when Garage Mode is switched on gets it too.
    const initial = window.setTimeout(() => {
      const active = document.activeElement;
      if (isEditable(active)) {
        const nextMode = modeOf(active);
        if (nextMode) show(active, nextMode);
      }
    }, 0);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      if (targetRef.current) restoreSystemKeyboard(targetRef.current);
      targetRef.current = null;
    };
  }, [hide, show]);

  // Make room: dialogs shrink above the keyboard, pages get bottom space, and
  // the field (with its message and the Save row) is kept in view. The field
  // can disappear without a blur (its dialog closes after Save): then there
  // is nothing to show.
  const container = target?.isConnected ? (target.closest("dialog") ?? document.body) : null;
  const restingContainer = !container && resting?.isConnected ? (resting.closest("dialog") ?? document.body) : null;
  // The keyboard, or the "Show keyboard" bar: either one reserves its space at the bottom.
  const live = Boolean((target && container) || restingContainer);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = panel.current;
    if (!live || !el) {
      delete root.dataset.wallKeyboard;
      root.style.removeProperty("--wall-keyboard-height");
      return;
    }
    const update = () => {
      root.style.setProperty("--wall-keyboard-height", `${el.offsetHeight}px`);
      root.dataset.wallKeyboard = "open";
      const field = targetRef.current ?? resting;
      if (field?.isConnected) reveal(field, el.getBoundingClientRect().top);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      delete root.dataset.wallKeyboard;
      root.style.removeProperty("--wall-keyboard-height");
    };
  }, [target, mode, live, resting]);

  const press = useCallback(
    (action: KeyAction) => {
      const el = targetRef.current;
      if (!el) return;
      const sel = selection(el);
      const maxLength = el.maxLength > 0 ? el.maxLength : undefined;
      const next = applyKey({ value: el.value, ...sel }, action, mode, maxLength);
      if (next.value !== el.value) setFieldValue(el, next.value, next.start);
      else setSelection(el, next.start, next.end);
      if (panel.current) reveal(el, panel.current.getBoundingClientRect().top);
    },
    [mode],
  );

  if (!target || !container) {
    if (!resting || !restingContainer) return null;
    // A slim bar across the bottom (its space is reserved, like the keyboard's,
    // so it never covers a field or a dialog's Save row).
    return createPortal(
      <div
        ref={panel}
        data-testid="keyboard-bar"
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        className="fixed inset-x-0 bottom-0 z-[100] flex select-none justify-end border-t border-white/15 bg-[#14171c] px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2"
      >
        <button
          type="button"
          tabIndex={-1}
          data-testid="show-keyboard"
          aria-label="Show keyboard"
          onClick={() => {
            physical.current = false;
            const nextMode = modeOf(resting);
            if (nextMode) show(resting, nextMode);
          }}
          className="inline-flex h-12 items-center gap-2 rounded-lg bg-primary px-5 text-base font-semibold text-white active:bg-primary-hover"
        >
          <Keyboard aria-hidden className="size-6" />
          Show keyboard
        </button>
      </div>,
      restingContainer,
    );
  }

  const type = (char: string) => {
    press({ kind: "char", char: shift === "off" ? char : char.toUpperCase() });
    setShift(afterChar);
  };
  const done = () => {
    const el = targetRef.current;
    hide(false);
    el?.blur();
  };
  const tapShift = () => {
    const now = Date.now();
    setShift((s) => nextShift(s, now - lastShiftTap.current < 400));
    lastShiftTap.current = now;
  };

  const numberPad = isNumberPad(mode);
  const rows = page === "letters" ? LETTERS : page === "symbols" ? SYMBOLS : MORE_SYMBOLS;
  const backspace = <RepeatKey label="Backspace" onPress={() => press({ kind: "backspace" })} />;

  return createPortal(
    <div
      ref={panel}
      role="group"
      aria-label="On-screen keyboard"
      data-testid="wall-keyboard"
      data-mode={mode}
      data-signed={signed ? "true" : undefined}
      // Keys never take focus, so the field keeps its cursor and nothing blurs.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      className="fixed inset-x-0 bottom-0 z-[100] select-none border-t border-white/15 bg-[#14171c] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-12px_30px_rgba(0,0,0,0.5)]"
    >
      <div className={cn("mx-auto", numberPad ? "max-w-xl" : "max-w-5xl")}>
        <div className="mb-2 flex items-center gap-1.5 sm:gap-2" data-testid="keyboard-tools">
          <Key label="Select all" onPress={() => press({ kind: "selectAll" })} tone="muted" className="h-12 flex-[1.4] text-sm">
            <TextSelect aria-hidden className="size-5" />
            <span className="ml-1.5 hidden sm:inline">Select all</span>
          </Key>
          <Key label="Cursor left" onPress={() => press({ kind: "left" })} tone="muted" className="h-12 flex-1">
            <ChevronLeft aria-hidden className="size-7" />
          </Key>
          <Key label="Cursor right" onPress={() => press({ kind: "right" })} tone="muted" className="h-12 flex-1">
            <ChevronRight aria-hidden className="size-7" />
          </Key>
          <Key label="Hide keyboard" onPress={() => hide(true)} tone="muted" className="h-12 flex-[1.4] text-sm">
            <KeyboardOff aria-hidden className="size-5" />
            <span className="ml-1.5 hidden sm:inline">Hide</span>
          </Key>
        </div>
        {numberPad ? (
          <div className="grid grid-cols-4 gap-2">
            {["7", "8", "9"].map((k) => (
              <Key key={k} label={k} onPress={() => press({ kind: "char", char: k })} />
            ))}
            {backspace}
            {["4", "5", "6"].map((k) => (
              <Key key={k} label={k} onPress={() => press({ kind: "char", char: k })} />
            ))}
            <Key label="Clear" onPress={() => press({ kind: "clear" })} tone="muted">
              Clear
            </Key>
            {["1", "2", "3"].map((k) => (
              <Key key={k} label={k} onPress={() => press({ kind: "char", char: k })} />
            ))}
            <Key label="Done" onPress={done} tone="accent" className="row-span-2 h-auto">
              Done
            </Key>
            {signed ? (
              <Key label="Plus or minus" onPress={() => press({ kind: "negate" })} tone="muted" className="text-2xl">
                ±
              </Key>
            ) : null}
            <Key label="Decimal point" onPress={() => press({ kind: "char", char: "." })} disabled={mode !== "decimal"}>
              .
            </Key>
            <Key label="0" onPress={() => press({ kind: "char", char: "0" })} className={signed ? undefined : "col-span-2"} />
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row, i) => (
              <div key={`${page}-${i}`} className="flex justify-center gap-1.5 sm:gap-2">
                {i === 2 && page === "letters" ? (
                  <Key
                    label={shift === "lock" ? "Caps lock on" : "Shift"}
                    pressed={shift !== "off"}
                    onPress={tapShift}
                    tone="muted"
                    className="flex-[1.5]"
                  >
                    {shift === "lock" ? <ArrowBigUpDash aria-hidden className="size-7" /> : <ArrowBigUp aria-hidden className="size-7" />}
                  </Key>
                ) : null}
                {i === 2 && page !== "letters" ? (
                  <Key
                    label={page === "symbols" ? "More symbols" : "Numbers and symbols"}
                    onPress={() => setPage(page === "symbols" ? "more" : "symbols")}
                    tone="muted"
                    className="flex-[1.5] text-base"
                  >
                    {page === "symbols" ? "#+=" : "123"}
                  </Key>
                ) : null}
                {Array.from(row).map((k) => {
                  const shown = page === "letters" && shift !== "off" ? k.toUpperCase() : k;
                  return (
                    <Key
                      key={k}
                      label={shown}
                      onPress={() => (page === "letters" ? type(k) : press({ kind: "char", char: k }))}
                      className="flex-1"
                    />
                  );
                })}
                {i === 2 ? <div className="flex flex-[1.5]">{backspace}</div> : null}
              </div>
            ))}
            <div className="flex gap-1.5 sm:gap-2">
              <Key
                label={page === "letters" ? "Numbers and symbols" : "Letters"}
                onPress={() => setPage((p) => (p === "letters" ? "symbols" : "letters"))}
                tone="muted"
                className="flex-[1.5]"
              >
                {page === "letters" ? "123" : "ABC"}
              </Key>
              {mode === "email" ? (
                <>
                  <Key label="@" onPress={() => press({ kind: "char", char: "@" })} className="flex-1" />
                  <Key label="Space" onPress={() => press({ kind: "char", char: " " })} className="flex-[3]">
                    Space
                  </Key>
                  <Key label="-" onPress={() => press({ kind: "char", char: "-" })} className="flex-1" />
                  <Key label="_" onPress={() => press({ kind: "char", char: "_" })} className="flex-1" />
                  <Key label="." onPress={() => press({ kind: "char", char: "." })} className="flex-1" />
                </>
              ) : (
                <>
                  <Key label="," onPress={() => press({ kind: "char", char: "," })} className="flex-1" />
                  <Key label="Space" onPress={() => press({ kind: "char", char: " " })} className="flex-[5]">
                    Space
                  </Key>
                  <Key label="." onPress={() => press({ kind: "char", char: "." })} className="flex-1" />
                </>
              )}
              {target instanceof HTMLTextAreaElement ? (
                <Key label="New line" onPress={() => press({ kind: "char", char: "\n" })} tone="muted" className="flex-[1.5]">
                  <CornerDownLeft aria-hidden className="size-7" />
                </Key>
              ) : null}
              <Key label="Done" onPress={done} tone="accent" className="flex-[2]">
                Done
              </Key>
            </div>
          </div>
        )}
        <div className="mt-2 flex items-center text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Keyboard aria-hidden className="size-4" />
            SledWerx keyboard
          </span>
        </div>
      </div>
    </div>,
    container,
  );
}

const KEY_CLASSES = {
  plain: "bg-white/10 text-foreground active:bg-white/20",
  muted: "bg-white/5 text-base text-foreground/90 active:bg-white/15",
  accent: "bg-primary text-lg text-white active:bg-primary-hover",
} as const;

function Key({
  label,
  onPress,
  children,
  className,
  tone = "plain",
  pressed,
  disabled,
}: {
  label: string;
  onPress: () => void;
  children?: ReactNode;
  className?: string;
  tone?: keyof typeof KEY_CLASSES;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      // Not in the tab order: the keyboard is for touch; physical keyboards type directly.
      tabIndex={-1}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        "flex h-16 min-w-0 items-center justify-center rounded-lg text-2xl font-semibold transition-colors active:scale-[0.97] disabled:opacity-30",
        KEY_CLASSES[tone],
        pressed && "ring-2 ring-accent",
        className,
      )}
    >
      {children ?? label}
    </button>
  );
}

/** Backspace: one press per tap, repeating while held (after a short pause). */
function RepeatKey({ label, onPress }: { label: string; onPress: () => void }) {
  const timers = useRef<{ delay?: number; every?: number }>({});
  const pressRef = useRef(onPress);
  useEffect(() => {
    pressRef.current = onPress;
  }, [onPress]);
  const stop = useCallback(() => {
    window.clearTimeout(timers.current.delay);
    window.clearInterval(timers.current.every);
    timers.current = {};
  }, []);
  useEffect(() => stop, [stop]);
  const start = (event: ReactPointerEvent) => {
    event.preventDefault();
    stop();
    pressRef.current();
    timers.current.delay = window.setTimeout(() => {
      timers.current.every = window.setInterval(() => pressRef.current(), REPEAT_EVERY_MS);
    }, REPEAT_DELAY_MS);
  };
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      data-repeat="true"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      // Pointer presses are handled above; a click without a pointer (assistive technology) presses once.
      onClick={(event) => {
        if (event.detail === 0) pressRef.current();
      }}
      className={cn(
        "flex h-16 w-full min-w-0 flex-1 items-center justify-center rounded-lg font-semibold transition-colors active:scale-[0.97]",
        KEY_CLASSES.muted,
      )}
    >
      <Delete aria-hidden className="size-7" />
    </button>
  );
}
