"use client";

import {
  ArrowLeft,
  Circle,
  Download,
  Eraser,
  Highlighter,
  Images,
  Maximize,
  Minimize,
  PaintBucket,
  Palette,
  Pencil,
  PenLine,
  Plus,
  Redo2,
  Save,
  Shapes,
  Smile,
  Snowflake,
  Square,
  Star,
  Heart,
  Trash2,
  Triangle,
  Undo2,
  Minus,
  Stamp,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { Sheet } from "@/components/board/sheet";
import { cn } from "@/components/ui/cn";
import { floodFill, hexToRgba } from "@/lib/draw/fill";
import { drawShape, drawStamp, type ShapeKind, type StampKind } from "@/lib/draw/shapes";
import {
  StorageFullError,
  askToKeepDrawings,
  deleteDrawing,
  drawingFileName,
  drawingLabel,
  getCurrent,
  getDrawing,
  listDrawings,
  putCurrent,
  putDrawing,
  type DrawingSummary,
} from "@/lib/draw/store";

type Tool = "pencil" | "marker" | "highlighter" | "eraser" | "fill" | "shape" | "stamp";
type Point = { x: number; y: number };

const COLORS = [
  "#ef4444", "#f97316", "#facc15", "#22c55e", "#14b8a6", "#3b82f6",
  "#8b5cf6", "#ec4899", "#92400e", "#9ca3af", "#111111", "#ffffff",
];
/** Brush sizes in screen pixels. */
const SIZES = [4, 8, 14, 24, 40];
const MAX_PIXELS = 2_400_000; // keeps fills and saving quick on big screens
const MAX_HISTORY = 30;
const HIGHLIGHTER_ALPHA = 0.4;
const FULL_MESSAGE =
  "This device has run out of room for drawings. Nothing was deleted: download or delete some drawings in the Gallery, then try again.";

function subscribeFullscreen(callback: () => void) {
  document.addEventListener("fullscreenchange", callback);
  return () => document.removeEventListener("fullscreenchange", callback);
}

/** The board's pixel size for a drawing area (sharp on high-density screens, but not huge). */
function boardSize(width: number, height: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = Math.max(1, Math.round(width * dpr));
  let h = Math.max(1, Math.round(height * dpr));
  if (w * h > MAX_PIXELS) {
    const k = Math.sqrt(MAX_PIXELS / (w * h));
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  return { w, h };
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the drawing."))), "image/png"));
}

/** The drawing on its background, optionally scaled down to maxWidth. */
async function flatten(source: CanvasImageSource & { width: number; height: number }, background: string, maxWidth?: number) {
  const k = maxWidth && source.width > maxWidth ? maxWidth / source.width : 1;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(source.width * k));
  out.height = Math.max(1, Math.round(source.height * k));
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return toBlob(out);
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type Confirm =
  | { kind: "clear" }
  | { kind: "switch"; then: { open: string } | { blank: true } }
  | { kind: "delete"; drawing: DrawingSummary }
  | null;

/**
 * Free Draw: a drawing board for Garage Mode. Everything stays on this
 * device (see lib/draw/store.ts); it never reads or changes snowmobile,
 * maintenance or inventory data.
 */
export function FreeDraw({ returnTo }: { returnTo: string }) {
  const router = useRouter();
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);

  const [tool, setTool] = useState<Tool>("marker");
  const [shape, setShape] = useState<ShapeKind>("circle");
  const [stamp, setStamp] = useState<StampKind>("star");
  const [color, setColor] = useState("#3b82f6");
  const [sizeIndex, setSizeIndex] = useState(1);
  const [background, setBackgroundState] = useState("#ffffff");
  const [board, setBoard] = useState<{ w: number; h: number } | null>(null);
  const [display, setDisplay] = useState<{ w: number; h: number } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [drawingId, setDrawingId] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [gallery, setGallery] = useState<DrawingSummary[] | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);

  const fullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement != null, () => false);
  const canFullscreen = useSyncExternalStore(() => () => {}, () => Boolean(document.fullscreenEnabled), () => false);

  // Latest values for event handlers and saving.
  const live = useRef({ background, drawingId, unsaved, board });
  useLayoutEffect(() => {
    live.current = { background, drawingId, unsaved, board };
  });
  const history = useRef<{ items: Promise<Blob>[]; index: number }>({ items: [], index: -1 });
  const stroke = useRef<{ id: number; points: Point[]; last: Point; width: number; start: Point } | null>(null);
  const restoring = useRef(Promise.resolve());
  const saveTimer = useRef(0);
  const warnedFull = useRef(false);

  const say = useCallback((tone: "ok" | "error", text: string) => setMessage({ tone, text }), []);

  // ---- Keeping the current drawing on this device ---------------------------------------------

  const keepCurrent = useCallback(async () => {
    window.clearTimeout(saveTimer.current);
    const { items, index } = history.current;
    const { board: size, background: bg, drawingId: id, unsaved: changed } = live.current;
    if (!size || index < 0) return;
    try {
      await putCurrent({ width: size.w, height: size.h, background: bg, image: await items[index], drawingId: id, unsaved: changed });
      warnedFull.current = false;
    } catch (error) {
      if (warnedFull.current) return;
      warnedFull.current = true;
      say("error", error instanceof StorageFullError ? FULL_MESSAGE : "This browser can't keep drawings on this device. Use Download to keep a copy.");
    }
  }, [say]);

  const keepSoon = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void keepCurrent(), 600);
  }, [keepCurrent]);

  // Leaving the page or the app: keep it now.
  useEffect(() => {
    const now = () => void keepCurrent();
    const onHide = () => document.visibilityState === "hidden" && now();
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", onHide);
      now();
    };
  }, [keepCurrent]);

  // ---- History (undo / redo) --------------------------------------------------------------------

  const resetHistory = useCallback(() => {
    history.current = { items: [toBlob(canvasRef.current!)], index: 0 };
    setCanUndo(false);
    setCanRedo(false);
  }, []);

  /** After every change to the drawing: remember it for undo and keep it on the device. */
  const commit = useCallback(() => {
    const h = history.current;
    const items = h.items.slice(0, h.index + 1);
    items.push(toBlob(canvasRef.current!));
    while (items.length > MAX_HISTORY) items.shift();
    history.current = { items, index: items.length - 1 };
    setCanUndo(items.length > 1);
    setCanRedo(false);
    setUnsaved(true);
    live.current.unsaved = true;
    keepSoon();
  }, [keepSoon]);

  const paintBlob = useCallback(async (blob: Blob) => {
    const canvas = canvasRef.current!;
    const bitmap = await createImageBitmap(blob);
    const ctx = canvas.getContext("2d")!;
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    bitmap.close();
  }, []);

  const step = useCallback(
    (delta: -1 | 1) => {
      restoring.current = restoring.current.then(async () => {
        const h = history.current;
        const next = h.index + delta;
        if (next < 0 || next >= h.items.length) return;
        h.index = next;
        setCanUndo(next > 0);
        setCanRedo(next < h.items.length - 1);
        try {
          await paintBlob(await h.items[next]);
        } catch {
          // A missing step leaves the board as it is.
        }
        setUnsaved(true);
        live.current.unsaved = true;
        keepSoon();
      });
    },
    [paintBlob, keepSoon],
  );

  // ---- Loading -----------------------------------------------------------------------------------

  /** Sets the board to a size and (optionally) a picture, and starts its history afresh. */
  const loadBoard = useCallback(
    async (size: { w: number; h: number }, image: Blob | null) => {
      const canvas = canvasRef.current!;
      const overlay = overlayRef.current!;
      canvas.width = size.w;
      canvas.height = size.h;
      overlay.width = size.w;
      overlay.height = size.h;
      setBoard(size);
      live.current.board = size;
      if (image) {
        try {
          await paintBlob(image);
        } catch {
          say("error", "That drawing couldn't be opened.");
        }
      }
      resetHistory();
    },
    [paintBlob, resetHistory, say],
  );

  const blankSize = useCallback(() => {
    const area = areaRef.current!;
    return boardSize(area.clientWidth, area.clientHeight);
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      let current = null;
      try {
        current = await getCurrent();
      } catch {
        say("error", "This browser can't keep drawings on this device (private browsing?). You can still draw and use Download.");
      }
      if (current) {
        setBackgroundState(current.background);
        live.current.background = current.background;
        setDrawingId(current.drawingId);
        setUnsaved(current.unsaved);
        live.current.drawingId = current.drawingId;
        live.current.unsaved = current.unsaved;
        await loadBoard({ w: current.width, h: current.height }, current.image);
      } else {
        await loadBoard(blankSize(), null);
      }
    })();
  }, [loadBoard, blankSize, say]);

  // Fit the board in the space available, without stretching it (resizing never changes the picture).
  useEffect(() => {
    const area = areaRef.current;
    if (!area || !board) return;
    const fit = () => {
      const k = Math.min(area.clientWidth / board.w, area.clientHeight / board.h);
      setDisplay({ w: Math.floor(board.w * k), h: Math.floor(board.h * k) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => observer.disconnect();
  }, [board]);

  // ---- Drawing -------------------------------------------------------------------------------------

  const size = SIZES[sizeIndex];

  const toBoard = (event: { clientX: number; clientY: number }) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    const canvas = canvasRef.current!;
    return {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    };
  };
  const scale = () => canvasRef.current!.width / overlayRef.current!.getBoundingClientRect().width;

  const lineWidth = (t: Tool) => {
    const k = scale();
    if (t === "pencil") return Math.max(1.5, size * 0.5) * k;
    if (t === "marker") return size * 1.4 * k;
    if (t === "highlighter") return size * 2.5 * k;
    if (t === "eraser") return size * 2 * k;
    return Math.max(2, size * 0.8) * k; // shapes
  };

  const brush = (ctx: CanvasRenderingContext2D, width: number, erase = false) => {
    ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };

  const pressureWidth = (event: React.PointerEvent | PointerEvent, width: number) =>
    event.pointerType === "pen" && event.pressure > 0 ? width * (0.4 + event.pressure * 1.2) : width;

  /** The highlighter is drawn whole on the overlay, so overlapping parts of one stroke don't get darker. */
  const drawHighlighter = (points: Point[], width: number) => {
    const overlay = overlayRef.current!;
    const ctx = overlay.getContext("2d")!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    brush(ctx, width);
    ctx.lineCap = "square";
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      const mid = { x: (points[i - 1].x + points[i].x) / 2, y: (points[i - 1].y + points[i].y) / 2 };
      ctx.quadraticCurveTo(points[i - 1].x, points[i - 1].y, mid.x, mid.y);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x + 0.01, last.y);
    ctx.stroke();
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (stroke.current || busy || !board) return; // one finger at a time
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const p = toBoard(event);
    const ctx = canvasRef.current!.getContext("2d")!;

    if (tool === "fill") {
      const canvas = canvasRef.current!;
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (floodFill(image.data, canvas.width, canvas.height, p.x, p.y, hexToRgba(color))) {
        ctx.putImageData(image, 0, 0);
        commit();
      }
      return;
    }
    if (tool === "stamp") {
      drawStamp(ctx, stamp, p.x, p.y, (size + 12) * 4 * scale(), color); // big enough to tap and see: 64–208px on screen
      commit();
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const width = lineWidth(tool);
    stroke.current = { id: event.pointerId, points: [p], last: p, width, start: p };
    if (tool === "highlighter") {
      overlayRef.current!.style.opacity = String(HIGHLIGHTER_ALPHA);
      drawHighlighter([p], width);
    } else if (tool === "shape") {
      overlayRef.current!.style.opacity = "1";
    } else {
      // A tap makes a dot.
      brush(ctx, width, tool === "eraser");
      ctx.beginPath();
      ctx.arc(p.x, p.y, pressureWidth(event, width) / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stroke.current;
    if (!s || s.id !== event.pointerId) return;
    event.preventDefault();
    const native = event.nativeEvent;
    const events = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
    const moves = events.length ? events : [native];

    if (tool === "shape") {
      const p = toBoard(moves[moves.length - 1]);
      s.points = [s.start, p];
      const overlay = overlayRef.current!;
      const octx = overlay.getContext("2d")!;
      octx.clearRect(0, 0, overlay.width, overlay.height);
      brush(octx, s.width);
      drawShape(octx, shape, s.start.x, s.start.y, p.x, p.y);
      return;
    }
    if (tool === "highlighter") {
      for (const m of moves) s.points.push(toBoard(m));
      drawHighlighter(s.points, s.width);
      return;
    }
    const ctx = canvasRef.current!.getContext("2d")!;
    brush(ctx, s.width, tool === "eraser");
    for (const m of moves) {
      const p = toBoard(m);
      const a = s.points[s.points.length - 1];
      s.points.push(p);
      const mid = { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2 };
      ctx.lineWidth = pressureWidth(m, s.width);
      ctx.beginPath();
      ctx.moveTo(s.last.x, s.last.y);
      ctx.quadraticCurveTo(a.x, a.y, mid.x, mid.y);
      ctx.stroke();
      s.last = mid;
    }
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stroke.current;
    if (!s || s.id !== event.pointerId) return;
    stroke.current = null;
    const ctx = canvasRef.current!.getContext("2d")!;
    const overlay = overlayRef.current!;
    if (tool === "highlighter" || tool === "shape") {
      if (tool === "shape" && s.points.length > 1) {
        brush(ctx, s.width);
        drawShape(ctx, shape, s.start.x, s.start.y, s.points[1].x, s.points[1].y);
      } else if (tool === "highlighter") {
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = HIGHLIGHTER_ALPHA;
        ctx.drawImage(overlay, 0, 0);
        ctx.restore();
      }
      overlay.getContext("2d")!.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.opacity = "1";
      if (tool === "shape" && s.points.length < 2) return; // a tap draws no shape
    } else {
      const last = s.points[s.points.length - 1];
      brush(ctx, s.width, tool === "eraser");
      ctx.beginPath();
      ctx.moveTo(s.last.x, s.last.y);
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    commit();
  };

  // Ctrl/Cmd+Z and Ctrl+Y / Ctrl+Shift+Z.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || document.querySelector("dialog[open]")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) step(-1);
      else if (key === "y" || (key === "z" && event.shiftKey)) step(1);
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [step]);

  // ---- Actions -----------------------------------------------------------------------------------

  const setBackground = (next: string) => {
    setBackgroundState(next);
    live.current.background = next;
    setUnsaved(true);
    live.current.unsaved = true;
    keepSoon();
  };

  const refreshGallery = useCallback(async () => {
    try {
      setGallery(await listDrawings());
    } catch {
      setGallery([]);
      say("error", "The gallery couldn't be read on this device.");
    }
  }, [say]);

  /** One-touch Save: a new gallery drawing, or the reopened one updated. */
  const save = async (): Promise<boolean> => {
    if (!board) return false;
    setBusy(true);
    try {
      await restoring.current;
      const canvas = canvasRef.current!;
      const now = new Date().toISOString();
      const id = live.current.drawingId;
      const existing = id ? await getDrawing(id) : null;
      const record = {
        id: existing?.id ?? crypto.randomUUID(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        width: canvas.width,
        height: canvas.height,
        background: live.current.background,
        image: await toBlob(canvas),
        thumb: await flatten(canvas, live.current.background, 360),
      };
      await putDrawing(record);
      askToKeepDrawings();
      setDrawingId(record.id);
      setUnsaved(false);
      live.current.drawingId = record.id;
      live.current.unsaved = false;
      await keepCurrent();
      say("ok", `Saved · ${drawingLabel(record.createdAt)}`);
      if (galleryOpen) await refreshGallery();
      return true;
    } catch (error) {
      say("error", error instanceof StorageFullError ? FULL_MESSAGE : "The drawing couldn't be saved on this device. Use Download to keep a copy.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startBlank = async () => {
    setDrawingId(null);
    setUnsaved(false);
    live.current.drawingId = null;
    live.current.unsaved = false;
    await loadBoard(blankSize(), null);
    await keepCurrent();
    setGalleryOpen(false);
    setMessage(null);
  };

  const openDrawing = async (id: string) => {
    setBusy(true);
    try {
      const record = await getDrawing(id);
      if (!record) {
        say("error", "That drawing is no longer on this device.");
        await refreshGallery();
        return;
      }
      setBackgroundState(record.background);
      live.current.background = record.background;
      setDrawingId(record.id);
      setUnsaved(false);
      live.current.drawingId = record.id;
      live.current.unsaved = false;
      await loadBoard({ w: record.width, h: record.height }, record.image);
      await keepCurrent();
      setGalleryOpen(false);
      setMessage(null);
    } catch {
      say("error", "That drawing couldn't be opened.");
    } finally {
      setBusy(false);
    }
  };

  /** New drawing or open another: offer to save the current one first. */
  const switchTo = (then: { open: string } | { blank: true }) => {
    if (live.current.unsaved && history.current.index > 0) setConfirm({ kind: "switch", then });
    else if ("open" in then) void openDrawing(then.open);
    else void startBlank();
  };

  const finishSwitch = async (saveFirst: boolean, then: { open: string } | { blank: true }) => {
    setConfirm(null);
    if (saveFirst && !(await save())) return; // couldn't save: stay on this drawing
    if ("open" in then) await openDrawing(then.open);
    else await startBlank();
  };

  const clearBoard = () => {
    const canvas = canvasRef.current!;
    canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height);
    commit();
    setConfirm(null);
  };

  const downloadCurrent = async () => {
    try {
      await restoring.current;
      download(await flatten(canvasRef.current!, live.current.background), drawingFileName(new Date().toISOString()));
    } catch {
      say("error", "The picture couldn't be downloaded.");
    }
  };

  const downloadSaved = async (summary: DrawingSummary) => {
    try {
      const record = await getDrawing(summary.id);
      if (!record) return;
      const bitmap = await createImageBitmap(record.image);
      const blob = await flatten(bitmap, record.background);
      bitmap.close();
      download(blob, drawingFileName(record.createdAt));
    } catch {
      say("error", "The picture couldn't be downloaded.");
    }
  };

  const removeDrawing = async (summary: DrawingSummary) => {
    setConfirm(null);
    try {
      await deleteDrawing(summary.id);
      if (live.current.drawingId === summary.id) {
        // Still on the board: it just isn't in the gallery any more.
        setDrawingId(null);
        setUnsaved(true);
        live.current.drawingId = null;
        live.current.unsaved = true;
        keepSoon();
      }
      await refreshGallery();
    } catch {
      say("error", "The drawing couldn't be deleted.");
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  };

  const goBack = async () => {
    await keepCurrent();
    router.push(returnTo);
  };

  // ---- Layout ------------------------------------------------------------------------------------

  const tools: { id: Tool; label: string; icon: ReactNode }[] = [
    { id: "pencil", label: "Pencil", icon: <Pencil aria-hidden className="size-6" /> },
    { id: "marker", label: "Marker", icon: <PenLine aria-hidden className="size-6" /> },
    { id: "highlighter", label: "Highlighter", icon: <Highlighter aria-hidden className="size-6" /> },
    { id: "eraser", label: "Eraser", icon: <Eraser aria-hidden className="size-6" /> },
    { id: "fill", label: "Fill", icon: <PaintBucket aria-hidden className="size-6" /> },
    { id: "shape", label: "Shapes", icon: <Shapes aria-hidden className="size-6" /> },
    { id: "stamp", label: "Stamps", icon: <Stamp aria-hidden className="size-6" /> },
  ];
  const shapes: { id: ShapeKind; label: string; icon: ReactNode }[] = [
    { id: "circle", label: "Circle", icon: <Circle aria-hidden className="size-6" /> },
    { id: "square", label: "Square", icon: <Square aria-hidden className="size-6" /> },
    { id: "triangle", label: "Triangle", icon: <Triangle aria-hidden className="size-6" /> },
    { id: "line", label: "Line", icon: <Minus aria-hidden className="size-6 -rotate-45" /> },
  ];
  const stamps: { id: StampKind; label: string; icon: ReactNode }[] = [
    { id: "star", label: "Star", icon: <Star aria-hidden className="size-6 fill-current" /> },
    { id: "heart", label: "Heart", icon: <Heart aria-hidden className="size-6 fill-current" /> },
    { id: "smiley", label: "Smiley", icon: <Smile aria-hidden className="size-6" /> },
    { id: "snowflake", label: "Snowflake", icon: <Snowflake aria-hidden className="size-6" /> },
  ];

  const cursor = tool === "fill" || tool === "stamp" ? "pointer" : "crosshair";

  return (
    <div
      className="fixed inset-0 z-50 flex select-none flex-col overscroll-none bg-background text-foreground [-webkit-touch-callout:none]"
      data-testid="free-draw"
    >
      {/* Top: back to the garage, and what to do with the drawing. */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-2 py-2 sm:px-3">
        <button type="button" onClick={goBack} className={cn(bar, "bg-primary px-4 text-white hover:bg-primary-hover")}>
          <ArrowLeft aria-hidden className="size-6" />
          <span className="whitespace-nowrap">Return to Garage</span>
        </button>
        <span className="hidden px-2 font-display text-2xl font-extrabold uppercase italic md:inline">Free Draw</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <BarButton label="Undo" onClick={() => step(-1)} disabled={!canUndo}>
            <Undo2 aria-hidden className="size-6" />
          </BarButton>
          <BarButton label="Redo" onClick={() => step(1)} disabled={!canRedo}>
            <Redo2 aria-hidden className="size-6" />
          </BarButton>
          <BarButton label="Clear" onClick={() => setConfirm({ kind: "clear" })}>
            <Trash2 aria-hidden className="size-6" />
          </BarButton>
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy || !board}
            className={cn(bar, "bg-emerald-600 px-4 text-white hover:bg-emerald-500 disabled:opacity-60")}
          >
            <Save aria-hidden className="size-6" />
            Save
          </button>
          <BarButton
            label="Gallery"
            onClick={() => {
              setGalleryOpen(true);
              void refreshGallery();
            }}
          >
            <Images aria-hidden className="size-6" />
          </BarButton>
          <BarButton label="New drawing" onClick={() => switchTo({ blank: true })}>
            <Plus aria-hidden className="size-6" />
          </BarButton>
          <BarButton label="Download" onClick={() => void downloadCurrent()}>
            <Download aria-hidden className="size-6" />
          </BarButton>
          {canFullscreen ? (
            <BarButton label={fullscreen ? "Leave full screen" : "Full screen"} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize aria-hidden className="size-6" /> : <Maximize aria-hidden className="size-6" />}
            </BarButton>
          ) : null}
        </div>
      </div>

      {message ? (
        <div
          role={message.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex shrink-0 items-center justify-between gap-3 px-4 py-2 text-sm font-semibold",
            message.tone === "error" ? "bg-red-500/15 text-red-200" : "bg-emerald-500/15 text-emerald-200",
          )}
          data-testid="draw-message"
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="p-2" aria-label="Dismiss">
            <X aria-hidden className="size-5" />
          </button>
        </div>
      ) : null}

      {/* The board: as big as the space allows, never stretched. */}
      <div ref={areaRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1">
        <div
          className="relative shadow-lg"
          style={{ width: display?.w ?? 0, height: display?.h ?? 0, background }}
          data-testid="draw-board"
          data-background={background}
          data-unsaved={unsaved ? "yes" : "no"}
          data-drawing-id={drawingId ?? ""}
        >
          <canvas ref={canvasRef} className="absolute inset-0 size-full" data-testid="draw-canvas" />
          <canvas
            ref={overlayRef}
            className="absolute inset-0 size-full touch-none"
            style={{ cursor }}
            aria-label="Drawing board"
            role="img"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="draw-surface"
          />
        </div>
      </div>

      {/* Bottom: tools, sizes, colours and background. */}
      <div className="shrink-0 space-y-2 border-t border-white/10 px-2 py-2 sm:px-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Tools" className="flex flex-wrap gap-1">
            {tools.map((t) => (
              <ToolButton key={t.id} label={t.label} active={tool === t.id} onClick={() => setTool(t.id)}>
                {t.icon}
              </ToolButton>
            ))}
          </div>
          <Divider />
          {tool === "shape" || tool === "stamp" ? (
            <>
              <div role="group" aria-label={tool === "shape" ? "Shape" : "Stamp"} className="flex gap-1">
                {(tool === "shape" ? shapes : stamps).map((s) => (
                  <ToolButton
                    key={s.id}
                    label={s.label}
                    active={tool === "shape" ? shape === s.id : stamp === s.id}
                    onClick={() => (tool === "shape" ? setShape(s.id as ShapeKind) : setStamp(s.id as StampKind))}
                    color={color}
                  >
                    {s.icon}
                  </ToolButton>
                ))}
              </div>
              <Divider />
            </>
          ) : null}
          <div role="group" aria-label="Size" className="flex gap-1">
            {SIZES.map((s, i) => (
              <ToolButton key={s} label={`Size ${i + 1}`} active={sizeIndex === i} onClick={() => setSizeIndex(i)}>
                <span aria-hidden className="rounded-full bg-current" style={{ width: 6 + i * 5, height: 6 + i * 5 }} />
              </ToolButton>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Colors" className="flex flex-wrap gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn(
                  "size-12 shrink-0 touch-manipulation rounded-full border-2 border-white/20 lg:size-14",
                  color === c && "ring-4 ring-accent ring-offset-2 ring-offset-background",
                )}
                style={{ background: c }}
              />
            ))}
            <ColorPicker label="Custom color" value={color} onChange={setColor} icon={<Palette aria-hidden className="size-6" />} />
          </div>
          <Divider />
          <div role="group" aria-label="Background" className="flex items-center gap-1">
            <span className="px-1 text-sm font-semibold text-muted">Background</span>
            <button
              type="button"
              onClick={() => setBackground("#ffffff")}
              aria-pressed={background === "#ffffff"}
              className={cn(swatch, "bg-white text-black", background === "#ffffff" && pressed)}
            >
              White
            </button>
            <button
              type="button"
              onClick={() => setBackground("#000000")}
              aria-pressed={background === "#000000"}
              className={cn(swatch, "bg-black text-white", background === "#000000" && pressed)}
            >
              Black
            </button>
            <ColorPicker label="Custom background" value={background} onChange={setBackground} icon={<Palette aria-hidden className="size-6" />} />
          </div>
        </div>
      </div>

      {galleryOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-label="Gallery" data-testid="draw-gallery">
          <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-2">
            <button type="button" onClick={() => setGalleryOpen(false)} className={cn(bar, "border border-white/15 bg-white/5 px-4")}>
              <ArrowLeft aria-hidden className="size-6" />
              Back to drawing
            </button>
            <h2 className="hidden px-2 font-display text-2xl font-extrabold uppercase italic sm:block">Gallery</h2>
            <button type="button" onClick={() => switchTo({ blank: true })} className={cn(bar, "ml-auto bg-primary px-4 text-white hover:bg-primary-hover")}>
              <Plus aria-hidden className="size-6" />
              New drawing
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
            {gallery == null ? (
              <p className="text-muted">Loading…</p>
            ) : gallery.length === 0 ? (
              <p className="mt-10 text-center text-lg text-muted">No saved drawings yet. Press Save to keep one here.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="gallery-list">
                {gallery.map((d) => (
                  <GalleryItem
                    key={d.id}
                    drawing={d}
                    current={d.id === drawingId}
                    onOpen={() => switchTo({ open: d.id })}
                    onDownload={() => void downloadSaved(d)}
                    onDelete={() => setConfirm({ kind: "delete", drawing: d })}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      <Sheet open={confirm?.kind === "clear"} onClose={() => setConfirm(null)} title="Clear the board?" description="Everything on the board is wiped. Undo brings it back.">
        <ConfirmButtons yes="Clear" danger onYes={clearBoard} onNo={() => setConfirm(null)} />
      </Sheet>
      <Sheet
        open={confirm?.kind === "delete"}
        onClose={() => setConfirm(null)}
        title="Delete this drawing?"
        description={confirm?.kind === "delete" ? `${drawingLabel(confirm.drawing.createdAt)}. This can't be undone.` : undefined}
      >
        <ConfirmButtons yes="Delete" danger onYes={() => confirm?.kind === "delete" && void removeDrawing(confirm.drawing)} onNo={() => setConfirm(null)} />
      </Sheet>
      <Sheet open={confirm?.kind === "switch"} onClose={() => setConfirm(null)} title="Save this drawing first?" description="It hasn't been saved to the Gallery.">
        <div className="grid gap-3">
          <button
            type="button"
            className={cn(bar, "justify-center bg-emerald-600 text-white hover:bg-emerald-500")}
            onClick={() => confirm?.kind === "switch" && void finishSwitch(true, confirm.then)}
          >
            <Save aria-hidden className="size-6" />
            Save it
          </button>
          <button
            type="button"
            className={cn(bar, "justify-center border border-white/15 bg-white/5")}
            onClick={() => confirm?.kind === "switch" && void finishSwitch(false, confirm.then)}
          >
            Don&apos;t save
          </button>
          <button type="button" className={cn(bar, "justify-center text-muted")} onClick={() => setConfirm(null)}>
            Cancel
          </button>
        </div>
      </Sheet>
    </div>
  );
}

const bar =
  "inline-flex h-14 shrink-0 touch-manipulation items-center gap-2 rounded-xl text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const swatch = "h-12 shrink-0 touch-manipulation rounded-xl border-2 border-white/20 px-4 text-sm font-bold lg:h-14";
const pressed = "ring-4 ring-accent ring-offset-2 ring-offset-background";

function BarButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(bar, "min-w-14 justify-center border border-white/15 bg-white/5 px-3 hover:bg-white/10 disabled:opacity-40")}
    >
      {children}
      <span className="hidden whitespace-nowrap xl:inline">{label}</span>
    </button>
  );
}

function ToolButton({
  label,
  active,
  onClick,
  children,
  color,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  color?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex size-12 shrink-0 touch-manipulation flex-col items-center justify-center rounded-xl border transition-colors lg:size-14",
        active ? "border-accent bg-accent/25 text-foreground" : "border-white/15 bg-white/5 text-muted hover:text-foreground",
      )}
      style={color && active ? { color } : undefined}
    >
      {children}
    </button>
  );
}

function ColorPicker({ label, value, onChange, icon }: { label: string; value: string; onChange: (v: string) => void; icon: ReactNode }) {
  return (
    <label
      title={label}
      className="relative flex size-12 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full border-2 border-white/20 lg:size-14"
      style={{ background: "conic-gradient(#ef4444, #facc15, #22c55e, #3b82f6, #8b5cf6, #ec4899, #ef4444)" }}
    >
      <span className="flex size-8 items-center justify-center rounded-full bg-background/80">{icon}</span>
      <span className="sr-only">{label}</span>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-keyboard="off"
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 hidden h-10 w-px shrink-0 bg-white/15 lg:block" />;
}

function ConfirmButtons({ yes, danger, onYes, onNo }: { yes: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" className={cn(bar, "justify-center border border-white/15 bg-white/5")} onClick={onNo}>
        Cancel
      </button>
      <button type="button" className={cn(bar, "justify-center text-white", danger ? "bg-red-600 hover:bg-red-500" : "bg-primary")} onClick={onYes}>
        {yes}
      </button>
    </div>
  );
}

function GalleryItem({
  drawing,
  current,
  onOpen,
  onDownload,
  onDelete,
}: {
  drawing: DrawingSummary;
  current: boolean;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const url = useMemo(() => URL.createObjectURL(drawing.thumb), [drawing.thumb]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const label = drawingLabel(drawing.createdAt);
  return (
    <li className={cn("overflow-hidden rounded-2xl border bg-surface/70", current ? "border-accent" : "border-white/10")} data-testid="gallery-item">
      <button type="button" onClick={onOpen} className="block w-full touch-manipulation" aria-label={`Open drawing from ${label}`}>
        <span className="flex aspect-[4/3] items-center justify-center" style={{ background: drawing.background }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL, not a remote image */}
          <img src={url} alt="" className="max-h-full max-w-full object-contain" />
        </span>
      </button>
      <div className="flex items-center gap-1 p-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" data-testid="gallery-date">
          {label}
          {current ? <span className="ml-1 text-accent">· open</span> : null}
        </span>
        <button type="button" onClick={onDownload} aria-label={`Download drawing from ${label}`} className="flex size-12 touch-manipulation items-center justify-center rounded-xl text-muted hover:bg-white/10 hover:text-foreground">
          <Download aria-hidden className="size-5" />
        </button>
        <button type="button" onClick={onDelete} aria-label={`Delete drawing from ${label}`} className="flex size-12 touch-manipulation items-center justify-center rounded-xl text-muted hover:bg-white/10 hover:text-red-300">
          <Trash2 aria-hidden className="size-5" />
        </button>
      </div>
    </li>
  );
}
