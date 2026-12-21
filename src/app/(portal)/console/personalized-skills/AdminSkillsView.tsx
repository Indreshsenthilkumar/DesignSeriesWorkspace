"use client";

import { useCallback, useEffect, useState } from "react";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { formatDay } from "@/lib/dates";
import { SKILL_CATEGORIES, type SkillCategory, type StudentSkillProfile } from "@/lib/ps-skills";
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
  const [data, setData] = useState<DirectoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("ALL");
  const [year, setYear] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [page, setPage] = useState(1);
  const [selectedStudent, setSelectedStudent] = useState<AdminSkillRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);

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
  }, [query, department, year, status, category, page]);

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

      {/* Filters */}
      <Card className="p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search name or register no…"
            aria-label="Search students"
          />
          <Select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by department"
          >
            <option value="ALL">All Departments</option>
            {(data?.filters.departments ?? []).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
          <Select
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by year or batch"
          >
            <option value="ALL">All Years / Batches</option>
            {(data?.filters.years ?? []).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by assessment status"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING">Pending</option>
            <option value="NO_BOOKING">No Booking</option>
          </Select>
          <Select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by skill category"
          >
            <option value="ALL">All Skill Categories</option>
            {SKILL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </Select>
        </div>
      </Card>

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
        onClose={() => setSelectedStudent(null)}
        size="lg"
        title={selectedStudent ? `${selectedStudent.name} — Skill Profile` : "Skill Profile"}
        description={
          selectedStudent
            ? `${selectedStudent.rollNo} · ${selectedStudent.department || "—"} · ${selectedStudent.year || "—"}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setSelectedStudent(null)}>
            Close
          </Button>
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
                  {selectedStudent.profile.skills.map((skill) => (
                    <div
                      key={`${skill.category}-${skill.name}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-strong)]">{skill.name}</p>
                        <p className="text-[11.5px] text-[var(--text-faint)]">
                          {skill.category} · {formatDay(skill.latestDate, "medium")}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {skill.levels.length > 0 ? (
                          skill.levels.map((lvl) => (
                            <Badge key={lvl} tone="blue">
                              {lvl}
                            </Badge>
                          ))
                        ) : (
                          <Badge tone="slate">Completed</Badge>
                        )}
                      </div>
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
