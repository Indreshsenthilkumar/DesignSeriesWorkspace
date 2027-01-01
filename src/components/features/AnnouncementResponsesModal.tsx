"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import {
  formatAnswerForExport,
  type AnnouncementFormField,
  type PollFieldTally,
} from "@/lib/announcement-form";
import { formatIstDateLabel, formatIstTimeLabel } from "@/lib/dates";
import { cn, shortYear } from "@/lib/utils";

type ResponsePayload = {
  notificationId: string;
  title: string;
  fields: AnnouncementFormField[];
  totalResponses: number;
  targetedCount: number;
  pollTallies: Record<string, PollFieldTally>;
  nonResponders?: Array<{
    id: string;
    name: string;
    rollNo: string;
    year: string;
    department: string;
    domain: string;
    email: string;
    role: string;
  }>;
  responses: Array<{
    id: string;
    submittedAt: string;
    updatedAt: string;
    user: {
      id: string;
      name: string;
      rollNo: string;
      year: string;
      department: string;
      domain: string;
      email: string;
      role: string;
    };
    answers: Record<string, unknown>;
  }>;
};

const USER_EXPORT_COLS = [
  { key: "name", label: "Name" },
  { key: "rollNo", label: "Roll Number" },
  { key: "year", label: "Year" },
  { key: "department", label: "Department" },
  { key: "domain", label: "Domain" },
  { key: "email", label: "Email" },
  { key: "submittedAt", label: "Submitted At" },
] as const;

export function AnnouncementResponsesModal({
  notificationId,
  title,
  onClose,
}: {
  notificationId: string | null;
  title?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<ResponsePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"RESPONDED" | "NOT_RESPONDED">("RESPONDED");
  const [search, setSearch] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [selectedUserCols, setSelectedUserCols] = useState<string[]>([
    "name",
    "rollNo",
    "year",
    "department",
    "submittedAt",
  ]);
  const [selectedFieldIds, setSelectedFieldIds] = useState<string[]>([]);
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv">("xlsx");

  useEffect(() => {
    if (!notificationId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/notifications/responses?notificationId=${encodeURIComponent(notificationId)}&scope=all`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.ok && json.data) {
          setData(json.data);
          setSelectedFieldIds(
            (json.data.fields as AnnouncementFormField[])
              .filter((f) => f.type !== "SECTION")
              .map((f) => f.id)
          );
        } else {
          toast.error("Failed to load responses", json.error || "Please try again.");
        }
      })
      .catch(() => {
        if (!cancelled) toast.error("Network error", "Could not load responses.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [notificationId, toast]);

  const filteredResponses = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.responses;
    return data.responses.filter(
      (r) =>
        r.user.name.toLowerCase().includes(q) ||
        r.user.rollNo.toLowerCase().includes(q) ||
        r.user.department.toLowerCase().includes(q) ||
        r.user.year.toLowerCase().includes(q)
    );
  }, [data, search]);

  const filteredNonResponders = useMemo(() => {
    const list = data?.nonResponders ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.rollNo.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q) ||
        u.year.toLowerCase().includes(q)
    );
  }, [data, search]);

  const toggleCol = (list: string[], setList: (v: string[]) => void, key: string) => {
    setList(list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);
  };

  const handleDownload = () => {
    if (!data) return;
    if (selectedUserCols.length === 0 && selectedFieldIds.length === 0) {
      toast.error("Select columns", "Choose at least one column to download.");
      return;
    }

    const rows = data.responses.map((r) => {
      const row: Record<string, string> = {};
      if (selectedUserCols.includes("name")) row["Name"] = r.user.name;
      if (selectedUserCols.includes("rollNo")) row["Roll Number"] = r.user.rollNo;
      if (selectedUserCols.includes("year")) row["Year"] = shortYear(r.user.year);
      if (selectedUserCols.includes("department")) row["Department"] = r.user.department;
      if (selectedUserCols.includes("domain")) row["Domain"] = r.user.domain;
      if (selectedUserCols.includes("email")) row["Email"] = r.user.email;
      if (selectedUserCols.includes("submittedAt")) {
        row["Submitted At"] = `${formatIstDateLabel(r.updatedAt)} ${formatIstTimeLabel(r.updatedAt)}`;
      }
      for (const f of data.fields) {
        if (f.type !== "SECTION" && selectedFieldIds.includes(f.id)) {
          row[f.label] = formatAnswerForExport(r.answers[f.id]);
        }
      }
      return row;
    });

    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Responses");
    const safeName = (data.title || "announcement-responses")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);

    if (exportFormat === "csv") {
      XLSX.writeFile(wb, `${safeName}-responses.csv`, { bookType: "csv" });
    } else {
      XLSX.writeFile(wb, `${safeName}-responses.xlsx`);
    }
    toast.success("Downloaded responses", `${rows.length} rows exported as ${exportFormat.toUpperCase()}.`);
  };

  const handleDownloadPending = () => {
    if (!data) return;
    const list = data.nonResponders ?? [];
    if (list.length === 0) return;
    const rows = list.map((u) => ({
      Name: u.name,
      "Roll Number": u.rollNo,
      Year: shortYear(u.year),
      Department: u.department,
      Domain: u.domain,
      Email: u.email,
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Not Responded");
    const safeName = (data.title || "announcement")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
    if (exportFormat === "csv") {
      XLSX.writeFile(wb, `${safeName}-not-responded.csv`, { bookType: "csv" });
    } else {
      XLSX.writeFile(wb, `${safeName}-not-responded.xlsx`);
    }
    toast.success("Downloaded pending list", `${rows.length} student(s) exported.`);
  };

  return (
    <Modal
      open={Boolean(notificationId)}
      onClose={onClose}
      title={title ? `Responses · ${title}` : "Announcement Responses"}
      description={
        data
          ? `${data.totalResponses} of ${data.targetedCount} targeted students responded`
          : undefined
      }
      size="lg"
    >
      {loading && !data ? (
        <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
          Loading responses...
        </div>
      ) : data ? (
        <div className="space-y-4">
          {/* Top Bar: Stats + Export Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge tone="blue">{data.totalResponses} Responses</Badge>
              <Badge tone="slate">
                {data.targetedCount > 0
                  ? `${Math.round((data.totalResponses / data.targetedCount) * 100)}% response rate`
                  : "0%"}
              </Badge>
            </div>
            <Button
              size="sm"
              variant={exportOpen ? "primary" : "secondary"}
              icon="download"
              disabled={data.responses.length === 0}
              onClick={() => setExportOpen((v) => !v)}
            >
              Download Responses
            </Button>
          </div>

          {/* Selective Column Download Card */}
          {exportOpen && (
            <div
              className="rounded-xl border p-3.5 space-y-3"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-sunken)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-bold text-[var(--text-strong)]">
                  Select Columns &amp; Format
                </p>
                <div className="flex items-center gap-1 rounded-full border border-[var(--line-soft)] bg-[var(--surface-raised)] p-0.5 text-[11px]">
                  {(["xlsx", "csv"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold uppercase cursor-pointer",
                        exportFormat === fmt
                          ? "bg-[#1a73e8] text-white"
                          : "text-[var(--text-muted)]"
                      )}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Student Details
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {USER_EXPORT_COLS.map((c) => {
                    const active = selectedUserCols.includes(c.key);
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => toggleCol(selectedUserCols, setSelectedUserCols, c.key)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors",
                          active
                            ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                            : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-muted)]"
                        )}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Poll / Form Questions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {data.fields
                    .filter((f) => f.type !== "SECTION")
                    .map((f) => {
                    const active = selectedFieldIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggleCol(selectedFieldIds, setSelectedFieldIds, f.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors",
                          active
                            ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                            : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-muted)]"
                        )}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <Button size="sm" icon="download" onClick={handleDownload}>
                  Download {exportFormat.toUpperCase()}
                </Button>
              </div>
            </div>
          )}

          {/* Poll / Choice Breakdown Bars */}
          {data.fields
            .filter((f) => f.type === "POLL" || f.type === "SINGLE_CHOICE" || f.type === "MULTI_CHOICE")
            .map((f) => {
              const tally = data.pollTallies[f.id];
              const total = tally?.totalVotes ?? 0;
              return (
                <div
                  key={f.id}
                  className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-bold text-[var(--text-strong)]">{f.label}</p>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {total} {total === 1 ? "vote" : "votes"}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {f.options.map((opt) => {
                      const count = tally?.counts[opt] ?? 0;
                      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                      return (
                        <div key={opt} className="space-y-1">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-medium text-[var(--text-strong)]">{opt}</span>
                            <span className="tabular-nums text-[var(--text-muted)]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-raised)]">
                            <div
                              className="h-full rounded-full bg-[#1a73e8] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

          {/* Responded vs Not Responded Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-full border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => setActiveTab("RESPONDED")}
                className={cn(
                  "rounded-full px-3.5 py-1 font-semibold transition-colors cursor-pointer",
                  activeTab === "RESPONDED"
                    ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                Responded ({data.totalResponses})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("NOT_RESPONDED")}
                className={cn(
                  "rounded-full px-3.5 py-1 font-semibold transition-colors cursor-pointer",
                  activeTab === "NOT_RESPONDED"
                    ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                Not Responded ({data.nonResponders?.length ?? 0})
              </button>
            </div>

            {activeTab === "NOT_RESPONDED" && (data.nonResponders?.length ?? 0) > 0 && (
              <Button size="sm" variant="secondary" icon="download" onClick={handleDownloadPending}>
                Export Not Responded
              </Button>
            )}
          </div>

          <Input
            icon="search"
            placeholder="Search by name, roll no, year, department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {activeTab === "NOT_RESPONDED" ? (
            filteredNonResponders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--line-default)] py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                <Icon name="check-circle" className="mx-auto mb-2 h-5 w-5 text-emerald-500" />
                {(data.nonResponders?.length ?? 0) === 0
                  ? "All targeted users have responded!"
                  : "No matching pending users."}
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-[var(--line-soft)] rounded-xl border border-[var(--line-soft)]">
                {filteredNonResponders.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-raised)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[var(--text-strong)]">
                        {u.name}{" "}
                        <span className="font-normal text-[var(--text-muted)]">({u.rollNo})</span>
                      </p>
                      <p className="text-[11px] text-[var(--text-faint)]">
                        {shortYear(u.year)} · {u.department} · {u.domain}
                      </p>
                    </div>
                    <Badge tone="amber">Pending</Badge>
                  </div>
                ))}
              </div>
            )
          ) : filteredResponses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line-default)] py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              <Icon name="clipboard" className="mx-auto mb-2 h-5 w-5 opacity-60" />
              No responses yet.
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto space-y-2">
              {filteredResponses.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-bold text-[var(--text-strong)]">
                        {r.user.name}{" "}
                        <span className="font-normal text-[var(--text-muted)]">
                          ({r.user.rollNo})
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--text-faint)]">
                        {shortYear(r.user.year)} · {r.user.department}
                      </p>
                    </div>
                    <span className="text-[11px] text-[var(--text-faint)] tabular-nums">
                      {formatIstDateLabel(r.updatedAt)} · {formatIstTimeLabel(r.updatedAt)}
                    </span>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {data.fields
                      .filter((f) => f.type !== "SECTION")
                      .map((f) => (
                        <div
                          key={f.id}
                          className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1.5 text-[12px]"
                        >
                          <p className="text-[10.5px] font-semibold text-[var(--text-faint)]">
                            {f.label}
                          </p>
                          <p className="font-medium text-[var(--text-strong)]">
                            {formatAnswerForExport(r.answers[f.id]) || "—"}
                          </p>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
