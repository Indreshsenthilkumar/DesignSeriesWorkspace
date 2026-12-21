import type { ReactNode } from "react";

export const ANNOUNCEMENT_TEXT_COLORS = [
  { label: "Blue", hex: "#1A73E8" },
  { label: "Red", hex: "#D93025" },
  { label: "Green", hex: "#1E8E3E" },
  { label: "Amber", hex: "#E37400" },
  { label: "Purple", hex: "#9334E6" },
] as const;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Strips `**bold**` and `[color=#HEX]...[/color]` markers for plain-text
 * previews and push notification payloads.
 */
export function stripAnnouncementFormatting(text: string): string {
  return text
    .replace(/\[color=#[0-9a-fA-F]{6}\]([\s\S]*?)\[\/color\]/g, "$1")
    .replace(/\*\*([\s\S]*?)\*\*/g, "$1");
}

function parseInlineNodes(
  input: string,
  keyPrefix: string,
  depth = 0
): ReactNode[] {
  if (!input) return [];
  if (depth > 4) return [input];

  const nodes: ReactNode[] = [];
  // Match either [color=#RRGGBB]...[/color] or **...**
  const tokenRe = /\[color=(#[0-9a-fA-F]{6})\]([\s\S]*?)\[\/color\]|\*\*([\s\S]*?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(input)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(input.slice(lastIndex, match.index));
    }

    if (match[1] !== undefined && match[2] !== undefined) {
      const hex = HEX_COLOR_RE.test(match[1]) ? match[1] : undefined;
      nodes.push(
        <span
          key={`${keyPrefix}-c-${idx}`}
          style={hex ? { color: hex } : undefined}
        >
          {parseInlineNodes(match[2], `${keyPrefix}-c-${idx}`, depth + 1)}
        </span>
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${idx}`}
          className="font-semibold"
          style={{ color: "inherit" }}
        >
          {parseInlineNodes(match[3], `${keyPrefix}-b-${idx}`, depth + 1)}
        </strong>
      );
    }

    idx++;
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < input.length) {
    nodes.push(input.slice(lastIndex));
  }

  return nodes;
}

/**
 * Safely renders announcement text with `**bold**` and `[color=#RRGGBB]...[/color]`
 * formatting as pure React elements (no HTML injection / dangerouslySetInnerHTML).
 */
export function FormattedAnnouncementText({ text }: { text: string }) {
  return <>{parseInlineNodes(text, "ann")}</>;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Converts stored `**bold**` / `[color=#HEX]...[/color]` markup into safe HTML
 * for the WYSIWYG contentEditable editor.
 */
export function announcementMarkupToHtml(text: string): string {
  if (!text) return "";
  let html = escapeHtml(text);
  // Process color tags and bold tags (support nested combinations)
  for (let i = 0; i < 4; i++) {
    html = html.replace(
      /\[color=(#[0-9a-fA-F]{6})\]([\s\S]*?)\[\/color\]/g,
      '<span style="color:$1">$2</span>'
    );
    html = html.replace(/\*\*([\s\S]*?)\*\*/g, "<strong>$1</strong>");
  }
  return html.replace(/\n/g, "<br>");
}

export function normalizeCssColorToHex(color: string): string | null {
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  const shortHex = trimmed.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
  if (shortHex) {
    return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`.toUpperCase();
  }
  const rgb = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n)))
        .toString(16)
        .padStart(2, "0")
        .toUpperCase();
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  return null;
}

/**
 * Serializes a contentEditable DOM element into canonical `**bold**` and
 * `[color=#HEX]...[/color]` markup without any HTML tags.
 */
export function serializeEditorElementToMarkup(root: HTMLElement): string {
  function walk(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? "").replace(/\u00A0/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === "BR") return "\n";

    let inner = "";
    for (const child of Array.from(el.childNodes)) {
      inner += walk(child);
    }

    const isBold =
      tag === "B" ||
      tag === "STRONG" ||
      el.style.fontWeight === "bold" ||
      Number(el.style.fontWeight) >= 600;

    const rawColor = el.style.color || el.getAttribute("color") || "";
    const hexColor = rawColor ? normalizeCssColorToHex(rawColor) : null;

    let out = inner;
    if (out.trim().length > 0) {
      if (hexColor) out = `[color=${hexColor}]${out}[/color]`;
      if (isBold) out = `**${out}**`;
    }

    if ((tag === "DIV" || tag === "P") && el.previousSibling) {
      out = out.startsWith("\n") ? out : `\n${out}`;
    }

    return out;
  }

  return walk(root).replace(/\n{3,}/g, "\n\n").trimEnd();
}
