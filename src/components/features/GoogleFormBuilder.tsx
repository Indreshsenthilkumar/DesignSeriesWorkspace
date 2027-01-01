"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import {
  FORM_SUBMIT_ROUTE,
  type AnnouncementFieldType,
  type AnnouncementFormField,
} from "@/lib/announcement-form";
import { cn } from "@/lib/utils";

function isoToIstLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

function istLocalInputToIso(localStr: string): string | null {
  if (!localStr || !localStr.trim()) return null;
  const d = new Date(`${localStr.trim()}:00+05:30`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function GoogleFormBuilder({
  formFields,
  setFormFields,
  allowResponseEdit,
  setAllowResponseEdit,
  formDeadline,
  setFormDeadline,
}: {
  formFields: AnnouncementFormField[];
  setFormFields: React.Dispatch<React.SetStateAction<AnnouncementFormField[]>>;
  allowResponseEdit: boolean;
  setAllowResponseEdit: (v: boolean) => void;
  formDeadline: string | null;
  setFormDeadline: (v: string | null) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(() => formFields[0]?.id ?? null);

  // Ensure every form starts with at least one Section header at index 0
  const sectionsMeta = useMemo(() => {
    const secs: Array<{ id: string; title: string; index: number }> = [];
    for (let i = 0; i < formFields.length; i++) {
      if (formFields[i].type === "SECTION") {
        secs.push({
          id: formFields[i].id,
          title: formFields[i].label || `Section ${secs.length + 1}`,
          index: i,
        });
      }
    }
    return secs;
  }, [formFields]);

  const insertAfter = (afterIndex: number, item: AnnouncementFormField) => {
    setFormFields((prev) => {
      const next = [...prev];
      // Make sure there is a SECTION header at index 0 if adding a question first
      if (next.length === 0 && item.type !== "SECTION") {
        next.push({
          id: `sec_${Date.now().toString(36)}`,
          label: "Section 1",
          type: "SECTION",
          required: false,
          options: [],
          placeholder: "",
          description: "",
          nextSectionId: null,
        });
        next.push(item);
        return next;
      }
      next.splice(afterIndex + 1, 0, item);
      return next;
    });
    setActiveId(item.id);
  };

  const addQuestionAfter = (afterIndex: number) => {
    insertAfter(afterIndex, {
      id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      label: "",
      type: "POLL",
      required: true,
      options: ["Yes", "No"],
      placeholder: "",
      condition: null,
    });
  };

  const addSectionAfter = (afterIndex: number) => {
    insertAfter(afterIndex, {
      id: `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      label: `Section ${sectionsMeta.length + 1}`,
      type: "SECTION",
      required: false,
      options: [],
      placeholder: "",
      description: "",
      nextSectionId: null,
    });
  };

  const duplicateItem = (idx: number) => {
    const src = formFields[idx];
    if (!src) return;
    const copy: AnnouncementFormField = {
      ...src,
      id: `${src.type === "SECTION" ? "sec" : "q"}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      options: [...src.options],
      optionRoutes: src.optionRoutes ? { ...src.optionRoutes } : undefined,
      condition: src.condition ? { ...src.condition } : null,
    };
    insertAfter(idx, copy);
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= formFields.length) return;
    // Keep index 0 as a SECTION if there are multiple items
    if (target === 0 && formFields[0]?.type === "SECTION" && formFields[idx]?.type !== "SECTION") {
      return;
    }
    setFormFields((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeItem = (idx: number) => {
    setFormFields((prev) => prev.filter((_, i) => i !== idx));
  };

  // Group items visually by section so it's 100% clear which question belongs to which section
  const groupedSections = useMemo(() => {
    const groups: Array<{
      sectionIndex: number;
      section: AnnouncementFormField | null;
      items: Array<{ field: AnnouncementFormField; globalIdx: number; qNum: number }>;
    }> = [];
    let current: (typeof groups)[number] | null = null;
    let qCounter = 0;

    for (let i = 0; i < formFields.length; i++) {
      const f = formFields[i];
      if (f.type === "SECTION") {
        qCounter = 0;
        current = { sectionIndex: i, section: f, items: [] };
        groups.push(current);
      } else {
        if (!current) {
          current = { sectionIndex: -1, section: null, items: [] };
          groups.push(current);
        }
        qCounter += 1;
        current.items.push({ field: f, globalIdx: i, qNum: qCounter });
      }
    }
    return groups;
  }, [formFields]);

  const deadlineLocal = isoToIstLocalInput(formDeadline);

  return (
    <div className="flex flex-col gap-3">
      {/* Settings Strip: Deadline + Allow Edit */}
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="form-deadline-input"
              className="text-[12px] font-semibold text-[var(--text-strong)]"
            >
              Submission Deadline (IST)
            </label>
            {formDeadline ? (
              <button
                type="button"
                onClick={() => setFormDeadline(null)}
                className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
              >
                Clear
              </button>
            ) : null}
          </div>
          <input
            id="form-deadline-input"
            type="datetime-local"
            value={deadlineLocal}
            onChange={(e) => setFormDeadline(istLocalInputToIso(e.target.value))}
            className="h-9 w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-inset)] px-2.5 text-[12px] text-[var(--text-strong)] outline-none focus:border-[#1a73e8]"
          />
          <p className="text-[10.5px] text-[var(--text-faint)]">
            Optional. After this time, students cannot submit or edit responses.
          </p>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] px-3.5 py-3 cursor-pointer">
          <div>
            <p className="text-[12.5px] font-semibold text-[var(--text-strong)]">
              Allow students to edit response
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Editable before the form deadline passes.
            </p>
          </div>
          <input
            type="checkbox"
            checked={allowResponseEdit}
            onChange={(e) => setAllowResponseEdit(e.target.checked)}
            className="h-4 w-4 accent-[#1a73e8] cursor-pointer"
          />
        </label>
      </div>

      {/* Sections & Questions with Google Forms Right-Side Floating Toolbar */}
      <div className="space-y-4">
        {groupedSections.map((group, secIdx) => {
          const secField = group.section;
          const secLastIdx =
            group.items.length > 0
              ? group.items[group.items.length - 1].globalIdx
              : group.sectionIndex;

          return (
            <div
              key={secField?.id ?? `implicit_${secIdx}`}
              className="rounded-2xl border border-[#1a73e8]/30 bg-[var(--surface-raised)] overflow-hidden shadow-xs"
            >
              {/* Google Forms Section Top Accent Bar */}
              <div className="h-1.5 w-full bg-[#1a73e8]" />

              <div className="p-3.5 space-y-3">
                {/* Section Header */}
                {secField ? (
                  <div
                    onClick={() => setActiveId(secField.id)}
                    className={cn(
                      "rounded-xl border p-3 space-y-2 transition-colors",
                      activeId === secField.id
                        ? "border-[#1a73e8] bg-[#e8f0fe]/20"
                        : "border-[var(--line-soft)] bg-[var(--surface-inset)]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f0fe] px-2.5 py-0.5 text-[11px] font-bold text-[#1a73e8]">
                        Section {secIdx + 1} of {groupedSections.length}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          icon="plus"
                          onClick={(e) => {
                            e.stopPropagation();
                            addQuestionAfter(group.sectionIndex);
                          }}
                        >
                          Question
                        </Button>
                        {groupedSections.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeItem(group.sectionIndex);
                            }}
                            className="grid h-7 w-7 place-items-center rounded-full text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            title="Delete section"
                          >
                            <Icon name="trash" className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <Input
                      placeholder={`Section ${secIdx + 1} title`}
                      value={secField.label}
                      onChange={(e) =>
                        setFormFields((prev) =>
                          prev.map((f, i) =>
                            i === group.sectionIndex ? { ...f, label: e.target.value } : f
                          )
                        )
                      }
                    />
                    <Input
                      placeholder="Section description (optional)"
                      value={secField.description ?? ""}
                      onChange={(e) =>
                        setFormFields((prev) =>
                          prev.map((f, i) =>
                            i === group.sectionIndex ? { ...f, description: e.target.value } : f
                          )
                        )
                      }
                    />
                  </div>
                ) : null}

                {/* Questions Inside This Section */}
                {group.items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--line-default)] py-5 px-3 text-center">
                    <p className="text-[12px] text-[var(--text-muted)]">
                      No questions in this section yet.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      icon="plus"
                      className="mt-2"
                      onClick={() => addQuestionAfter(group.sectionIndex)}
                    >
                      Add Question to Section {secIdx + 1}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {group.items.map(({ field, globalIdx, qNum }) => {
                      const isActive = activeId === field.id;
                      const isChoice =
                        field.type === "POLL" ||
                        field.type === "SINGLE_CHOICE" ||
                        field.type === "MULTI_CHOICE";
                      const canBranch =
                        (field.type === "POLL" || field.type === "SINGLE_CHOICE") &&
                        sectionsMeta.length > 1;
                      const branchingEnabled = Boolean(
                        field.optionRoutes && Object.keys(field.optionRoutes).length > 0
                      );

                      return (
                        <div key={field.id} className="flex items-start gap-2">
                          {/* Question Card */}
                          <div
                            onClick={() => setActiveId(field.id)}
                            className={cn(
                              "flex-1 min-w-0 rounded-xl border bg-[var(--surface-inset)] p-3 space-y-2.5 transition-all",
                              isActive
                                ? "border-[#1a73e8] border-l-4 border-l-[#1a73e8] shadow-xs"
                                : "border-[var(--line-soft)]"
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                                Question {qNum}
                              </span>
                              <div className="flex items-center gap-3">
                                <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={field.required}
                                    onChange={(e) =>
                                      setFormFields((prev) =>
                                        prev.map((f, i) =>
                                          i === globalIdx ? { ...f, required: e.target.checked } : f
                                        )
                                      )
                                    }
                                    className="h-3.5 w-3.5 accent-[#1a73e8]"
                                  />
                                  Required
                                </label>
                                {canBranch && (
                                  <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#1a73e8] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={branchingEnabled}
                                      onChange={(e) => {
                                        setFormFields((prev) =>
                                          prev.map((f, i) => {
                                            if (i !== globalIdx) return f;
                                            if (!e.target.checked) {
                                              return { ...f, optionRoutes: undefined };
                                            }
                                            const routes: Record<string, string> = {};
                                            for (const o of f.options) routes[o] = "";
                                            return { ...f, optionRoutes: routes };
                                          })
                                        );
                                      }}
                                      className="h-3.5 w-3.5 accent-[#1a73e8]"
                                    />
                                    Go to section based on answer
                                  </label>
                                )}
                              </div>
                            </div>

                            <div className="grid gap-2 sm:grid-cols-12 sm:items-center">
                              <div className="sm:col-span-7">
                                <Input
                                  placeholder="Enter question..."
                                  value={field.label}
                                  onChange={(e) =>
                                    setFormFields((prev) =>
                                      prev.map((f, i) =>
                                        i === globalIdx ? { ...f, label: e.target.value } : f
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div className="sm:col-span-5">
                                <Select
                                  value={field.type}
                                  onChange={(e) =>
                                    setFormFields((prev) =>
                                      prev.map((f, i) =>
                                        i === globalIdx
                                          ? {
                                              ...f,
                                              type: e.target.value as AnnouncementFieldType,
                                              options:
                                                f.options.length >= 2
                                                  ? f.options
                                                  : ["Option 1", "Option 2"],
                                              optionRoutes: undefined,
                                            }
                                          : f
                                      )
                                    )
                                  }
                                >
                                  <option value="POLL">Poll (Single Choice)</option>
                                  <option value="SINGLE_CHOICE">Multiple Choice (Radio)</option>
                                  <option value="MULTI_CHOICE">Checkboxes (Multi)</option>
                                  <option value="TEXT">Short Answer</option>
                                  <option value="TEXTAREA">Paragraph</option>
                                  <option value="NUMBER">Number</option>
                                </Select>
                              </div>
                            </div>

                            {isChoice && (
                              <div className="space-y-1.5 pt-1">
                                {field.options.map((opt, optIdx) => (
                                  <div
                                    key={optIdx}
                                    className="flex flex-wrap items-center gap-2"
                                  >
                                    <span className="w-4 text-center text-[11px] font-semibold text-[var(--text-faint)] tabular-nums">
                                      {optIdx + 1}.
                                    </span>
                                    <div className="flex-1 min-w-[140px]">
                                      <Input
                                        placeholder={`Option ${optIdx + 1}`}
                                        value={opt}
                                        onChange={(e) => {
                                          const newOpt = e.target.value;
                                          setFormFields((prev) =>
                                            prev.map((f, i) => {
                                              if (i !== globalIdx) return f;
                                              const nextOpts = f.options.map((o, oi) =>
                                                oi === optIdx ? newOpt : o
                                              );
                                              let nextRoutes = f.optionRoutes;
                                              if (nextRoutes && opt in nextRoutes) {
                                                const target = nextRoutes[opt];
                                                nextRoutes = { ...nextRoutes };
                                                delete nextRoutes[opt];
                                                nextRoutes[newOpt] = target;
                                              }
                                              return {
                                                ...f,
                                                options: nextOpts,
                                                optionRoutes: nextRoutes,
                                              };
                                            })
                                          );
                                        }}
                                      />
                                    </div>

                                    {canBranch && branchingEnabled && (
                                      <div className="w-48 shrink-0">
                                        <Select
                                          aria-label={`Route for ${opt}`}
                                          value={field.optionRoutes?.[opt] ?? ""}
                                          onChange={(e) =>
                                            setFormFields((prev) =>
                                              prev.map((f, i) =>
                                                i === globalIdx
                                                  ? {
                                                      ...f,
                                                      optionRoutes: {
                                                        ...(f.optionRoutes ?? {}),
                                                        [opt]: e.target.value,
                                                      },
                                                    }
                                                  : f
                                              )
                                            )
                                          }
                                        >
                                          <option value="">Continue to next section</option>
                                          {sectionsMeta.map((s, sIdx) => (
                                            <option key={s.id} value={s.id}>
                                              Go to Section {sIdx + 1} ({s.title})
                                            </option>
                                          ))}
                                          <option value={FORM_SUBMIT_ROUTE}>Submit form</option>
                                        </Select>
                                      </div>
                                    )}

                                    {field.options.length > 2 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setFormFields((prev) =>
                                            prev.map((f, i) =>
                                              i === globalIdx
                                                ? {
                                                    ...f,
                                                    options: f.options.filter(
                                                      (_, oi) => oi !== optIdx
                                                    ),
                                                  }
                                                : f
                                            )
                                          )
                                        }
                                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-raised)] hover:text-rose-500 cursor-pointer"
                                      >
                                        <Icon name="close" className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ))}

                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormFields((prev) =>
                                      prev.map((f, i) => {
                                        if (i !== globalIdx) return f;
                                        const newLabel = `Option ${f.options.length + 1}`;
                                        return {
                                          ...f,
                                          options: [...f.options, newLabel],
                                          optionRoutes: f.optionRoutes
                                            ? { ...f.optionRoutes, [newLabel]: "" }
                                            : undefined,
                                        };
                                      })
                                    )
                                  }
                                  className="ml-6 text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                                >
                                  + Add option
                                </button>
                              </div>
                            )}

                            {/* Mobile Inline Quick Actions */}
                            <div className="flex sm:hidden flex-wrap items-center justify-end gap-1.5 border-t border-[var(--line-soft)] pt-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                icon="plus"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addQuestionAfter(globalIdx);
                                }}
                              >
                                Next Q
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                icon="layers"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addSectionAfter(globalIdx);
                                }}
                              >
                                Section
                              </Button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeItem(globalIdx);
                                }}
                                className="grid h-7 w-7 place-items-center rounded-full text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Icon name="trash" className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Google Forms Right-Side Floating Vertical Toolbar */}
                          <div className="hidden sm:flex flex-col items-center gap-1 rounded-xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-1 shadow-xs shrink-0">
                            <button
                              type="button"
                              onClick={() => addQuestionAfter(globalIdx)}
                              title="Add question below"
                              className="grid h-7 w-7 place-items-center rounded-lg text-[#1a73e8] hover:bg-[#e8f0fe] cursor-pointer"
                            >
                              <Icon name="plus" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => addSectionAfter(globalIdx)}
                              title="Add section below"
                              className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-inset)] cursor-pointer"
                            >
                              <Icon name="layers" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateItem(globalIdx)}
                              title="Duplicate question"
                              className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-inset)] cursor-pointer"
                            >
                              <Icon name="clipboard" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveItem(globalIdx, -1)}
                              title="Move up"
                              className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-inset)] cursor-pointer"
                            >
                              <Icon name="arrow-up-right" className="h-3.5 w-3.5 -rotate-45" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeItem(globalIdx)}
                              title="Delete question"
                              className="grid h-7 w-7 place-items-center rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Icon name="trash" className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Google Forms "After section X" Footer */}
                {secField && groupedSections.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-soft)] pt-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        After section {secIdx + 1}:
                      </span>
                      <Select
                        aria-label={`After section ${secIdx + 1}`}
                        value={secField.nextSectionId ?? ""}
                        onChange={(e) =>
                          setFormFields((prev) =>
                            prev.map((f, i) =>
                              i === group.sectionIndex
                                ? { ...f, nextSectionId: e.target.value || null }
                                : f
                            )
                          )
                        }
                      >
                        <option value="">Continue to next section</option>
                        {sectionsMeta.map((s, sIdx) => (
                          <option key={s.id} value={s.id}>
                            Go to Section {sIdx + 1} ({s.title})
                          </option>
                        ))}
                        <option value={FORM_SUBMIT_ROUTE}>Submit form</option>
                      </Select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        icon="plus"
                        onClick={() => addQuestionAfter(secLastIdx)}
                      >
                        Add Question
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        icon="layers"
                        onClick={() => addSectionAfter(secLastIdx)}
                      >
                        Add Section
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Quick Add Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          icon="plus"
          onClick={() => addQuestionAfter(formFields.length - 1)}
        >
          Add Question
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          icon="layers"
          onClick={() => addSectionAfter(formFields.length - 1)}
        >
          Add Section
        </Button>
      </div>
    </div>
  );
}
