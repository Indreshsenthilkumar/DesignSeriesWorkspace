"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ConsolePassesTabs({
  slotsView,
  skillsView,
}: {
  slotsView: ReactNode;
  skillsView: ReactNode;
}) {
  const [tab, setTab] = useState<"slots" | "skills">("slots");

  return (
    <div className="space-y-4">
      <div
        className="inline-flex items-center gap-1 rounded-full border p-1"
        style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
      >
        {[
          { key: "slots" as const, label: "Slot Approvals" },
          { key: "skills" as const, label: "My Skills Directory" },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "h-8 rounded-full px-4 text-[12.5px] font-medium transition-colors cursor-pointer",
                active
                  ? "bg-[var(--color-brand-blue)] text-white"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "slots" ? slotsView : skillsView}
    </div>
  );
}
