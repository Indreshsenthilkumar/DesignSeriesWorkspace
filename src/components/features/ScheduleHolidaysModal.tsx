"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { formatDay, toDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

type StudentCandidate = {
  id: string;
  name: string;
  rollNo: string;
  year: string;
  domain: string;
};

export function ScheduleHolidaysModal({
  open,
  onClose,
  onSaved,
  existingHolidayDates,
  years,
  domains,
  students,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  existingHolidayDates: Set<string>;
  years: string[];
  domains: string[];
  students: StudentCandidate[];
}) {
  const today = toDayKey();
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("INSTITUTIONAL");
  const [description, setDescription] = useState("");
  const [scopeMode, setScopeMode] = useState<"ALL" | "SCOPED">("ALL");
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [selectedDomains, setSelectedDomains] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [studentQuery, setStudentQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const calendarMeta = useMemo(() => {
    const [yStr, mStr] = calMonth.split("-");
    const yearNum = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    const first = new Date(yearNum, monthIdx, 1);
    const offset = first.getDay();
    const daysInMonth = new Date(yearNum, monthIdx + 1, 0).getDate();
    const label = first.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        key: `${calMonth}-${String(d).padStart(2, "0")}`,
        day: d,
      });
    }
    return { label, cells };
  }, [calMonth]);

  const shiftMonth = (delta: number) => {
    const [yStr, mStr] = calMonth.split("-");
    const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
    setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const toggleDate = (key: string) => {
    setSelectedDates((prev) =>
      prev.includes(key) ? prev.filter((d) => d !== key) : [...prev, key].sort()
    );
  };

  const toggleArr = (setter: React.Dispatch<React.SetStateAction<string[]>>, val: string) => {
    setter((prev) => (prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]));
  };

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    const list = q
      ? students.filter((s) => `${s.name} ${s.rollNo} ${s.year} ${s.domain}`.toLowerCase().includes(q))
      : students;
    return list.slice(0, 40);
  }, [students, studentQuery]);

  const handleResetAndClose = () => {
    setSelectedDates([]);
    setTitle("");
    setDescription("");
    setScopeMode("ALL");
    setSelectedYears([]);
    setSelectedDomains([]);
    setSelectedUserIds([]);
    setStudentQuery("");
    setErrorMsg("");
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (selectedDates.length === 0) {
      setErrorMsg("Click at least one date on the calendar.");
      return;
    }
    if (title.trim().length < 2) {
      setErrorMsg("Enter a holiday title.");
      return;
    }
    if (
      scopeMode === "SCOPED" &&
      selectedYears.length === 0 &&
      selectedDomains.length === 0 &&
      selectedUserIds.length === 0
    ) {
      setErrorMsg("Pick at least one Year, Domain, or Specific Student (or switch to All Students).");
      return;
    }

    setSaving(true);
    try {
      const targetYears = scopeMode === "SCOPED" ? selectedYears : [];
      const targetDomains = scopeMode === "SCOPED" ? selectedDomains : [];
      const targetUserIds = scopeMode === "SCOPED" ? selectedUserIds : [];
      const targetType =
        scopeMode === "ALL"
          ? "ALL"
          : targetUserIds.length > 0 && targetYears.length === 0 && targetDomains.length === 0
          ? "USER"
          : targetYears.length > 0 && targetDomains.length === 0 && targetUserIds.length === 0
          ? "YEAR"
          : targetDomains.length > 0 && targetYears.length === 0 && targetUserIds.length === 0
          ? "DOMAIN"
          : "CUSTOM";

      const res = await fetch("/api/admin/rewards/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dates: selectedDates,
          title: title.trim(),
          category,
          description: description.trim(),
          targetType,
          targetYears,
          targetDomains,
          targetUserIds,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        setErrorMsg(json.error || "Could not schedule holiday.");
        return;
      }

      await onSaved();
      handleResetAndClose();
    } catch {
      setErrorMsg("Network error while scheduling holiday.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleResetAndClose}
      title="Schedule Holidays"
      description="Select the dates when no reward points should be deducted."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Google Calendar-style Multi-Date Selector Card */}
        <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5 sm:p-4">
          {/* Month Switcher Pill Bar */}
          <div className="flex items-center justify-between rounded-full border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-2 py-1.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="grid h-8 w-8 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              <Icon name="chevron-left" className="h-4 w-4" />
            </button>
            <span className="text-[14px] font-bold text-[var(--text-strong)]">
              {calendarMeta.label}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="grid h-8 w-8 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              <Icon name="chevron-right" className="h-4 w-4" />
            </button>
          </div>

          {/* S M T W T F S Grid */}
          <div className="mt-3 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((wd, idx) => (
              <div
                key={idx}
                className="py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]"
              >
                {wd}
              </div>
            ))}
            {calendarMeta.cells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-10" />;
              const isSelected = selectedDates.includes(cell.key);
              const isToday = cell.key === today;
              const hasExisting = existingHolidayDates.has(cell.key);
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => toggleDate(cell.key)}
                  className={cn(
                    "relative mx-auto flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-semibold transition-all cursor-pointer",
                    isSelected
                      ? "bg-[#1a73e8] text-white shadow-xs scale-105"
                      : isToday
                      ? "border border-[#1a73e8]/60 text-[#1a73e8] hover:bg-[#1a73e8]/10"
                      : "text-[var(--text-strong)] hover:bg-[var(--surface-inset)]"
                  )}
                >
                  {cell.day}
                  {hasExisting && !isSelected ? (
                    <span
                      aria-hidden
                      className="absolute bottom-1 h-1 w-1 rounded-full bg-amber-500"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Selected Dates Summary Pill */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3 py-2">
            <span className="text-[11.5px] font-bold text-[var(--text-muted)] mr-1">
              Selected Dates:
            </span>
            {selectedDates.length === 0 ? (
              <span className="text-[11.5px] text-[var(--text-faint)]">
                Tap dates above to exempt from reward deductions
              </span>
            ) : (
              selectedDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDate(d)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#1a73e8]/12 px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1a73e8] hover:bg-[#1a73e8]/20 cursor-pointer"
                >
                  {formatDay(d, "short")}
                  <Icon name="close" className="h-3 w-3" />
                </button>
              ))
            )}
          </div>
        </div>

        {/* Holiday Metadata */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Holiday Name / Reason" htmlFor="cal-hol-title" required>
            <Input
              id="cal-hol-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Pongal Break, Hackathon Exempt, Dept Event"
              required
            />
          </Field>

          <Field label="Category" htmlFor="cal-hol-cat">
            <Select
              id="cal-hol-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="INSTITUTIONAL">Institutional Holiday</option>
              <option value="GOVERNMENT">Government / National Holiday</option>
              <option value="FESTIVAL">Festival / Cultural Event</option>
              <option value="SEMESTER_BREAK">Semester / Exam Break</option>
              <option value="DOMAIN_EXEMPT">Cohort / Special Exemption</option>
            </Select>
          </Field>
        </div>

        <Field label="Notes (Optional)" htmlFor="cal-hol-desc">
          <Input
            id="cal-hol-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional notes shown on the exemption calendar..."
          />
        </Field>

        {/* Scope Selector: All Students vs Specific User / Year / Domain */}
        <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12.5px] font-bold text-[var(--text-strong)]">
                Who gets this holiday exemption?
              </p>
              <p className="text-[11px] text-[var(--text-faint)]">
                Exempt all students or target specific Year(s), Domain(s), or individual users.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-0.5">
              <button
                type="button"
                onClick={() => setScopeMode("ALL")}
                className={cn(
                  "h-7 rounded-[8px] px-3 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  scopeMode === "ALL"
                    ? "bg-[#1a73e8] text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                All Students
              </button>
              <button
                type="button"
                onClick={() => setScopeMode("SCOPED")}
                className={cn(
                  "h-7 rounded-[8px] px-3 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  scopeMode === "SCOPED"
                    ? "bg-[#1a73e8] text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                Year / Domain / User
              </button>
            </div>
          </div>

          {scopeMode === "SCOPED" ? (
            <div className="space-y-3 pt-1">
              {/* Years */}
              {years.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    By Year / Batch
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {years.map((yr) => {
                      const active = selectedYears.includes(yr);
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => toggleArr(setSelectedYears, yr)}
                          className={cn(
                            "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                            active
                              ? "border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8]"
                              : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                          )}
                        >
                          {yr}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Domains */}
              {domains.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    By Domain
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {domains.map((dom) => {
                      const active = selectedDomains.includes(dom);
                      return (
                        <button
                          key={dom}
                          type="button"
                          onClick={() => toggleArr(setSelectedDomains, dom)}
                          className={cn(
                            "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                            active
                              ? "border-amber-500 bg-amber-500/12 text-amber-700 dark:text-amber-300"
                              : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                          )}
                        >
                          {dom}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Specific Users */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    By Specific Student(s)
                  </p>
                  {selectedUserIds.length > 0 ? (
                    <Badge tone="blue">{selectedUserIds.length} selected</Badge>
                  ) : null}
                </div>
                <Input
                  placeholder="Search student by name or roll number..."
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                />
                <div className="mt-2 max-h-36 overflow-y-auto rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {filteredStudents.map((s) => {
                    const checked = selectedUserIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleArr(setSelectedUserIds, s.id)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors cursor-pointer",
                          checked
                            ? "bg-[#1a73e8]/12 text-[var(--text-strong)] font-semibold"
                            : "hover:bg-[var(--surface-inset)] text-[var(--text-muted)]"
                        )}
                      >
                        <span className="truncate">
                          {s.name} <span className="text-[10.5px] opacity-75">({s.rollNo})</span>
                        </span>
                        {checked ? <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-[#1a73e8]" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {errorMsg ? (
          <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-[12px] font-semibold text-rose-600 dark:text-rose-400">
            {errorMsg}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
          <span className="text-[11.5px] text-[var(--text-faint)]">
            {selectedDates.length} date{selectedDates.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={handleResetAndClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Schedule Holiday{selectedDates.length > 1 ? "s" : ""}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
