"use client";

import { useCallback, useEffect, useState } from "react";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { GmailSectionSearch, type SectionFilter } from "@/components/ui/GmailSectionSearch";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDay } from "@/lib/dates";
import { resolveSkillCategory, SKILL_CATEGORIES, type SkillCategory, type StudentSkillProfile } from "@/lib/ps-skills";
import { PS_COURSES, PS_LEVEL_GROUPS } from "@/lib/ps-slot";
import { PSkillImportModal } from "./PSkillImportModal";

type AdminSkillRow = {
  id: string;
  name: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  profile: StudentSkillProfile;
};

type DirectoryResponse = {
  overview: {
    totalStudents: number;
    completedStudents: number;
    pendingStudents: number;
    noBookingStudents: number;
    totalRecordedSkills: number;
    categoryDistribution: Record<SkillCategory, number>;
  };
  filters: {
    departments: string[];
    years: string[];
    availableSkills?: Array<{ name: string; category: SkillCategory }>;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  rows: AdminSkillRow[];
};

export function AdminSkillsView() {
  const toast = useToast();
  const [data, setData] = useState<DirectoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("ALL");
  const [year, setYear] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [minSkills, setMinSkills] = useState("ALL");
  const [sortBy, setSortBy] = useState("name_asc");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [skillLevel, setSkillLevel] = useState("ALL");
  const [skillMatch, setSkillMatch] = useState("ALL");
  const [skillPickerSearch, setSkillPickerSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedStudent, setSelectedStudent] = useState<AdminSkillRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [skillBusy, setSkillBusy] = useState(false);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillCategory, setNewSkillCategory] = useState<SkillCategory>("Software Skills");
  const [newSkillLevels, setNewSkillLevels] = useState("");
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState<SkillCategory>("Software Skills");
  const [editLevels, setEditLevels] = useState("");
  const [confirmDeleteProfile, setConfirmDeleteProfile] = useState(false);

  const refreshSelectedStudent = useCallback(async (studentId: string) => {
    try {
      const res = await fetch(`/api/console/ps-skills?studentId=${encodeURIComponent(studentId)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.ok && json.data?.student && json.data?.profile) {
        setSelectedStudent({
          ...json.data.student,
          profile: json.data.profile,
        });
      }
    } catch {
      /* ignore transient error */
    }
  }, []);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        q: query.trim(),
        department,
        year,
        status,
        category,
        minSkills: minSkills === "ALL" ? "0" : minSkills,
        skills: selectedSkills.join("||"),
        skillLevel,
        skillMatch,
        sort: sortBy,
        page: String(page),
        pageSize: "20",
      });
      const res = await fetch(`/api/console/ps-skills?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!json.ok) {
        setError(json.error || "Could not load student skills directory.");
        return;
      }
      setData(json.data as DirectoryResponse);
    } catch {
      setError("Network error while loading student skills.");
    } finally {
      setLoading(false);
    }
  }, [query, department, year, status, category, minSkills, selectedSkills, skillLevel, skillMatch, sortBy, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDirectory();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadDirectory]);

  const overview = data?.overview;

  return (
    <div className="space-y-4">
      {/* Action Bar: Import Excel */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] text-[var(--text-muted)]">
          View P-Skill profiles from completed Personalized Skill slots or imported Excel workbooks.
        </p>
        <Button size="sm" variant="primary" icon="upload" onClick={() => setImportOpen(true)}>
          Import Excel
        </Button>
      </div>

      {/* Admin Overview Stats */}
      <StatGrid>
        <StatTile
          label="Total Students"
          value={overview?.totalStudents ?? "—"}
          icon="users"
          tone="slate"
        />
        <StatTile
          label="Completed Assessments"
          value={overview?.completedStudents ?? "—"}
          icon="check-circle"
          tone="green"
        />
        <StatTile
          label="Pending Assessments"
          value={overview?.pendingStudents ?? "—"}
          icon="clock"
          tone="amber"
          caption={overview ? `${overview.noBookingStudents} no booking` : undefined}
        />
        <StatTile
          label="Total Recorded Skills"
          value={overview?.totalRecordedSkills ?? "—"}
          icon="award"
          tone="blue"
        />
      </StatGrid>

      {/* Category-wise Distribution */}
      {overview ? (
        <Card className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-[13.5px] font-semibold text-[var(--text-strong)]">
              Category-wise Skill Distribution
            </h3>
            <span className="text-[12px] text-[var(--text-faint)]">
              Across all active students
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {SKILL_CATEGORIES.map((cat) => (
              <div
                key={cat}
                className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px]"
                style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
              >
                <span className="text-[var(--text-muted)]">{cat}</span>
                <span className="font-semibold text-[var(--text-strong)] tabular-nums">
                  {overview.categoryDistribution[cat] ?? 0}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Advanced Gmail-Style Search & Filters */}
      <GmailSectionSearch
        searchQuery={query}
        onSearchChange={(q) => {
          setQuery(q);
          setPage(1);
        }}
        placeholder="Search name, register no, or skill…"
        totalResults={data?.pagination.total}
        onRefresh={() => void loadDirectory()}
        refreshing={loading}
        hasActiveFilters={
          Boolean(query.trim()) ||
          department !== "ALL" ||
          year !== "ALL" ||
          status !== "ALL" ||
          category !== "ALL" ||
          minSkills !== "ALL" ||
          selectedSkills.length > 0 ||
          skillLevel !== "ALL" ||
          skillMatch !== "ALL" ||
          sortBy !== "name_asc"
        }
        onClearAll={() => {
          setQuery("");
          setDepartment("ALL");
          setYear("ALL");
          setStatus("ALL");
          setCategory("ALL");
          setMinSkills("ALL");
          setSelectedSkills([]);
          setSkillLevel("ALL");
          setSkillMatch("ALL");
          setSkillPickerSearch("");
          setSortBy("name_asc");
          setPage(1);
        }}
        filters={[
          {
            id: "department",
            label: "Department",
            icon: "users",
            value: department,
            onChange: (val) => {
              setDepartment(val);
              setPage(1);
            },
            options: [
              { label: "All Departments", value: "ALL" },
              ...(data?.filters.departments ?? []).map((d) => ({ label: d, value: d })),
            ],
          },
          {
            id: "year",
            label: "Year / Batch",
            icon: "calendar",
            value: year,
            onChange: (val) => {
              setYear(val);
              setPage(1);
            },
            options: [
              { label: "All Years / Batches", value: "ALL" },
              ...(data?.filters.years ?? []).map((y) => ({ label: y, value: y })),
            ],
          },
          {
            id: "status",
            label: "Status",
            icon: "check-circle",
            value: status,
            onChange: (val) => {
              setStatus(val);
              setPage(1);
            },
            options: [
              { label: "All Statuses", value: "ALL" },
              { label: "Completed", value: "COMPLETED" },
              { label: "Pending", value: "PENDING" },
              { label: "No Booking", value: "NO_BOOKING" },
            ],
          },
          {
            id: "category",
            label: "Skill Category",
            icon: "layers",
            value: category,
            onChange: (val) => {
              setCategory(val);
              setPage(1);
            },
            options: [
              { label: "All Skill Categories", value: "ALL" },
              ...SKILL_CATEGORIES.map((cat) => ({ label: cat, value: cat })),
            ],
          },
          {
            id: "minSkills",
            label: "Skill Count",
            icon: "award",
            value: minSkills,
            onChange: (val) => {
              setMinSkills(val);
              setPage(1);
            },
            options: [
              { label: "Any Skill Count", value: "ALL" },
              { label: "1+ Skills", value: "1" },
              { label: "5+ Skills", value: "5" },
              { label: "10+ Skills", value: "10" },
              { label: "20+ Skills", value: "20" },
            ],
          },
          {
            id: "sort",
            label: "Sort",
            icon: "filter",
            value: sortBy,
            onChange: (val) => {
              setSortBy(val);
              setPage(1);
            },
            options: [
              { label: "Name (A–Z)", value: "name_asc" },
              { label: "Most Skills", value: "skills_desc" },
              { label: "Least Skills", value: "skills_asc" },
              { label: "Recently Updated", value: "updated_desc" },
            ],
          },
        ] satisfies SectionFilter[]}
        footer={
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[12px] font-semibold text-[var(--text-muted)]">
                Skill Comparison:
              </span>
              <input
                type="text"
                placeholder="Search skill to add…"
                value={skillPickerSearch}
                onChange={(e) => setSkillPickerSearch(e.target.value)}
                className="w-[180px] rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] py-1.5 px-3 text-[12.5px] text-[var(--text-strong)] placeholder-[var(--text-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface-raised)] focus:outline-none"
              />
              <select
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (val && !selectedSkills.includes(val)) {
                    setSelectedSkills((prev) => [...prev, val]);
                    setPage(1);
                  }
                }}
                className="rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] py-1.5 px-3 text-[12.5px] font-medium text-[var(--text-default)] focus:border-[var(--accent)] focus:outline-none cursor-pointer max-w-[220px]"
              >
                <option value="">
                  + Add Skill ({category === "ALL" ? "All Categories" : category})
                </option>
                {(data?.filters.availableSkills ?? [])
                  .filter((sk) => {
                    if (category !== "ALL" && sk.category !== category) return false;
                    if (
                      skillPickerSearch.trim() &&
                      !sk.name.toLowerCase().includes(skillPickerSearch.trim().toLowerCase())
                    ) {
                      return false;
                    }
                    return !selectedSkills.includes(sk.name);
                  })
                  .map((sk) => (
                    <option key={`${sk.category}-${sk.name}`} value={sk.name}>
                      {sk.name} ({sk.category})
                    </option>
                  ))}
              </select>

              <select
                value={skillLevel}
                onChange={(e) => {
                  setSkillLevel(e.target.value);
                  setPage(1);
                }}
                className="rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] py-1.5 px-3 text-[12.5px] font-medium text-[var(--text-default)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
              >
                <option value="ALL">Any Level</option>
                <option value="Level 1">Level 1</option>
                <option value="Level 2">Level 2</option>
                <option value="Level 3">Level 3</option>
                <option value="Level 4">Level 4</option>
                <option value="Level 5">Level 5</option>
                <option value="Level 6">Level 6</option>
              </select>

              <select
                value={skillMatch}
                onChange={(e) => {
                  setSkillMatch(e.target.value);
                  setPage(1);
                }}
                className="rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] py-1.5 px-3 text-[12.5px] font-medium text-[var(--text-default)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
              >
                <option value="ALL">Compare All Students</option>
                <option value="COMPLETED">Completed Selected Skills</option>
                <option value="NOT_COMPLETED">Not Completed Selected Skills</option>
              </select>

              {selectedSkills.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSkills([]);
                    setSkillLevel("ALL");
                    setSkillMatch("ALL");
                    setPage(1);
                  }}
                  className="text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                >
                  Clear Skills
                </button>
              )}
            </div>

            {selectedSkills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedSkills.map((sk) => (
                  <span
                    key={sk}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#1a73e8]/30 bg-[#e8f0fe] px-2.5 py-0.5 text-[11.5px] font-medium text-[#1a73e8]"
                  >
                    {sk}
                    {skillLevel !== "ALL" ? ` · ${skillLevel}` : ""}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSkills((prev) => prev.filter((x) => x !== sk));
                        setPage(1);
                      }}
                      className="ml-0.5 text-[#1a73e8] hover:text-[#174ea6] cursor-pointer"
                      aria-label={`Remove ${sk}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        }
      />

      {/* Directory Table */}
      {error ? (
        <EmptyState title="Unable to load skills" description={error} />
      ) : loading && !data ? (
        <Card className="p-8 text-center text-[13px] text-[var(--text-faint)]">
          Loading student skills directory…
        </Card>
      ) : !data || data.rows.length === 0 ? (
        <EmptyState
          title="No matching students"
          description="Adjust your search or filters to view student P-Skill records."
        />
      ) : (
        <div className="space-y-3">
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>Student Name</TH>
                  <TH>Register Number</TH>
                  <TH>Department</TH>
                  <TH>Year / Batch</TH>
                  <TH>Assessment Status</TH>
                  {selectedSkills.length > 0 && <TH>Skill Comparison</TH>}
                  <TH className="text-right">Total Skills</TH>
                  <TH>Last Updated</TH>
                  <TH className="text-right">Details</TH>
                </TR>
              </THead>
              <TBody>
                {data.rows.map((row) => (
                  <TR
                    key={row.id}
                    interactive
                  >
                    <TD>
                      <PersonCell name={row.name} meta={row.domain || undefined} />
                    </TD>
                    <TD className="font-mono text-[12.5px]">{row.rollNo || "—"}</TD>
                    <TD>{row.department || "—"}</TD>
                    <TD>{row.year || "—"}</TD>
                    <TD>
                      {row.profile.assessmentStatus === "COMPLETED" ? (
                        <Badge tone="green">Completed</Badge>
                      ) : row.profile.assessmentStatus === "PENDING" ? (
                        <Badge tone="amber">Pending</Badge>
                      ) : (
                        <Badge tone="slate">No Booking</Badge>
                      )}
                    </TD>
                    {selectedSkills.length > 0 && (
                      <TD>
                        {(() => {
                          const lvlNum = skillLevel.match(/\d+/)?.[0] ?? null;
                          const matched: string[] = [];
                          const missing: string[] = [];
                          for (const targetName of selectedSkills) {
                            const found = row.profile.skills.find((sk) => {
                              if (sk.name.toLowerCase() !== targetName.toLowerCase()) return false;
                              if (!lvlNum) return true;
                              return new RegExp(`(^|[^0-9])${lvlNum}([^0-9]|$)`).test(
                                (sk.levels ?? []).join(" ").toUpperCase()
                              );
                            });
                            if (found) matched.push(found.levels?.length ? `${targetName} (${found.levels.join(", ")})` : targetName);
                            else missing.push(targetName);
                          }
                          return (
                            <div className="space-y-1 text-[11.5px]">
                              {missing.length === 0 ? (
                                <Badge tone="green">
                                  Completed ({matched.length}/{selectedSkills.length})
                                </Badge>
                              ) : (
                                <Badge tone="amber">
                                  {matched.length}/{selectedSkills.length} · Missing: {missing.join(", ")}
                                </Badge>
                              )}
                            </div>
                          );
                        })()}
                      </TD>
                    )}
                    <TD className="text-right font-semibold tabular-nums">
                      {row.profile.totalSkills}
                    </TD>
                    <TD className="text-[12.5px] text-[var(--text-muted)]">
                      {row.profile.lastAssessmentDate
                        ? formatDay(row.profile.lastAssessmentDate, "medium")
                        : "—"}
                    </TD>
                    <TD className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedStudent(row)}
                      >
                        View
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableWrap>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--text-muted)]">
            <span>
              Showing {data.rows.length} of {data.pagination.total} students (Page{" "}
              {data.pagination.page} of {data.pagination.totalPages})
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={data.pagination.page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={data.pagination.page >= data.pagination.totalPages || loading}
                onClick={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Student Details Modal */}
      <Modal
        open={Boolean(selectedStudent)}
        onClose={() => {
          setSelectedStudent(null);
          setEditingIdx(null);
          setConfirmDeleteProfile(false);
        }}
        size="lg"
        title={selectedStudent ? `${selectedStudent.name} — Skill Profile` : "Skill Profile"}
        description={
          selectedStudent
            ? `${selectedStudent.rollNo} · ${selectedStudent.department || "—"} · ${selectedStudent.year || "—"}`
            : undefined
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {selectedStudent && selectedStudent.profile.source === "EXCEL_IMPORT" ? (
              confirmDeleteProfile ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="danger"
                    loading={skillBusy}
                    onClick={async () => {
                      if (!selectedStudent) return;
                      setSkillBusy(true);
                      try {
                        const res = await fetch("/api/console/ps-skills", {
                          method: "DELETE",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ studentId: selectedStudent.id, deleteProfile: true }),
                        });
                        const json = await res.json();
                        if (!json.ok) {
                          toast.error("Delete failed", json.error);
                          return;
                        }
                        toast.success("Skill profile deleted");
                        setConfirmDeleteProfile(false);
                        setSelectedStudent(null);
                        void loadDirectory();
                      } finally {
                        setSkillBusy(false);
                      }
                    }}
                  >
                    Confirm Delete Profile
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={skillBusy}
                    onClick={() => setConfirmDeleteProfile(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  icon="trash"
                  onClick={() => setConfirmDeleteProfile(true)}
                >
                  Delete Profile
                </Button>
              )
            ) : (
              <span />
            )}
            <Button
              variant="secondary"
              onClick={() => {
                setSelectedStudent(null);
                setEditingIdx(null);
                setConfirmDeleteProfile(false);
              }}
            >
              Close
            </Button>
          </div>
        }
      >
        {selectedStudent ? (
          <div className="space-y-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border p-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}>
              <div className="flex flex-wrap items-center gap-2">
                {selectedStudent.profile.assessmentStatus === "COMPLETED" ? (
                  <Badge tone="green">Completed</Badge>
                ) : selectedStudent.profile.assessmentStatus === "PENDING" ? (
                  <Badge tone="amber">Pending</Badge>
                ) : (
                  <Badge tone="slate">No Booking</Badge>
                )}
                <span className="font-medium text-[var(--text-strong)]">
                  {selectedStudent.profile.totalSkills} Total Skills
                </span>
                <span className="text-[var(--text-faint)]">·</span>
                <span className="text-[var(--text-muted)]">
                  {selectedStudent.profile.completedAssessments} completed /{" "}
                  {selectedStudent.profile.pendingAssessments} pending slots
                </span>
              </div>
              {selectedStudent.profile.lastAssessmentDate ? (
                <span className="text-[12px] text-[var(--text-faint)]">
                  Last completed: {formatDay(selectedStudent.profile.lastAssessmentDate, "medium")}
                </span>
              ) : null}
            </div>

            {/* 6 Category Breakdown */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {SKILL_CATEGORIES.map((cat) => (
                <div
                  key={cat}
                  className="rounded-[10px] border px-3 py-2"
                  style={{ borderColor: "var(--line-soft)" }}
                >
                  <p className="text-[11.5px] text-[var(--text-muted)]">{cat}</p>
                  <p className="text-[18px] font-semibold text-[var(--text-strong)] tabular-nums">
                    {selectedStudent.profile.countsByCategory[cat]}
                  </p>
                </div>
              ))}
            </div>

            {/* Add Skill Form (Connected to Uploaded Skills & Categories) */}
            <div
              className="rounded-[12px] border p-4 space-y-3"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12.5px] font-semibold text-[var(--text-strong)]">
                  Add Skill
                </p>
                <span className="text-[11px] text-[var(--text-faint)]">
                  Auto-links category &amp; updates skill count
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Skill">
                  <Select
                    value={
                      newSkillName === "__CUSTOM__"
                        ? "__CUSTOM__"
                        : (data?.filters.availableSkills ?? []).some((s) => s.name === newSkillName) ||
                          PS_COURSES.some((c) => c.name === newSkillName)
                        ? newSkillName
                        : newSkillName
                        ? "__CUSTOM__"
                        : ""
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__CUSTOM__") {
                        setNewSkillName("__CUSTOM__");
                        return;
                      }
                      setNewSkillName(val);
                      const fromCatalog = (data?.filters.availableSkills ?? []).find((s) => s.name === val);
                      if (fromCatalog) {
                        setNewSkillCategory(fromCatalog.category);
                      } else if (val) {
                        setNewSkillCategory(resolveSkillCategory(val));
                      }
                    }}
                  >
                    <option value="">Select skill from uploaded catalog…</option>
                    {SKILL_CATEGORIES.map((cat) => {
                      const merged = new Map<string, string>();
                      for (const item of data?.filters.availableSkills ?? []) {
                        if (item.category === cat) merged.set(item.name.toLowerCase(), item.name);
                      }
                      for (const c of PS_COURSES) {
                        if (resolveSkillCategory(c.name) === cat && !merged.has(c.name.toLowerCase())) {
                          merged.set(c.name.toLowerCase(), c.name);
                        }
                      }
                      const items = Array.from(merged.values()).sort((a, b) => a.localeCompare(b));
                      if (items.length === 0) return null;
                      return (
                        <optgroup key={cat} label={cat}>
                          {items.map((name) => (
                            <option key={`${cat}-${name}`} value={name}>
                              {name}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                    <option value="__CUSTOM__">+ Custom Skill Name…</option>
                  </Select>
                </Field>

                <Field label="Category">
                  <Select
                    value={newSkillCategory}
                    onChange={(e) => setNewSkillCategory(e.target.value as SkillCategory)}
                  >
                    {SKILL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              {newSkillName === "__CUSTOM__" ? (
                <Field label="Custom Skill Name">
                  <Input
                    value=""
                    onChange={(e) => setNewSkillName(e.target.value)}
                    placeholder="Enter custom skill name…"
                  />
                </Field>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
                <Field label="Level" className="sm:col-span-2">
                  <Select
                    value={newSkillLevels}
                    onChange={(e) => setNewSkillLevels(e.target.value)}
                  >
                    <option value="">Select Level (optional)…</option>
                    {PS_LEVEL_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.levels.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </Field>

                <Button
                  size="md"
                  variant="primary"
                  icon="plus"
                  loading={skillBusy}
                  disabled={!newSkillName.trim() || newSkillName === "__CUSTOM__"}
                  className="w-full h-10 whitespace-nowrap"
                  onClick={async () => {
                    if (!selectedStudent || !newSkillName.trim() || newSkillName === "__CUSTOM__") return;
                    setSkillBusy(true);
                    try {
                      const levels = newSkillLevels.trim() ? [newSkillLevels.trim()] : [];
                      const res = await fetch("/api/console/ps-skills", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          studentId: selectedStudent.id,
                          name: newSkillName.trim(),
                          category: newSkillCategory,
                          levels,
                        }),
                      });
                      const json = await res.json();
                      if (!json.ok) {
                        toast.error("Could not add skill", json.error);
                        return;
                      }
                      toast.success("Skill added & skill count updated");
                      setNewSkillName("");
                      setNewSkillLevels("");
                      await refreshSelectedStudent(selectedStudent.id);
                      void loadDirectory();
                    } finally {
                      setSkillBusy(false);
                    }
                  }}
                >
                  Add Skill
                </Button>
              </div>
            </div>

            {/* Recorded Skills List */}
            <div className="space-y-2">
              <h4 className="text-[13px] font-semibold text-[var(--text-strong)]">
                Recorded Skills
              </h4>
              {selectedStudent.profile.skills.length === 0 ? (
                <p className="rounded-[10px] border p-4 text-center text-[12.5px] text-[var(--text-faint)]" style={{ borderColor: "var(--line-soft)" }}>
                  No completed P-Skill assessments recorded yet.
                </p>
              ) : (
                <div className="max-h-60 divide-y overflow-y-auto rounded-[10px] border" style={{ borderColor: "var(--line-soft)" }}>
                  {selectedStudent.profile.skills.map((skill, idx) => (
                    <div
                      key={`${skill.category}-${skill.name}-${idx}`}
                      className="px-3 py-2 space-y-2"
                    >
                      {editingIdx === idx ? (
                        <div className="space-y-2">
                          <div className="grid gap-2 sm:grid-cols-3">
                            <Input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="Skill name"
                            />
                            <Select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value as SkillCategory)}
                            >
                              {SKILL_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </Select>
                            <Input
                              value={editLevels}
                              onChange={(e) => setEditLevels(e.target.value)}
                              placeholder="Levels (e.g. LEVEL 1,2)"
                            />
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={skillBusy}
                              onClick={() => setEditingIdx(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              loading={skillBusy}
                              disabled={!editName.trim()}
                              onClick={async () => {
                                if (!selectedStudent || !editName.trim()) return;
                                setSkillBusy(true);
                                try {
                                  const nextSkills = selectedStudent.profile.skills.map((s, i) =>
                                    i === idx
                                      ? {
                                          name: editName.trim(),
                                          category: editCategory,
                                          levels: editLevels.trim() ? [editLevels.trim()] : [],
                                        }
                                      : { name: s.name, category: s.category, levels: s.levels }
                                  );
                                  const res = await fetch("/api/console/ps-skills", {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      studentId: selectedStudent.id,
                                      skills: nextSkills,
                                    }),
                                  });
                                  const json = await res.json();
                                  if (!json.ok) {
                                    toast.error("Update failed", json.error);
                                    return;
                                  }
                                  toast.success("Skill updated");
                                  setEditingIdx(null);
                                  await refreshSelectedStudent(selectedStudent.id);
                                  void loadDirectory();
                                } finally {
                                  setSkillBusy(false);
                                }
                              }}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-medium text-[var(--text-strong)]">{skill.name}</p>
                            <p className="text-[11.5px] text-[var(--text-faint)]">
                              {skill.category} · {formatDay(skill.latestDate, "medium")}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {skill.levels.length > 0 ? (
                              skill.levels.map((lvl) => (
                                <Badge key={lvl} tone="blue">
                                  {lvl}
                                </Badge>
                              ))
                            ) : (
                              <Badge tone="slate">Completed</Badge>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingIdx(idx);
                                setEditName(skill.name);
                                setEditCategory(skill.category);
                                setEditLevels(skill.levels.join(", "));
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={skillBusy}
                              onClick={async () => {
                                if (!selectedStudent) return;
                                setSkillBusy(true);
                                try {
                                  const res = await fetch("/api/console/ps-skills", {
                                    method: "DELETE",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      studentId: selectedStudent.id,
                                      skillIndex: idx,
                                    }),
                                  });
                                  const json = await res.json();
                                  if (!json.ok) {
                                    toast.error("Delete failed", json.error);
                                    return;
                                  }
                                  toast.success("Skill removed");
                                  await refreshSelectedStudent(selectedStudent.id);
                                  void loadDirectory();
                                } finally {
                                  setSkillBusy(false);
                                }
                              }}
                            >
                              Delete
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Assessment History */}
            {selectedStudent.profile.assessments.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-[13px] font-semibold text-[var(--text-strong)]">
                  Assessment History ({selectedStudent.profile.assessments.length})
                </h4>
                <div className="max-h-48 divide-y overflow-y-auto rounded-[10px] border" style={{ borderColor: "var(--line-soft)" }}>
                  {selectedStudent.profile.assessments.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-strong)]">
                          {a.courseName} {a.level ? `(${a.level})` : ""}
                        </p>
                        <p className="text-[11.5px] text-[var(--text-faint)]">
                          {formatDay(a.date, "medium")} · {a.fromTime} – {a.toTime}
                        </p>
                      </div>
                      <Badge
                        tone={
                          a.displayState === "COMPLETED"
                            ? "green"
                            : a.displayState === "NOT_COMPLETED"
                            ? "red"
                            : "amber"
                        }
                      >
                        {a.displayState === "COMPLETED"
                          ? "Completed"
                          : a.displayState === "NOT_COMPLETED"
                          ? "Not Completed"
                          : a.displayState === "AWAITING_STATUS"
                          ? "Awaiting Status"
                          : "Scheduled"}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
      <PSkillImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void loadDirectory();
        }}
      />
    </div>
  );
}
