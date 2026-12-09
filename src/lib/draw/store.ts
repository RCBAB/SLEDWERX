/**
 * Free Draw storage: drawings live only on this device, in the browser's
 * IndexedDB (room for many pictures; survives reloads and browser restarts).
 * Nothing is sent to SledWerx's servers, and nothing here touches snowmobile,
 * maintenance or inventory data. Drawings are only ever removed when someone
 * deletes them: a full device makes saving fail with a message instead.
 */

const DB_NAME = "sledwerx-free-draw";
const DB_VERSION = 1;
const DRAWINGS = "drawings";
const STATE = "state";
const CURRENT = "current";

export type DrawingRecord = {
  id: string;
  createdAt: string;
  updatedAt: string;
  width: number;
  height: number;
  background: string;
  /** What was drawn, on a transparent background (PNG). */
  image: Blob;
  /** Small picture for the gallery, with the background (PNG). */
  thumb: Blob;
};

export type DrawingSummary = Omit<DrawingRecord, "image">;

/** The drawing on the board, kept automatically so it is still there on return. */
export type CurrentDrawing = {
  width: number;
  height: number;
  background: string;
  image: Blob;
  /** The gallery drawing it continues, if any. */
  drawingId: string | null;
  /** Changed since it was last saved to the gallery. */
  unsaved: boolean;
};

export class StorageFullError extends Error {
  constructor() {
    super("This device's storage for drawings is full.");
    this.name = "StorageFullError";
  }
}

export class StorageUnavailableError extends Error {
  constructor() {
    super("This browser can't keep drawings on this device.");
    this.name = "StorageUnavailableError";
  }
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === "undefined") throw new StorageUnavailableError();
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      reject(new StorageUnavailableError());
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAWINGS)) db.createObjectStore(DRAWINGS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STATE)) db.createObjectStore(STATE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new StorageUnavailableError());
    request.onblocked = () => reject(new StorageUnavailableError());
  });
  opening.catch(() => {
    opening = null; // Try again next time.
  });
  return opening;
}

function isQuotaError(error: unknown) {
  return error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22);
}

/** Runs one transaction and resolves when it has been committed. */
async function run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise<T | undefined>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, mode);
    } catch (error) {
      reject(isQuotaError(error) ? new StorageFullError() : error);
      return;
    }
    let request: IDBRequest<T> | void;
    try {
      request = work(tx);
    } catch (error) {
      reject(isQuotaError(error) ? new StorageFullError() : error);
      return;
    }
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    const fail = () => {
      const error = tx.error ?? (request ? request.error : null);
      reject(isQuotaError(error) ? new StorageFullError() : (error ?? new Error("Storage failed.")));
    };
    tx.onerror = fail;
    tx.onabort = fail;
  });
}

/** Asks the browser not to clear these drawings when space runs low (where supported). */
export function askToKeepDrawings() {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Not supported: fine.
  }
}

export async function listDrawings(): Promise<DrawingSummary[]> {
  const all = (await run<DrawingRecord[]>([DRAWINGS], "readonly", (tx) => tx.objectStore(DRAWINGS).getAll())) ?? [];
  return all
    .map((d) => ({ id: d.id, createdAt: d.createdAt, updatedAt: d.updatedAt, width: d.width, height: d.height, background: d.background, thumb: d.thumb }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getDrawing(id: string): Promise<DrawingRecord | null> {
  return (await run<DrawingRecord>([DRAWINGS], "readonly", (tx) => tx.objectStore(DRAWINGS).get(id))) ?? null;
}

export async function putDrawing(drawing: DrawingRecord) {
  await run([DRAWINGS], "readwrite", (tx) => tx.objectStore(DRAWINGS).put(drawing));
}

export async function deleteDrawing(id: string) {
  await run([DRAWINGS], "readwrite", (tx) => tx.objectStore(DRAWINGS).delete(id));
}

export async function getCurrent(): Promise<CurrentDrawing | null> {
  return (await run<CurrentDrawing>([STATE], "readonly", (tx) => tx.objectStore(STATE).get(CURRENT))) ?? null;
}

export async function putCurrent(current: CurrentDrawing) {
  await run([STATE], "readwrite", (tx) => tx.objectStore(STATE).put(current, CURRENT));
}

/** "Dec 9, 2026, 3:42 PM" in the device's language. */
export function drawingLabel(iso: string) {
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** free-draw-2026-12-09-1542.png */
export function drawingFileName(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `free-draw-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.png`;
}
