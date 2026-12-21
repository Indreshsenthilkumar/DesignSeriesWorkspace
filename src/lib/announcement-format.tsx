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
