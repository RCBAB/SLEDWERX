"use client";

import { Keyboard, KeyboardOff, Monitor } from "lucide-react";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { cn } from "@/components/ui/cn";
import {
  settingsFromSnapshot,
  settingsSnapshot,
  subscribeSettings,
  writeSettings,
  type GarageModeSettings,
} from "@/lib/keyboard/garage-mode";

import { TouchKeyboard } from "./touch-keyboard";

/** Garage Mode on this device, and its keyboard switch. Off while rendering on the server. */
export function useGarageMode(): GarageModeSettings & { setOn: (on: boolean) => void; setKeyboard: (on: boolean) => void } {
  const snapshot = useSyncExternalStore(subscribeSettings, settingsSnapshot, () => "01");
  const setOn = useCallback((on: boolean) => writeSettings({ on }), []);
  const setKeyboard = useCallback((keyboard: boolean) => writeSettings({ keyboard }), []);
  return { ...settingsFromSnapshot(snapshot), setOn, setKeyboard };
}

/**
 * Mounted once in the root layout: while Garage Mode is on for this device,
 * the on-screen keyboard serves every page and dialog (sign-in included), and
 * <html data-garage-mode> lets styles adapt. Nothing renders otherwise.
 */
export function GarageModeRoot() {
  const { on, keyboard } = useGarageMode();
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.dataset.garageMode = "on";
    else delete root.dataset.garageMode;
  }, [on]);
  return on && keyboard ? <TouchKeyboard /> : null;
}

/**
 * Switches Garage Mode on or off for this device, from any page (the app
 * header, the sign-in pages, admin). While it is on, the keyboard can be
 * switched off and on beside it.
 */
export function GarageModeToggle({ className }: { className?: string }) {
  const { on, keyboard, setOn, setKeyboard } = useGarageMode();
  const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  return (
    <div className={cn("flex items-center gap-1", className)} data-testid="garage-mode-toggle">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => setOn(!on)}
        title={on ? "Garage Mode is on for this device" : "Switch on Garage Mode for this device (on-screen keyboard)"}
        className={cn(
          button,
          on ? "bg-primary/20 text-foreground ring-1 ring-primary" : "text-muted hover:bg-white/5 hover:text-foreground",
        )}
      >
        <Monitor aria-hidden className="size-4" />
        <span className="sr-only md:not-sr-only">Garage Mode{on ? ": On" : ""}</span>
      </button>
      {on ? (
        <button
          type="button"
          aria-pressed={keyboard}
          aria-label={`Keyboard: ${keyboard ? "On" : "Off"}`}
          onClick={() => setKeyboard(!keyboard)}
          className={cn(button, "text-muted hover:bg-white/5 hover:text-foreground")}
        >
          {keyboard ? <Keyboard aria-hidden className="size-4" /> : <KeyboardOff aria-hidden className="size-4" />}
          <span className="sr-only md:not-sr-only">Keyboard: {keyboard ? "On" : "Off"}</span>
        </button>
      ) : null}
    </div>
  );
}
