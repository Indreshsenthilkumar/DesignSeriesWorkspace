"use client";

import { useEffect, useRef } from "react";

import {
  ANNOUNCEMENT_TEXT_COLORS,
  announcementMarkupToHtml,
  serializeEditorElementToMarkup,
} from "@/lib/announcement-format";
import { cn } from "@/lib/utils";

export function AnnouncementRichEditor({
  id,
  value,
  onChange,
  placeholder = "Write the announcement details…",
  invalid = false,
  minHeightClass = "min-h-[130px]",
}: {
  id: string;
  value: string;
  onChange: (nextMarkup: string) => void;
  placeholder?: string;
  invalid?: boolean;
  minHeightClass?: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSerializedRef = useRef<string>(value);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    // Only re-hydrate DOM when `value` changes externally (e.g. initial load / reset)
    if (value !== lastSerializedRef.current || el.innerHTML === "") {
      el.innerHTML = announcementMarkupToHtml(value);
      lastSerializedRef.current = value;
    }
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const serialized = serializeEditorElementToMarkup(el).slice(0, 4000);
    lastSerializedRef.current = serialized;
    onChange(serialized);
  };

  const applyCommand = (command: "bold" | "foreColor" | "removeFormat", arg?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      if (command === "foreColor" && arg) {
        document.execCommand("styleWithCSS", false, "true");
        document.execCommand("foreColor", false, arg);
      } else if (command === "removeFormat") {
        document.execCommand("removeFormat", false);
      } else {
        document.execCommand(command, false);
      }
    } catch {
      /* ignore browser execCommand quirks */
    }
    emitChange();
  };

  const isEmpty = !value.trim();

  return (
    <div className="space-y-2">
      {/* WYSIWYG Toolbar */}
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5"
        style={{ borderColor: "var(--line-default)", background: "var(--surface-sunken)" }}
      >
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("bold")}
          title="Bold selected text"
          className="inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-[12px] font-bold transition-colors hover:bg-[var(--surface-raised)] cursor-pointer"
          style={{ borderColor: "var(--line-default)", color: "var(--text-strong)" }}
        >
          B
        </button>

        <span className="h-4 w-px mx-0.5" style={{ background: "var(--line-default)" }} />

        {ANNOUNCEMENT_TEXT_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyCommand("foreColor", c.hex)}
            title={`Text color: ${c.label}`}
            className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--surface-raised)] cursor-pointer"
            style={{ borderColor: "var(--line-default)", color: c.hex }}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.hex }} />
            <span className="hidden sm:inline">{c.label}</span>
          </button>
        ))}

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("removeFormat")}
          title="Reset text formatting"
          className="inline-flex h-7 items-center rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--surface-raised)] cursor-pointer"
          style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
        >
          Reset
        </button>

        <label
          title="Custom text color"
          className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer hover:bg-[var(--surface-raised)]"
          style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
        >
          <span>Custom</span>
          <input
            type="color"
            defaultValue="#1A73E8"
            onChange={(e) => applyCommand("foreColor", e.target.value.toUpperCase())}
            className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
      </div>

      {/* WYSIWYG Editable Surface */}
      <div className="relative">
        {isEmpty ? (
          <span
            aria-hidden
            className="pointer-events-none absolute left-3 top-3 text-[13px] text-[var(--text-faint)]"
          >
            {placeholder}
          </span>
        ) : null}
        <div
          id={id}
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          onInput={emitChange}
          onBlur={emitChange}
          onPaste={(e) => {
            e.preventDefault();
            const plain = e.clipboardData.getData("text/plain");
            document.execCommand("insertText", false, plain);
            emitChange();
          }}
          className={cn(
            minHeightClass,
            "w-full rounded-[12px] border p-3 text-[13px] leading-relaxed whitespace-pre-wrap break-words focus:outline-none focus:ring-2",
            invalid
              ? "border-[var(--color-brand-red)] focus:ring-rose-500/20"
              : "border-[var(--line-default)] focus:border-[var(--accent)] focus:ring-[var(--ring)]/20"
          )}
          style={{
            background: "var(--surface-raised)",
            color: "var(--text-default)",
          }}
        />
      </div>
    </div>
  );
}
