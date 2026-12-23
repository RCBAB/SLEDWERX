"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Flag,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";

import {
  addCategory,
  addItem,
  createChecklist,
  deleteCategory,
  deleteChecklist,
  deleteItem,
  renameCategory,
  resetChecklist,
  setChecklistFinished,
  saveOrder,
  updateChecklist,
  updateItem,
  type ChecklistResult,
} from "@/app/garage/checklists/actions";
import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, SelectField, TextareaField } from "@/components/ui/field";
import {
  checklistTitle,
  clean,
  formatFinished,
  LIMITS,
  moveCategory,
  moveItem,
  progressOf,
  screenOrder,
  sectionsOf,
  type ChecklistCategory,
  type ChecklistDetail,
  type ChecklistItem,
} from "@/lib/checklists/types";
import { randomUuid } from "@/lib/uuid";

import { StartSheet, TripLine } from "./checklist-home";
import { ConfirmSheet, Message, Progress, TripFields, useAutoRefresh, type TripValues } from "./shared";

type Dialog =
  | { kind: "details" }
  | { kind: "menu" }
  | { kind: "item"; item: ChecklistItem }
  | { kind: "category"; category: ChecklistCategory }
  | { kind: "deleteCategory"; category: ChecklistCategory }
  | { kind: "reset" }
  | { kind: "finish" }
  | { kind: "remove" }
  | { kind: "saveTemplate" }
  | { kind: "duplicate" }
  | { kind: "start" }
  | null;

const square =
  "inline-flex size-12 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-foreground hover:bg-white/10 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * One active checklist or template. Every change shows at once and saves in
 * the background (T6); when nothing is saving, the screen takes the latest
 * version from the server, which includes changes made on other devices.
 */
export function ChecklistScreen({ detail }: { detail: ChecklistDetail }) {
  const router = useRouter();
  const [data, setData] = useState(detail);
  const [seen, setSeen] = useState(detail);
  const [saving, setSaving] = useState(0);
  const [editing, setEditing] = useState(detail.kind === "template" && detail.items.length === 0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: ReactNode } | null>(null);
  const refreshTimer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => () => setDialog(null), []);
  useAutoRefresh(saving > 0);

  // New data from the server (a refresh): use it unless a change is saving.
  if (detail !== seen) {
    setSeen(detail);
    if (saving === 0) setData(detail);
  }

  useEffect(() => () => window.clearTimeout(refreshTimer.current), []);
  const refreshSoon = () => {
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => router.refresh(), 400);
  };

  /** Shows a change now and saves it; a failed save is reported and undone by the next refresh. */
  const change = (apply: (d: ChecklistDetail) => ChecklistDetail, save: () => Promise<ChecklistResult>) => {
    setData(apply);
    setSaving((n) => n + 1);
    void save()
      .then((r) => {
        if (!r.ok) setMessage({ tone: "error", text: r.error });
      })
      .catch(() => setMessage({ tone: "error", text: "That didn't save. Check your connection and try again." }))
      .finally(() => {
        setSaving((n) => n - 1);
        refreshSoon();
      });
  };

  const isTemplate = data.kind === "template";
  const progress = progressOf(data.items);
  const hide = !isTemplate && data.hideCompleted && !editing;
  const sections = sectionsOf(data.categories, data.items);
  const hiddenCount = hide ? progress.done : 0;
  const categories = [...data.categories].sort((a, b) => a.position - b.position);

  const persistOrder = (next: ChecklistDetail) =>
    saveOrder({
      checklistId: next.id,
      categoryIds: [...next.categories].sort((a, b) => a.position - b.position).map((c) => c.id),
      itemIds: screenOrder(next.categories, next.items).map((i) => i.id),
    });

  const finished = !isTemplate && Boolean(data.finishedAt);
  const setFinished = (value: boolean) =>
    change(
      (d) => ({ ...d, finishedAt: value ? new Date().toISOString() : null }),
      () => setChecklistFinished(data.id, value),
    );
  // Finishing with boxes still unticked asks first.
  const finish = () => (progress.complete ? setFinished(true) : setDialog({ kind: "finish" }));
  const remaining = progress.total - progress.done;

  const toggle = (item: ChecklistItem) =>
    change(
      (d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, checked: !item.checked } : i)) }),
      () => updateItem({ id: item.id, checked: !item.checked }),
    );

  const shiftItem = (item: ChecklistItem, by: -1 | 1) => {
    const next = { ...data, items: moveItem(data.categories, data.items, item.id, by) };
    change(() => next, () => persistOrder(next));
  };
  const shiftCategory = (category: ChecklistCategory, by: -1 | 1) => {
    const next = { ...data, categories: moveCategory(data.categories, category.id, by) };
    const withItems = { ...next, items: screenOrder(next.categories, next.items).map((i, position) => ({ ...i, position })) };
    change(() => withItems, () => persistOrder(withItems));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6" data-testid="checklist" data-kind={data.kind}>
      <div className="space-y-4">
        <Link href="/garage/checklists" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-muted hover:text-foreground">
          <ArrowLeft aria-hidden className="size-5" />
          Trip Checklist
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            {isTemplate ? <p className="text-sm font-semibold uppercase tracking-wide text-accent">Template</p> : null}
            <h1 className="font-display text-4xl font-extrabold uppercase italic tracking-tight [overflow-wrap:anywhere] sm:text-5xl">
              {checklistTitle(data)}
            </h1>
            {!isTemplate ? <TripLine checklist={data} /> : null}
            {data.sourceTemplateName ? <p className="card-detail text-muted">From template “{data.sourceTemplateName}”</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "details" })}>
              <Pencil aria-hidden className="size-5" />
              {isTemplate ? "Rename" : "Trip details"}
            </Button>
            <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "menu" })} aria-label="More actions">
              <MoreHorizontal aria-hidden className="size-5" />
              More
            </Button>
          </div>
        </div>

        {!isTemplate ? <Progress done={progress.done} total={progress.total} large muted={finished} /> : null}

        {finished ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/5 p-4" data-testid="finished">
            <p className="inline-flex items-center gap-2 text-lg font-semibold">
              <CircleCheck aria-hidden className="size-6" />
              {formatFinished(data.finishedAt!)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="lg" onClick={() => setFinished(false)}>
                <RotateCcw aria-hidden className="size-5" />
                Reopen
              </Button>
              <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "reset" })}>
                <RotateCcw aria-hidden className="size-5" />
                Reset
              </Button>
              <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "remove" })}>
                <Trash2 aria-hidden className="size-5" />
                Remove checklist
              </Button>
            </div>
          </div>
        ) : null}

        {!isTemplate && !finished && progress.complete ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4" data-testid="all-done">
            <p className="text-lg font-semibold">All done. Have a great ride!</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="lg" onClick={finish}>
                <Flag aria-hidden className="size-5" />
                Finish checklist
              </Button>
              <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "reset" })}>
                <RotateCcw aria-hidden className="size-5" />
                Reset
              </Button>
              <Button type="button" variant="secondary" size="lg" onClick={() => setDialog({ kind: "remove" })}>
                <Trash2 aria-hidden className="size-5" />
                Remove checklist
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={editing ? "primary" : "secondary"}
            size="lg"
            aria-pressed={editing}
            onClick={() => setEditing((e) => !e)}
          >
            {editing ? <Check aria-hidden className="size-5" /> : <ListChecks aria-hidden className="size-5" />}
            {editing ? "Done editing" : "Edit list"}
          </Button>
          {!isTemplate ? (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              aria-pressed={data.hideCompleted}
              onClick={() =>
                change(
                  (d) => ({ ...d, hideCompleted: !d.hideCompleted }),
                  () => updateChecklist({ id: data.id, hideCompleted: !data.hideCompleted }),
                )
              }
            >
              {data.hideCompleted ? <Eye aria-hidden className="size-5" /> : <EyeOff aria-hidden className="size-5" />}
              {data.hideCompleted ? "Show completed" : "Hide completed"}
            </Button>
          ) : null}
        </div>
      </div>

      {message ? (
        <Message tone={message.tone} onDismiss={() => setMessage(null)}>
          {message.text}
        </Message>
      ) : null}

      <QuickAdd
        categories={categories}
        onAdd={(label, categoryId) => {
          const id = randomUuid();
          const position = data.items.reduce((max, i) => Math.max(max, i.position + 1), 0);
          change(
            (d) => ({ ...d, items: [...d.items, { id, label, notes: null, categoryId, position, checked: false }] }),
            () => addItem({ id, checklistId: data.id, label, categoryId }),
          );
        }}
      />

      {editing ? (
        <AddCategory
          onAdd={(name) => {
            const id = randomUuid();
            const position = data.categories.reduce((max, c) => Math.max(max, c.position + 1), 0);
            change(
              (d) => ({ ...d, categories: [...d.categories, { id, name, position }] }),
              () => addCategory({ id, checklistId: data.id, name }),
            );
          }}
        />
      ) : null}

      {data.items.length === 0 && data.categories.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-muted">
          Nothing here yet. Type the first item above and press Add.
        </p>
      ) : null}

      <div className="space-y-6">
        {sections.map((section) => {
          const visible = hide ? section.items.filter((i) => !i.checked) : section.items;
          const sectionDone = section.items.filter((i) => i.checked).length;
          const index = section.category ? categories.findIndex((c) => c.id === section.category!.id) : -1;
          return (
            <section key={section.category?.id ?? "none"} aria-label={section.category?.name ?? "Items"} data-testid="checklist-section" className="space-y-2">
              {section.category ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <h2 className="font-display text-2xl font-bold uppercase italic [overflow-wrap:anywhere]">
                    {section.category.name}
                    {!isTemplate && section.items.length ? (
                      <span className="ml-3 align-middle font-sans text-base font-semibold not-italic normal-case text-muted">
                        {sectionDone}/{section.items.length}
                      </span>
                    ) : null}
                  </h2>
                  {editing ? (
                    <div className="flex gap-2">
                      <button type="button" className={square} aria-label={`Move ${section.category.name} up`} disabled={index <= 0} onClick={() => shiftCategory(section.category!, -1)}>
                        <ArrowUp aria-hidden className="size-5" />
                      </button>
                      <button
                        type="button"
                        className={square}
                        aria-label={`Move ${section.category.name} down`}
                        disabled={index === categories.length - 1}
                        onClick={() => shiftCategory(section.category!, 1)}
                      >
                        <ArrowDown aria-hidden className="size-5" />
                      </button>
                      <button type="button" className={square} aria-label={`Rename ${section.category.name}`} onClick={() => setDialog({ kind: "category", category: section.category! })}>
                        <Pencil aria-hidden className="size-5" />
                      </button>
                      <button type="button" className={square} aria-label={`Delete ${section.category.name}`} onClick={() => setDialog({ kind: "deleteCategory", category: section.category! })}>
                        <Trash2 aria-hidden className="size-5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {section.category && section.items.length === 0 ? <p className="text-sm text-muted">No items in this category yet.</p> : null}
              <ul className="space-y-2">
                {visible.map((item) => {
                  const at = section.items.indexOf(item);
                  return (
                    <li key={item.id} data-testid="checklist-item" data-checked={item.checked ? "yes" : "no"}>
                      {editing || isTemplate ? (
                        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-surface/70 p-2 pl-4">
                          <button type="button" className="min-w-0 flex-1 py-2 text-left" onClick={() => setDialog({ kind: "item", item })} aria-label={`Edit ${item.label}`}>
                            <ItemText item={item} />
                          </button>
                          {editing ? (
                            <>
                              <button type="button" className={square} aria-label={`Move ${item.label} up`} disabled={at === 0} onClick={() => shiftItem(item, -1)}>
                                <ArrowUp aria-hidden className="size-5" />
                              </button>
                              <button type="button" className={square} aria-label={`Move ${item.label} down`} disabled={at === section.items.length - 1} onClick={() => shiftItem(item, 1)}>
                                <ArrowDown aria-hidden className="size-5" />
                              </button>
                            </>
                          ) : (
                            <Pencil aria-hidden className="mr-2 size-5 shrink-0 text-muted" />
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={item.checked}
                          aria-label={item.label}
                          onClick={() => toggle(item)}
                          className={cn(
                            "flex min-h-16 w-full items-center gap-4 rounded-xl border p-3 pl-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                            item.checked ? "border-emerald-500/30 bg-emerald-500/5" : "border-white/10 bg-surface/70 hover:border-white/25",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-10 shrink-0 items-center justify-center rounded-lg border-2",
                              item.checked ? "border-emerald-500 bg-emerald-500 text-black" : "border-white/40",
                            )}
                          >
                            {item.checked ? <Check className="size-7" strokeWidth={3} /> : null}
                          </span>
                          <ItemText item={item} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {hiddenCount > 0 ? (
          <p className="text-center text-muted" data-testid="hidden-count">
            {hiddenCount === 1 ? "1 completed item hidden" : `${hiddenCount} completed items hidden`}
          </p>
        ) : null}
      </div>

      {/* Windows */}
      <DetailsSheet open={dialog?.kind === "details"} data={data} onClose={() => setDialog(null)} onSave={(v) => {
        setDialog(null);
        change(
          (d) => ({ ...d, name: clean(v.name) ?? (isTemplate ? d.name : null), destination: isTemplate ? null : clean(v.destination), departsOn: isTemplate ? null : v.departsOn || null }),
          () => updateChecklist(isTemplate ? { id: data.id, name: v.name } : { id: data.id, name: v.name, destination: v.destination, departsOn: v.departsOn }),
        );
      }} />

      <Sheet open={dialog?.kind === "menu"} onClose={() => setDialog(null)} title="More actions">
        <div className="grid gap-2">
          {isTemplate ? (
            <>
              <MenuButton icon={<Play aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "start" })}>
                Start a checklist from this template
              </MenuButton>
              <MenuButton icon={<Copy aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "duplicate" })}>
                Duplicate template
              </MenuButton>
              <MenuButton icon={<Trash2 aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "remove" })}>
                Delete template
              </MenuButton>
            </>
          ) : (
            <>
              {finished ? (
                <MenuButton icon={<RotateCcw aria-hidden className="size-6" />} onClick={() => { setDialog(null); setFinished(false); }}>
                  Reopen checklist
                </MenuButton>
              ) : (
                <MenuButton icon={<Flag aria-hidden className="size-6" />} onClick={() => { setDialog(null); finish(); }}>
                  Finish checklist
                </MenuButton>
              )}
              <MenuButton icon={<RotateCcw aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "reset" })} disabled={progress.done === 0 && !finished}>
                Reset all checkboxes
              </MenuButton>
              <MenuButton icon={<Save aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "saveTemplate" })}>
                Save as template
              </MenuButton>
              <MenuButton icon={<Trash2 aria-hidden className="size-6" />} onClick={() => setDialog({ kind: "remove" })}>
                Remove checklist
              </MenuButton>
            </>
          )}
        </div>
      </Sheet>

      <ItemSheet
        item={dialog?.kind === "item" ? dialog.item : null}
        categories={categories}
        onClose={() => setDialog(null)}
        onSave={(item, v) => {
          setDialog(null);
          // A moved item goes to the end of its new category.
          const moved = v.categoryId !== item.categoryId;
          const items = data.items.map((i) =>
            i.id === item.id
              ? { ...i, label: v.label.trim(), notes: clean(v.notes), categoryId: v.categoryId, position: moved ? Number.MAX_SAFE_INTEGER : i.position }
              : i,
          );
          const next = { ...data, items: moved ? screenOrder(data.categories, items).map((i, position) => ({ ...i, position })) : items };
          change(
            () => next,
            async () => {
              const r = await updateItem({ id: item.id, label: v.label, notes: v.notes, categoryId: v.categoryId });
              return r.ok && moved ? persistOrder(next) : r;
            },
          );
        }}
        onDelete={(item) => {
          setDialog(null);
          change((d) => ({ ...d, items: d.items.filter((i) => i.id !== item.id) }), () => deleteItem(item.id));
        }}
      />

      <CategorySheet
        category={dialog?.kind === "category" ? dialog.category : null}
        onClose={() => setDialog(null)}
        onSave={(category, name) => {
          setDialog(null);
          change(
            (d) => ({ ...d, categories: d.categories.map((c) => (c.id === category.id ? { ...c, name } : c)) }),
            () => renameCategory({ id: category.id, name }),
          );
        }}
      />

      <Sheet
        open={dialog?.kind === "deleteCategory"}
        onClose={() => setDialog(null)}
        title="Delete this category?"
        description={dialog?.kind === "deleteCategory" ? `“${dialog.category.name}”. What should happen to its items?` : undefined}
      >
        {dialog?.kind === "deleteCategory" ? (
          <div className="grid gap-3">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={() => {
                const category = dialog.category;
                setDialog(null);
                change(
                  (d) => ({
                    ...d,
                    categories: d.categories.filter((c) => c.id !== category.id),
                    items: d.items.map((i) => (i.categoryId === category.id ? { ...i, categoryId: null } : i)),
                  }),
                  () => deleteCategory(category.id, false),
                );
              }}
            >
              Keep its items
            </Button>
            <Button
              type="button"
              size="lg"
              onClick={() => {
                const category = dialog.category;
                setDialog(null);
                change(
                  (d) => ({
                    ...d,
                    categories: d.categories.filter((c) => c.id !== category.id),
                    items: d.items.filter((i) => i.categoryId !== category.id),
                  }),
                  () => deleteCategory(category.id, true),
                );
              }}
            >
              Delete its items too
            </Button>
            <Button type="button" variant="ghost" size="lg" onClick={() => setDialog(null)}>
              Cancel
            </Button>
          </div>
        ) : null}
      </Sheet>

      <ConfirmSheet
        open={dialog?.kind === "reset"}
        title="Reset all checkboxes?"
        description={finished ? "Every item is unticked and the checklist is back in use. The items stay." : "Every item is unticked. The items stay."}
        yes="Reset"
        onClose={() => setDialog(null)}
        onYes={() => {
          setDialog(null);
          change((d) => ({ ...d, finishedAt: null, items: d.items.map((i) => ({ ...i, checked: false })) }), () => resetChecklist(data.id));
        }}
      />

      <ConfirmSheet
        open={dialog?.kind === "finish"}
        title="Finish with items unticked?"
        description={`${remaining === 1 ? "1 item isn’t" : `${remaining} items aren’t`} ticked yet. You can reopen the checklist later.`}
        yes="Finish anyway"
        onClose={() => setDialog(null)}
        onYes={() => {
          setDialog(null);
          setFinished(true);
        }}
      />

      <RemoveSheet open={dialog?.kind === "remove"} data={data} onClose={() => setDialog(null)} />
      <CopyAsTemplateSheet
        open={dialog?.kind === "saveTemplate" || dialog?.kind === "duplicate"}
        data={data}
        duplicate={dialog?.kind === "duplicate"}
        onClose={() => setDialog(null)}
        onDone={(id, name) => {
          setDialog(null);
          setMessage({
            tone: "success",
            text: (
              <>
                Saved template “{name}”.{" "}
                <Link href={`/garage/checklists/${id}`} className="font-semibold underline">
                  Open it
                </Link>
              </>
            ),
          });
        }}
      />
      {isTemplate ? (
        <StartSheet
          open={dialog?.kind === "start"}
          templates={[{ id: data.id, name: data.name, total: data.items.length }]}
          initialTemplateId={data.id}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

function ItemText({ item }: { item: ChecklistItem }) {
  return (
    <span className="min-w-0 space-y-0.5">
      <span className={cn("card-title block", item.checked && "text-muted line-through decoration-2")}>{item.label}</span>
      {item.notes ? <span className="card-detail block whitespace-pre-line text-muted">{item.notes}</span> : null}
    </span>
  );
}

function MenuButton({ icon, onClick, disabled, children }: { icon: ReactNode; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 text-left text-lg font-semibold hover:bg-white/10 disabled:opacity-40"
    >
      {icon}
      {children}
    </button>
  );
}

/** Quick Add: type, optionally choose a category, Add (or Enter). Stays ready for the next item. */
function QuickAdd({ categories, onAdd }: { categories: ChecklistCategory[]; onAdd: (label: string, categoryId: string | null) => void }) {
  const [label, setLabel] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const input = useRef<HTMLInputElement>(null);
  const known = categories.some((c) => c.id === categoryId) ? categoryId : "";
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-2xl border border-white/10 bg-surface/50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const text = label.trim();
        if (!text) return;
        onAdd(text.slice(0, LIMITS.label), known || null);
        setLabel("");
        input.current?.focus();
      }}
      aria-label="Quick Add"
    >
      <label className="min-w-0 flex-[2_1_14rem]">
        <span className="sr-only">New item</span>
        <input
          ref={input}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={LIMITS.label}
          placeholder="Add an item…"
          aria-label="New item"
          enterKeyHint="done"
          className="block h-14 w-full rounded-lg border border-white/15 bg-black/30 px-4 text-lg placeholder:text-muted focus:outline-2 focus:outline-accent"
        />
      </label>
      {categories.length ? (
        <label className="min-w-0 flex-[1_1_10rem]">
          <span className="sr-only">Category</span>
          <select
            value={known}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Add to category"
            className="block h-14 w-full rounded-lg border border-white/15 bg-black/30 px-3 text-base focus:outline-2 focus:outline-accent"
          >
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Button type="submit" size="lg" className="h-14 min-w-28 flex-[0_0_auto]" disabled={!label.trim()}>
        <Plus aria-hidden className="size-5" />
        Add
      </Button>
    </form>
  );
}

function AddCategory({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim().slice(0, LIMITS.category));
        setName("");
      }}
      aria-label="Add category"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={LIMITS.category}
        placeholder="New category, e.g. Riding gear"
        aria-label="New category"
        className="block h-12 min-w-0 flex-[1_1_14rem] rounded-lg border border-white/15 bg-black/30 px-4 text-base placeholder:text-muted focus:outline-2 focus:outline-accent"
      />
      <Button type="submit" variant="secondary" size="lg" disabled={!name.trim()}>
        <FolderPlus aria-hidden className="size-5" />
        Add category
      </Button>
    </form>
  );
}

function DetailsSheet({ open, data, onClose, onSave }: { open: boolean; data: ChecklistDetail; onClose: () => void; onSave: (v: TripValues) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={data.kind === "template" ? "Rename template" : "Trip details"}>
      {open ? <DetailsForm data={data} onSave={onSave} /> : null}
    </Sheet>
  );
}

function DetailsForm({ data, onSave }: { data: ChecklistDetail; onSave: (v: TripValues) => void }) {
  const [values, setValues] = useState<TripValues>({ name: data.name ?? "", destination: data.destination ?? "", departsOn: data.departsOn ?? "" });
  const template = data.kind === "template";
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(values);
      }}
    >
      {template ? (
        <Field label="Template name" name="templateName" required maxLength={LIMITS.name} value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} />
      ) : (
        <TripFields values={values} onChange={setValues} />
      )}
      <Button type="submit" size="lg" className="w-full" disabled={template && !values.name.trim()}>
        Save
      </Button>
    </form>
  );
}

type ItemValues = { label: string; notes: string; categoryId: string | null };

function ItemSheet({
  item,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  item: ChecklistItem | null;
  categories: ChecklistCategory[];
  onClose: () => void;
  onSave: (item: ChecklistItem, v: ItemValues) => void;
  onDelete: (item: ChecklistItem) => void;
}) {
  return (
    <Sheet open={item !== null} onClose={onClose} title="Edit item">
      {item ? <ItemForm key={item.id} item={item} categories={categories} onSave={onSave} onDelete={onDelete} /> : null}
    </Sheet>
  );
}

function ItemForm({
  item,
  categories,
  onSave,
  onDelete,
}: {
  item: ChecklistItem;
  categories: ChecklistCategory[];
  onSave: (item: ChecklistItem, v: ItemValues) => void;
  onDelete: (item: ChecklistItem) => void;
}) {
  const [values, setValues] = useState<ItemValues>({ label: item.label, notes: item.notes ?? "", categoryId: item.categoryId });
  const [confirming, setConfirming] = useState(false);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (values.label.trim()) onSave(item, values);
      }}
    >
      <Field label="Item" name="label" required maxLength={LIMITS.label} value={values.label} onChange={(e) => setValues({ ...values, label: e.target.value })} />
      <TextareaField label="Notes (optional)" name="notes" maxLength={LIMITS.notes} value={values.notes} onChange={(e) => setValues({ ...values, notes: e.target.value })} />
      {categories.length ? (
        <SelectField label="Category" name="category" value={values.categoryId ?? ""} onChange={(e) => setValues({ ...values, categoryId: e.target.value || null })}>
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={!values.label.trim()}>
        Save
      </Button>
      {confirming ? (
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-accent/40 bg-accent/10 p-3">
          <p className="col-span-2 font-semibold">Delete “{item.label}”? This can’t be undone.</p>
          <Button type="button" variant="secondary" size="lg" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button type="button" size="lg" onClick={() => onDelete(item)}>
            Delete
          </Button>
        </div>
      ) : (
        <Button type="button" variant="ghost" size="lg" className="w-full" onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden className="size-5" />
          Delete item
        </Button>
      )}
    </form>
  );
}

function CategorySheet({ category, onClose, onSave }: { category: ChecklistCategory | null; onClose: () => void; onSave: (c: ChecklistCategory, name: string) => void }) {
  return (
    <Sheet open={category !== null} onClose={onClose} title="Rename category">
      {category ? <CategoryForm key={category.id} category={category} onSave={onSave} /> : null}
    </Sheet>
  );
}

function CategoryForm({ category, onSave }: { category: ChecklistCategory; onSave: (c: ChecklistCategory, name: string) => void }) {
  const [name, setName] = useState(category.name);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(category, name.trim());
      }}
    >
      <Field label="Category name" name="categoryName" required maxLength={LIMITS.category} value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="lg" className="w-full" disabled={!name.trim()}>
        Save
      </Button>
    </form>
  );
}

function RemoveSheet({ open, data, onClose }: { open: boolean; data: ChecklistDetail; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const template = data.kind === "template";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={template ? "Delete this template?" : "Remove this checklist?"}
      description={
        template
          ? "It is deleted permanently. Checklists already started from it keep all their items."
          : data.sourceTemplateName
            ? `It is removed permanently. The template “${data.sourceTemplateName}” is not changed.`
            : "It is removed permanently."
      }
    >
      <div className="grid grid-cols-2 gap-3">
        {error ? <p className="col-span-2 text-sm text-accent-hot" role="alert">{error}</p> : null}
        <Button type="button" variant="secondary" size="lg" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await deleteChecklist(data.id);
              if (!r.ok) return setError(r.error);
              onClose();
              router.push("/garage/checklists");
            })
          }
        >
          {template ? "Delete" : "Remove"}
        </Button>
      </div>
    </Sheet>
  );
}

function CopyAsTemplateSheet({
  open,
  data,
  duplicate,
  onClose,
  onDone,
}: {
  open: boolean;
  data: ChecklistDetail;
  duplicate: boolean;
  onClose: () => void;
  onDone: (id: string, name: string) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={duplicate ? "Duplicate template" : "Save as template"}
      description={duplicate ? undefined : "A reusable copy of this list, with every box unticked. Trip details aren’t copied."}
    >
      {open ? <CopyForm key={String(duplicate)} data={data} duplicate={duplicate} onDone={onDone} /> : null}
    </Sheet>
  );
}

function CopyForm({ data, duplicate, onDone }: { data: ChecklistDetail; duplicate: boolean; onDone: (id: string, name: string) => void }) {
  const router = useRouter();
  const [name, setName] = useState(duplicate ? `${data.name} (copy)` : checklistTitle(data));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [id] = useState(randomUuid);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await createChecklist({ id, kind: "template", fromId: data.id, name });
          if (!r.ok) return setError(r.error);
          if (duplicate) router.push(`/garage/checklists/${id}`);
          else onDone(id, name.trim());
        });
      }}
    >
      <Field
        label="Template name"
        name="templateName"
        required
        maxLength={LIMITS.name}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error ?? undefined}
      />
      <Button type="submit" size="lg" className="w-full" disabled={pending || !name.trim()}>
        <Save aria-hidden className="size-5" />
        {duplicate ? "Duplicate" : "Save template"}
      </Button>
    </form>
  );
}
