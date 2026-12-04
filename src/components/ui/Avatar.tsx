"use client";

import { useEffect, useState } from "react";

import { accentFor, cn, initials } from "@/lib/utils";
import { useAvatarMap } from "./AvatarContext";

/**
 * Identity chip. Displays the user's uploaded profile photo in a crisp circle
 * when present, or falls back to their typographic initials on brand tints.
 */
export function Avatar({
  name,
  seed,
  src,
  size = 36,
  className,
  ring = false,
}: {
  name: string;
  /** Anything stable per user (id, email). Used for tint + global avatar lookup. */
  seed?: string;
  /** Optional explicit avatar URL override. */
  src?: string | null;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const { avatarMap } = useAvatarMap();
  const resolvedSrc = (src && src.trim()) || (seed ? avatarMap[seed] : undefined) || "";
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const tone = accentFor(seed || name);
  const showImage = Boolean(resolvedSrc && !failed);

  return (
    <span
      data-accent={tone}
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-full font-bold",
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        background: "var(--tone-soft)",
        color: "var(--tone)",
        boxShadow: ring
          ? "0 0 0 2px var(--surface-raised), 0 0 0 3.5px var(--tone)"
          : "inset 0 0 0 1px color-mix(in srgb, var(--tone) 26%, transparent)",
        letterSpacing: "-0.02em",
      }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt=""
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}

/** Avatar + name + secondary line, the standard person cell in tables and lists. */
export function PersonCell({
  name,
  meta,
  seed,
  src,
  size = 34,
  className,
}: {
  name: string;
  meta?: string;
  seed?: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <Avatar name={name} seed={seed} src={src} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
          {name}
        </span>
        {meta ? (
          <span className="block truncate text-[11.5px]" style={{ color: "var(--text-muted)" }}>
            {meta}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** Overlapping avatar stack for "who is in this cohort" summaries. */
export function AvatarStack({
  people,
  max = 5,
  size = 28,
}: {
  people: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  max?: number;
  size?: number;
}) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;

  return (
    <span className="flex items-center">
      {shown.map((person, index) => (
        <span
          key={person.id}
          className="rounded-full"
          style={{
            marginLeft: index === 0 ? 0 : -size * 0.32,
            zIndex: max - index,
            boxShadow: "0 0 0 2px var(--surface-raised)",
          }}
        >
          <Avatar name={person.name} seed={person.id} src={person.avatarUrl} size={size} />
        </span>
      ))}
      {rest > 0 ? (
        <span
          className="grid place-items-center rounded-full text-[11px] font-bold"
          style={{
            width: size,
            height: size,
            marginLeft: -size * 0.32,
            background: "var(--surface-inset)",
            color: "var(--text-muted)",
            boxShadow: "0 0 0 2px var(--surface-raised)",
          }}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
