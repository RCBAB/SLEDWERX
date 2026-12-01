"use client";

import { Minus, Move, Plus, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import {
  CARD_SHAPES,
  COVER_ZOOM,
  COVER_ZOOM_POSITION,
  DEFAULT_FRAMING,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
  isDefaultFraming,
  panFraming,
  sameFraming,
  sliderZoom,
  zoomFraming,
  type PhotoFraming,
} from "@/lib/sleds/framing";

import { FramedPhotoImage, SledPhoto } from "./sled-photo";

/** A square 48 px control, like the Quick Tune − / + buttons. */
const SQUARE =
  "inline-flex size-12 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-foreground hover:bg-white/10 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Adjust photo (development plan item 5): drag the photo (mouse or finger) to
 * position it, zoom (0.25x to 3x; 1.0x covers the card, as originally) with a
 * pinch, the mouse wheel, the slider or − / +, and choose Custom or Fit
 * (switching keeps the Custom framing). Previews show it in all three card
 * shapes, with the same framing calculations as every card. Nothing is
 * saved until Save; Cancel leaves the saved framing as it was. Every control
 * is a large touch target, so it works on the garage touchscreen.
 */
export function PhotoFramingEditor({
  url,
  alt,
  initial,
  saveLabel = "Save",
  onCancel,
  onSave,
}: {
  url: string;
  alt: string;
  initial: PhotoFraming;
  saveLabel?: string;
  onCancel: () => void;
  /** Returns an error message, or null when saved. */
  onSave: (framing: PhotoFraming) => Promise<string | null> | string | null;
}) {
  const [framing, setFraming] = useState<PhotoFraming>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const natural = useRef({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  // The latest framing for pointer and wheel handlers (every change goes through update()).
  const current = useRef(framing);
  const fill = framing.fit === "fill";

  const update = (next: PhotoFraming) => {
    current.current = next;
    setFraming(next);
  };
  const pan = (dx: number, dy: number) => {
    const box = frame.current?.getBoundingClientRect();
    if (box) update(panFraming(current.current, dx, dy, box, natural.current));
  };
  const zoomBy = (delta: number) => update(zoomFraming(current.current, current.current.zoom + delta));

  // Mouse wheel (or trackpad) zooms the photo, not the page, in Custom: in
  // proportion to the scroll, so it is smooth across the whole range.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (current.current.fit !== "fill") return;
      event.preventDefault();
      const delta = Math.max(-100, Math.min(100, event.deltaY));
      update(zoomFraming(current.current, current.current.zoom * Math.exp(-delta * 0.0015)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!fill) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) pinch.current = { distance: distance(), zoom: current.current.zoom };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const last = pointers.current.get(event.pointerId);
    if (!last || !fill) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current?.distance) {
      update(zoomFraming(current.current, (pinch.current.zoom * distance()) / pinch.current.distance));
    } else if (pointers.current.size === 1) {
      pan(event.clientX - last.x, event.clientY - last.y);
    }
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  // Arrow keys and + / − for a physical keyboard (not needed on the touchscreen).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!fill) return;
    const step = 12;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) pan(...moves[event.key]);
    else if (event.key === "+" || event.key === "=") zoomBy(ZOOM_STEP);
    else if (event.key === "-") zoomBy(-ZOOM_STEP);
    else return;
    event.preventDefault();
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const problem = await onSave(framing);
      if (problem) setError(problem);
    } catch {
      setError("Couldn't reach SledWerx. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="photo-framing-editor" data-fit={framing.fit}>
      <div
        ref={frame}
        role="application"
        aria-label={`${alt}: ${fill ? "drag to position the photo, pinch or scroll to zoom" : "the whole photo is shown"}`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        className={cn(
          "relative mx-auto aspect-[16/10] w-full touch-none select-none overflow-hidden rounded-xl bg-gradient-to-br from-white/[0.06] to-white/[0.02] ring-1 ring-white/15",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
          fill ? "cursor-grab active:cursor-grabbing" : "cursor-default",
        )}
        // On a short screen (the garage touchscreen) the frame is narrower, so the whole editor fits.
        style={{ maxWidth: "calc(27dvh * 1.6)" }}
        data-testid="framing-frame"
      >
        <FramedPhotoImage
          url={url}
          alt=""
          framing={framing}
          onNaturalSize={(size) => {
            natural.current = size;
          }}
        />
        {fill ? (
          <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-sm font-semibold text-white">
            <Move aria-hidden className="size-4" />
            Drag to position
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-1 ring-1 ring-white/10" role="group" aria-label="Custom or Fit">
        {(
          [
            ["fill", "Custom", "Position and zoom"],
            ["fit", "Fit", "Whole photo"],
          ] as const
        ).map(([fit, label, hint]) => (
          <button
            key={fit}
            type="button"
            aria-pressed={framing.fit === fit}
            onClick={() => update({ ...framing, fit })}
            className={cn(
              "flex min-h-14 flex-col items-center justify-center rounded-lg px-3 font-semibold",
              framing.fit === fit ? "bg-primary text-white" : "text-muted hover:text-foreground",
            )}
          >
            <span className="text-base">{label}</span>
            <span className={cn("text-xs font-medium", framing.fit === fit ? "text-white/80" : "text-muted")}>{hint}</span>
          </button>
        ))}
      </div>

      {/* Zoom belongs to Custom only: in Fit the whole photo is shown, so the controls are hidden. */}
      {fill ? (
        <div className="flex items-center gap-3" data-testid="framing-zoom-controls">
          <button
            type="button"
            className={SQUARE}
            onClick={() => zoomBy(-ZOOM_STEP)}
            disabled={framing.zoom <= MIN_ZOOM}
            aria-label="Zoom out"
          >
            <Minus aria-hidden className="size-5" />
          </button>
          <div className="min-w-0 flex-1">
            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.01}
              value={framing.zoom}
              onChange={(event) => update(zoomFraming(framing, sliderZoom(Number(event.target.value))))}
              aria-label="Zoom"
              aria-valuetext={`${framing.zoom.toFixed(2)} times${framing.zoom === COVER_ZOOM ? ", covers the card" : ""}`}
              className="block h-10 w-full cursor-pointer accent-[var(--color-primary)]"
            />
            {/* 1.0x, the original look (the photo exactly covers the card), marked under the slider. */}
            <div className="relative h-7" aria-hidden>
              <span
                className="absolute top-0 flex -translate-x-1/2 flex-col items-center text-base font-bold leading-none text-foreground"
                style={{ left: `calc(${COVER_ZOOM_POSITION} * (100% - 16px) + 8px)` }}
                data-testid="framing-cover-mark"
              >
                <span className="h-2 w-0.5 rounded bg-current" />
                <span className="mt-0.5">1×</span>
              </span>
            </div>
          </div>
          <button
            type="button"
            className={SQUARE}
            onClick={() => zoomBy(ZOOM_STEP)}
            disabled={framing.zoom >= MAX_ZOOM}
            aria-label="Zoom in"
          >
            <Plus aria-hidden className="size-5" />
          </button>
          <span className="w-16 shrink-0 text-right text-base font-semibold tabular-nums" data-testid="framing-zoom">
            {framing.zoom.toFixed(2)}×
          </span>
        </div>
      ) : (
        <p className="text-sm text-muted" data-testid="framing-fit-note">
          Fit shows the whole photo. Choose Custom to position and zoom it.
        </p>
      )}

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">How it looks on cards</p>
        <div className="grid grid-cols-3 gap-3" data-testid="framing-previews">
          {CARD_SHAPES.map((shape) => (
            <figure key={shape.id} className="min-w-0 space-y-1" data-shape={shape.id}>
              <SledPhoto
                url={url}
                alt={`${alt} on ${shape.label}`}
                framing={framing}
                className={cn("w-full rounded-lg ring-1 ring-white/10", shape.className)}
              />
              <figcaption className="text-xs text-muted">{shape.label}</figcaption>
            </figure>
          ))}
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {/* In the normal flow (never over the previews); the frame is sized so it stays on screen. */}
      <div className="flex items-center gap-3 border-t border-white/10 pt-4">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          onClick={() => update(DEFAULT_FRAMING)}
          disabled={busy || isDefaultFraming(framing)}
          className="mr-auto px-3"
        >
          <RotateCcw aria-hidden className="size-4" />
          Reset
        </Button>
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" size="lg" onClick={() => void save()} disabled={busy || sameFraming(framing, initial)}>
            {busy ? "Saving…" : saveLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
