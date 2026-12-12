"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import type { NoteColor } from "@/lib/constants";
import { relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type NoteRow = {
  id: string;
  title: string;
  body: string;
  color: string;
  pinned: boolean;
  updatedAt: string;
};

type PastelKey = "peach" | "lavender" | "lime" | "sky" | "rose" | "slate";

const PASTEL_PALETTE: Record<
  PastelKey,
  {
    label: string;
    swatch: string;
    cardClass: string;
    pillClass: string;
    barBgClass: string;
    barFillClass: string;
  }
> = {
  peach: {
    label: "Peach",
    swatch: "#FFD8A8",
    cardClass:
      "bg-[#FFE4BE] text-[#1F1F1F] border-[#F4CF9B] dark:bg-[#3A2B18] dark:text-[#FCE7C8] dark:border-[#584124]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#FCE7C8]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#F5BA72]",
  },
  lavender: {
    label: "Lavender",
    swatch: "#E7CEFF",
    cardClass:
      "bg-[#EBD5FF] text-[#1F1F1F] border-[#D9BCF8] dark:bg-[#2F2140] dark:text-[#EEDBFF] dark:border-[#493463]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#EEDBFF]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#C99BF8]",
  },
  lime: {
    label: "Lime",
    swatch: "#D7F397",
    cardClass:
      "bg-[#DDF5A7] text-[#1F1F1F] border-[#C9E68B] dark:bg-[#23331A] dark:text-[#E4F7C5] dark:border-[#39512A]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#E4F7C5]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#A6DF63]",
  },
  sky: {
    label: "Sky",
    swatch: "#BAE4FC",
    cardClass:
      "bg-[#CBEAFC] text-[#1F1F1F] border-[#B2DCF4] dark:bg-[#192D3D] dark:text-[#D9F0FF] dark:border-[#294760]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#D9F0FF]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#77C3F2]",
  },
  rose: {
    label: "Rose",
    swatch: "#FACBC8",
    cardClass:
      "bg-[#FCD6D3] text-[#1F1F1F] border-[#F2BFBB] dark:bg-[#3A2024] dark:text-[#FCDDDD] dark:border-[#573036]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#FCDDDD]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#F1948E]",
  },
  slate: {
    label: "Stone",
    swatch: "#E2E6EE",
    cardClass:
      "bg-[#EFF2F7] text-[#1F1F1F] border-[#DFE4EC] dark:bg-[#23262E] dark:text-[#E8EAED] dark:border-[#353A46]",
    pillClass:
      "bg-white/90 text-[#1F1F1F] dark:bg-black/30 dark:text-[#E8EAED]",
    barBgClass: "bg-white/65 dark:bg-black/35",
    barFillClass: "bg-white dark:bg-[#9AA0A6]",
  },
};

const PASTEL_KEYS: PastelKey[] = ["peach", "lavender", "lime", "sky", "rose", "slate"];

function resolvePastelKey(color: string): PastelKey {
  if (color === "amber" || color === "peach") return "peach";
  if (color === "lavender") return "lavender";
  if (color === "green" || color === "lime") return "lime";
  if (color === "blue" || color === "sky") return "sky";
  if (color === "red" || color === "rose") return "rose";
  return "slate";
}

function parseChecklist(body: string): {
  items: Array<{ lineIndex: number; checked: boolean; text: string }>;
  progressPct: number | null;
} {
  const lines = body.split("\n");
  const items: Array<{ lineIndex: number; checked: boolean; text: string }> = [];
  lines.forEach((line, idx) => {
    const m = line.match(/^\s*-\s*\[([ xX])\]\s*(.*)$/);
    if (m) {
      items.push({ lineIndex: idx, checked: m[1].toLowerCase() === "x", text: m[2] });
    }
  });
  if (items.length === 0) return { items: [], progressPct: null };
  const done = items.filter((i) => i.checked).length;
  return { items, progressPct: Math.round((done / items.length) * 100) };
}

function formatShortUpdated(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

const BLANK_DRAFT = { title: "", body: "", color: "peach" as NoteColor };

export function NotesClient({ notes: initialNotes }: { notes: NoteRow[] }) {
  const toast = useToast();

  const [notes, setNotes] = useState<NoteRow[]>(initialNotes);
  const [editing, setEditing] = useState<NoteRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState(BLANK_DRAFT);
  const [deleting, setDeleting] = useState<NoteRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [colorFilter, setColorFilter] = useState<PastelKey | "ALL">("ALL");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [layout, setLayout] = useState<"GRID" | "LIST">("GRID");
  const [colorMenuId, setColorMenuId] = useState<string | null>(null);

  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    setNotes(initialNotes);
  }, [initialNotes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((note) => {
      if (pinnedOnly && !note.pinned) return false;
      if (colorFilter !== "ALL" && resolvePastelKey(note.color) !== colorFilter) return false;
      if (!q) return true;
      return `${note.title} ${note.body}`.toLowerCase().includes(q);
    });
  }, [notes, query, colorFilter, pinnedOnly]);

  const pinned = filtered.filter((n) => n.pinned);
  const rest = filtered.filter((n) => !n.pinned);

  // Debounced autosave while editing an existing note
  useEffect(() => {
    if (!editing) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);

    saveTimer.current = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/notes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editing.id,
            title: draft.title || "Untitled note",
            body: draft.body,
            color: draft.color,
          }),
        });
        if (res.ok) {
          const nowIso = new Date().toISOString();
          setSavedAt(nowIso);
          setNotes((prev) =>
            prev.map((n) =>
              n.id === editing.id
                ? { ...n, title: draft.title || "Untitled note", body: draft.body, color: draft.color, updatedAt: nowIso }
                : n
            )
          );
        }
      } catch {
        /* ignore transient autosave failure */
      }
    }, 850);

    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [draft, editing]);

  const openNew = () => {
    setDraft(BLANK_DRAFT);
    setSavedAt(null);
    setCreating(true);
  };

  const openExisting = (note: NoteRow) => {
    setDraft({ title: note.title, body: note.body, color: resolvePastelKey(note.color) as NoteColor });
    setSavedAt(null);
    setEditing(note);
  };

  const create = async () => {
    if (!draft.title.trim() && !draft.body.trim()) {
      toast.warning("Nothing to save", "Add a title or some text first.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title.trim() || "Untitled note",
          body: draft.body,
          color: draft.color,
        }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not save the note", payload.error);
        return;
      }
      if (payload.data) {
        const created = payload.data as NoteRow & { updatedAt: string | Date };
        setNotes((prev) => [
          {
            id: created.id,
            title: created.title,
            body: created.body,
            color: created.color,
            pinned: Boolean(created.pinned),
            updatedAt: typeof created.updatedAt === "string" ? created.updatedAt : new Date(created.updatedAt).toISOString(),
          },
          ...prev,
        ]);
      }
      toast.success("Note saved");
      setCreating(false);
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  const duplicateNote = async (source: { title: string; body: string; color: string }) => {
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `${source.title || "Untitled note"} (Copy)`.slice(0, 120),
          body: source.body,
          color: resolvePastelKey(source.color),
        }),
      });
      const payload = await response.json();
      if (payload.ok) {
        if (payload.data) {
          const created = payload.data as NoteRow & { updatedAt: string | Date };
          setNotes((prev) => [
            {
              id: created.id,
              title: created.title,
              body: created.body,
              color: created.color,
              pinned: Boolean(created.pinned),
              updatedAt: typeof created.updatedAt === "string" ? created.updatedAt : new Date(created.updatedAt).toISOString(),
            },
            ...prev,
          ]);
        }
        toast.success("Note duplicated");
      }
    } catch {
      toast.error("Could not duplicate note");
    }
  };

  const quickUpdateColor = async (note: NoteRow, nextColor: PastelKey) => {
    setColorMenuId(null);
    const prevColor = note.color;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, color: nextColor } : n)));
    try {
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: note.id, color: nextColor }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, color: prevColor } : n)));
      toast.error("Could not change color");
    }
  };

  const toggleChecklistOnCard = async (note: NoteRow, lineIndex: number) => {
    const lines = note.body.split("\n");
    const targetLine = lines[lineIndex];
    if (!targetLine) return;
    lines[lineIndex] = targetLine.replace(
      /^(\s*-\s*\[)([ xX])(\]\s*)/,
      (_, pre, mark, post) => `${pre}${mark.toLowerCase() === "x" ? " " : "x"}${post}`
    );
    const nextBody = lines.join("\n");
    const prevBody = note.body;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, body: nextBody } : n)));
    try {
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: note.id, body: nextBody }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, body: prevBody } : n)));
      toast.error("Could not update checklist");
    }
  };

  const togglePin = async (note: NoteRow) => {
    const prevPinned = note.pinned;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, pinned: !n.pinned } : n)));
    try {
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: note.id, pinned: !note.pinned }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, pinned: prevPinned } : n)));
      toast.error("Could not update the note");
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await fetch("/api/notes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleting.id }),
      });
      if (!res.ok) throw new Error("Failed");
      toast.success("Note deleted");
      setNotes((prev) => prev.filter((n) => n.id !== deleting.id));
      setDeleting(null);
      setEditing(null);
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Clean Google Workspace Toolbar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="min-w-[200px] flex-1 sm:max-w-xs">
            <Input
              icon="search"
              placeholder="Search your notes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search notes"
            />
          </div>

          {/* Color Filter Swatches */}
          <div
            className="flex items-center gap-1.5 rounded-full border px-2.5 py-1.5"
            style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
          >
            <button
              type="button"
              onClick={() => setColorFilter("ALL")}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors cursor-pointer",
                colorFilter === "ALL"
                  ? "bg-[var(--text-strong)] text-[var(--surface-raised)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              )}
            >
              All
            </button>
            {PASTEL_KEYS.map((key) => {
              const active = colorFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColorFilter(active ? "ALL" : key)}
                  title={`Filter by ${PASTEL_PALETTE[key].label}`}
                  aria-label={`Filter by ${PASTEL_PALETTE[key].label}`}
                  className={cn(
                    "h-5 w-5 rounded-full border border-black/15 transition-transform cursor-pointer",
                    active ? "scale-115 ring-2 ring-[var(--color-brand-blue)] ring-offset-1" : "hover:scale-110"
                  )}
                  style={{ background: PASTEL_PALETTE[key].swatch }}
                />
              );
            })}
          </div>

          {/* Pinned Filter */}
          <button
            type="button"
            onClick={() => setPinnedOnly((v) => !v)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors cursor-pointer",
              pinnedOnly
                ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/35"
                : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="pin" className="h-3.5 w-3.5" />
            Pinned
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Grid / List View Switcher */}
          <div
            className="hidden sm:inline-flex rounded-full border p-0.5"
            style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
          >
            <button
              type="button"
              onClick={() => setLayout("GRID")}
              aria-label="Grid view"
              title="Grid view"
              className={cn(
                "grid h-8 w-8 place-items-center rounded-full transition-colors cursor-pointer",
                layout === "GRID" ? "bg-[var(--surface-inset)] text-[var(--color-brand-blue)]" : "text-[var(--text-muted)]"
              )}
            >
              <Icon name="grid" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setLayout("LIST")}
              aria-label="List view"
              title="List view"
              className={cn(
                "grid h-8 w-8 place-items-center rounded-full transition-colors cursor-pointer",
                layout === "LIST" ? "bg-[var(--surface-inset)] text-[var(--color-brand-blue)]" : "text-[var(--text-muted)]"
              )}
            >
              <Icon name="clipboard" className="h-4 w-4" />
            </button>
          </div>

          <Button icon="plus" onClick={openNew} className="hidden sm:inline-flex">
            New note
          </Button>
        </div>
      </div>

      {notes.length === 0 ? (
        <EmptyState
          tone="green"
          title="Your notebook is empty"
          description="Keep sprint checklists, ideas, and quick notes organized in colorful cards."
          action={
            <Button icon="plus" onClick={openNew}>
              Write your first note
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState compact icon="search" title="No notes match those filters" />
      ) : (
        <div className="flex flex-col gap-6">
          {pinned.length > 0 ? (
            <section>
              <h2
                className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em]"
                style={{ color: "var(--text-faint)" }}
              >
                <Icon name="pin" className="h-3.5 w-3.5" />
                Pinned ({pinned.length})
              </h2>
              <NoteGrid
                notes={pinned}
                layout={layout}
                colorMenuId={colorMenuId}
                setColorMenuId={setColorMenuId}
                onOpen={openExisting}
                onPin={togglePin}
                onColor={quickUpdateColor}
                onDuplicate={duplicateNote}
                onToggleChecklist={toggleChecklistOnCard}
                onDelete={setDeleting}
              />
            </section>
          ) : null}

          {rest.length > 0 ? (
            <section>
              {pinned.length > 0 ? (
                <h2
                  className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.1em]"
                  style={{ color: "var(--text-faint)" }}
                >
                  Notes ({rest.length})
                </h2>
              ) : null}
              <NoteGrid
                notes={rest}
                layout={layout}
                colorMenuId={colorMenuId}
                setColorMenuId={setColorMenuId}
                onOpen={openExisting}
                onPin={togglePin}
                onColor={quickUpdateColor}
                onDuplicate={duplicateNote}
                onToggleChecklist={toggleChecklistOnCard}
                onDelete={setDeleting}
              />
            </section>
          ) : null}
        </div>
      )}

      {/* New Note Modal */}
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New note"
        description="Private scratchpad — only visible to you."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={create} loading={busy}>
              Save note
            </Button>
          </>
        }
      >
        <NoteFields draft={draft} setDraft={setDraft} />
      </Modal>

      {/* Edit Note Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit note"
        description={savedAt ? `Saved ${relativeTime(savedAt)}` : "Autosaves as you type."}
        footer={
          <>
            <Button
              variant="ghost"
              icon="trash"
              onClick={() => editing && setDeleting(editing)}
              className="mr-auto"
              style={{ color: "var(--color-brand-red)" }}
            >
              Delete
            </Button>
            <Button
              variant="ghost"
              icon="plus"
              onClick={() => editing && duplicateNote({ title: draft.title, body: draft.body, color: draft.color })}
            >
              Duplicate
            </Button>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Done
            </Button>
          </>
        }
      >
        <NoteFields draft={draft} setDraft={setDraft} />
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        destructive
        title="Delete this note?"
        message="This cannot be undone."
        confirmLabel="Delete note"
      />

      <MobileFAB onClick={openNew} label="New note" />
    </>
  );
}

// ---------------------------------------------------------------------------

function NoteGrid({
  notes,
  layout,
  colorMenuId,
  setColorMenuId,
  onOpen,
  onPin,
  onColor,
  onDuplicate,
  onToggleChecklist,
  onDelete,
}: {
  notes: NoteRow[];
  layout: "GRID" | "LIST";
  colorMenuId: string | null;
  setColorMenuId: (id: string | null) => void;
  onOpen: (note: NoteRow) => void;
  onPin: (note: NoteRow) => void;
  onColor: (note: NoteRow, color: PastelKey) => void;
  onDuplicate: (note: NoteRow) => void;
  onToggleChecklist: (note: NoteRow, lineIndex: number) => void;
  onDelete: (note: NoteRow) => void;
}) {
  return (
    <ul
      className={cn(
        "grid gap-3.5",
        layout === "GRID" ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" : "grid-cols-1 max-w-3xl"
      )}
    >
      {notes.map((note) => {
        const key = resolvePastelKey(note.color);
        const theme = PASTEL_PALETTE[key];
        const checklist = parseChecklist(note.body);
        const paletteOpen = colorMenuId === note.id;

        return (
          <li
            key={note.id}
            className={cn(
              "group relative flex min-h-[195px] flex-col justify-between rounded-[22px] border p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md",
              theme.cardClass
            )}
          >
            {/* Top Row: Date Pill + Quick Actions */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium shadow-2xs",
                    theme.pillClass
                  )}
                >
                  <Icon name={note.pinned ? "pin" : "calendar"} className="h-3.5 w-3.5 opacity-80" />
                  {formatShortUpdated(note.updatedAt)}
                </span>

                <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => setColorMenuId(paletteOpen ? null : note.id)}
                    title="Change color"
                    aria-label="Change color"
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full border border-black/10 transition-transform hover:scale-105 cursor-pointer",
                      theme.pillClass
                    )}
                  >
                    <span className="h-3.5 w-3.5 rounded-full border border-black/20" style={{ background: theme.swatch }} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPin(note)}
                    title={note.pinned ? "Unpin" : "Pin"}
                    aria-label={note.pinned ? "Unpin note" : "Pin note"}
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full transition-colors cursor-pointer",
                      theme.pillClass
                    )}
                  >
                    <Icon name="pin" className={cn("h-3.5 w-3.5", note.pinned ? "opacity-100" : "opacity-60")} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(note)}
                    title="Duplicate note"
                    aria-label="Duplicate note"
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full transition-colors cursor-pointer",
                      theme.pillClass
                    )}
                  >
                    <Icon name="plus" className="h-3.5 w-3.5 opacity-75" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(note)}
                    title="Delete note"
                    aria-label="Delete note"
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full transition-colors hover:text-[#d93025] cursor-pointer",
                      theme.pillClass
                    )}
                  >
                    <Icon name="trash" className="h-3.5 w-3.5 opacity-75" />
                  </button>
                </div>
              </div>

              {/* Quick Color Swatch Popover */}
              {paletteOpen ? (
                <div
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/95 dark:bg-[#1f2228] px-2.5 py-1.5 shadow-md"
                >
                  {PASTEL_KEYS.map((cKey) => (
                    <button
                      key={cKey}
                      type="button"
                      onClick={() => onColor(note, cKey)}
                      aria-label={`Set ${PASTEL_PALETTE[cKey].label} color`}
                      className={cn(
                        "h-5 w-5 rounded-full border border-black/15 transition-transform cursor-pointer hover:scale-110",
                        key === cKey && "ring-2 ring-[#1a73e8] ring-offset-1"
                      )}
                      style={{ background: PASTEL_PALETTE[cKey].swatch }}
                    />
                  ))}
                </div>
              ) : null}

              {/* Title & Body Preview */}
              <button
                type="button"
                onClick={() => onOpen(note)}
                className="mt-3.5 block w-full text-left cursor-pointer"
              >
                <h3 className="text-[16px] sm:text-[17px] font-bold leading-snug tracking-[-0.015em] break-words">
                  {note.title}
                </h3>

                {checklist.items.length > 0 ? null : (
                  <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed opacity-80 break-words">
                    {note.body || "Tap to write…"}
                  </p>
                )}
              </button>

              {/* Interactive Checklist Preview if present */}
              {checklist.items.length > 0 ? (
                <ul className="mt-2.5 flex flex-col gap-1.5 text-[12.5px]">
                  {checklist.items.slice(0, 4).map((item) => (
                    <li key={item.lineIndex} className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleChecklist(note, item.lineIndex)}
                        aria-label="Toggle checklist item"
                        className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border border-current/40 bg-white/60 dark:bg-black/25 cursor-pointer"
                      >
                        {item.checked ? <Icon name="check" className="h-3 w-3" /> : null}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpen(note)}
                        className={cn("text-left leading-snug truncate flex-1 cursor-pointer", item.checked && "line-through opacity-55")}
                      >
                        {item.text || "Checklist item"}
                      </button>
                    </li>
                  ))}
                  {checklist.items.length > 4 ? (
                    <li className="text-[11px] opacity-65">+{checklist.items.length - 4} more items</li>
                  ) : null}
                </ul>
              ) : null}
            </div>

            {/* Bottom Progress Pill (like attached screenshot) or quiet timestamp */}
            {checklist.progressPct !== null ? (
              <div className="mt-4 flex items-center gap-2.5">
                <div className={cn("h-2.5 flex-1 overflow-hidden rounded-full", theme.barBgClass)}>
                  <div
                    className={cn("h-full rounded-full transition-all duration-300", theme.barFillClass)}
                    style={{ width: `${checklist.progressPct}%` }}
                  />
                </div>
                <span className="text-[12px] font-bold tabular-nums opacity-85">
                  {checklist.progressPct}%
                </span>
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-between text-[11px] opacity-65">
                <span suppressHydrationWarning>Edited {relativeTime(note.updatedAt)}</span>
                <span>{note.body.trim() ? `${note.body.trim().split(/\s+/).length} words` : "Empty"}</span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------

function NoteFields({
  draft,
  setDraft,
}: {
  draft: { title: string; body: string; color: NoteColor };
  setDraft: React.Dispatch<React.SetStateAction<{ title: string; body: string; color: NoteColor }>>;
}) {
  const activeKey = resolvePastelKey(draft.color);

  const appendChecklistLine = () => {
    setDraft((prev) => {
      const sep = prev.body && !prev.body.endsWith("\n") ? "\n" : "";
      return { ...prev, body: `${prev.body}${sep}- [ ] `.slice(0, 8000) };
    });
  };

  const appendBulletLine = () => {
    setDraft((prev) => {
      const sep = prev.body && !prev.body.endsWith("\n") ? "\n" : "";
      return { ...prev, body: `${prev.body}${sep}• `.slice(0, 8000) };
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="Title" htmlFor="note-title">
        <Input
          id="note-title"
          value={draft.title}
          onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="Sprint checklist"
          maxLength={120}
        />
      </Field>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="note-body" className="text-[12px] font-semibold" style={{ color: "var(--text-default)" }}>
            Note
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={appendChecklistLine}
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
              style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
            >
              + Checklist
            </button>
            <button
              type="button"
              onClick={appendBulletLine}
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
              style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
            >
              + Bullet
            </button>
            <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
              {draft.body.length}/8000
            </span>
          </div>
        </div>
        <Textarea
          id="note-body"
          value={draft.body}
          onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value.slice(0, 8000) }))}
          placeholder="Write anything or add checklist items (- [ ] task) for a progress bar…"
          rows={9}
          className="min-h-[200px]"
        />
      </div>

      <div>
        <p className="mb-2 text-[12px] font-semibold" style={{ color: "var(--text-default)" }}>
          Card colour
        </p>
        <div className="flex flex-wrap gap-2.5">
          {PASTEL_KEYS.map((key) => {
            const selected = activeKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, color: key }))}
                aria-label={`${PASTEL_PALETTE[key].label} note`}
                aria-pressed={selected}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-all cursor-pointer",
                  selected
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/35"
                    : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:border-[var(--line-strong)]"
                )}
              >
                <span
                  className="h-4 w-4 rounded-full border border-black/15"
                  style={{ background: PASTEL_PALETTE[key].swatch }}
                />
                {PASTEL_PALETTE[key].label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
