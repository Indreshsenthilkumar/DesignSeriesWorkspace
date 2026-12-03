"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { addDays, formatDay, relativeTime, toDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

type CategorySummary = {
  key: string;
  label: string;
  description: string;
  folder: string;
  count: number;
  estimatedBytes: number;
};

type ExportJobItem = {
  id: string;
  format: "ZIP" | "JSON" | "CSV" | "HTML";
  categories: string[];
  dateFrom: string;
  dateTo: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  estimatedBytes: number;
  recordCount: number;
  errorMessage?: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
  isExpired: boolean;
  downloadCount: number;
  lastDownloadedAt?: string | null;
  downloadUrl: string | null;
};

type ExportSummary = {
  totalRecords: number;
  estimatedTotalBytes: number;
  categories: CategorySummary[];
};

const FORMAT_OPTIONS: Array<{
  value: "ZIP" | "JSON" | "CSV" | "HTML";
  label: string;
  hint: string;
}> = [
  { value: "ZIP", label: "ZIP Archive", hint: "Folder-organized JSON, CSV, HTML & README" },
  { value: "JSON", label: "JSON", hint: "Complete structured data & audit logs" },
  { value: "CSV", label: "CSV Spreadsheet", hint: "Tabular ledger for Excel & Sheets" },
  { value: "HTML", label: "HTML Report", hint: "Human-readable printable report" },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatExpiryIst(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function DownloadInfoCard({
  initialSummary,
  initialJobs,
}: {
  initialSummary: ExportSummary;
  initialJobs: ExportJobItem[];
}) {
  const toast = useToast();

  const [summary, setSummary] = useState<ExportSummary>(initialSummary);
  const [jobs, setJobs] = useState<ExportJobItem[]>(initialJobs);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialSummary.categories.map((c) => c.key))
  );
  const [format, setFormat] = useState<"ZIP" | "JSON" | "CSV" | "HTML">("ZIP");
  const [rangePreset, setRangePreset] = useState<"all" | "30d" | "90d" | "year" | "custom">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [phase, setPhase] = useState<"IDLE" | "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED">("IDLE");
  const [latestJob, setLatestJob] = useState<ExportJobItem | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [expanded, setExpanded] = useState(false);

  const refreshData = useCallback(async () => {
    try {
      const res = await fetch("/api/profile/export", { cache: "no-store" });
      const payload = await res.json();
      if (payload.ok && payload.data) {
        setSummary(payload.data.summary);
        setJobs(payload.data.jobs);
      }
    } catch {
      /* ignore silent background refresh failures */
    }
  }, []);

  useEffect(() => {
    setSummary(initialSummary);
    setJobs(initialJobs);
  }, [initialSummary, initialJobs]);

  const applyPreset = (preset: "all" | "30d" | "90d" | "year" | "custom") => {
    setRangePreset(preset);
    const today = toDayKey();
    if (preset === "all") {
      setDateFrom("");
      setDateTo("");
    } else if (preset === "30d") {
      setDateFrom(addDays(today, -30));
      setDateTo(today);
    } else if (preset === "90d") {
      setDateFrom(addDays(today, -90));
      setDateTo(today);
    } else if (preset === "year") {
      setDateFrom(`${today.slice(0, 4)}-01-01`);
      setDateTo(today);
    }
  };

  const allSelected = selected.size === summary.categories.length;

  const toggleCategory = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(summary.categories.map((c) => c.key)));
  };

  const deselectAll = () => {
    setSelected(new Set());
  };

  const { selectedRecordCount, estimatedSizeBytes } = useMemo(() => {
    let count = 0;
    let bytes = 0;
    for (const cat of summary.categories) {
      if (selected.has(cat.key)) {
        count += cat.count;
        bytes += cat.estimatedBytes;
      }
    }
    const formatMultiplier = format === "ZIP" ? 0.55 : format === "HTML" ? 1.45 : format === "CSV" ? 0.9 : 1.0;
    return {
      selectedRecordCount: count,
      estimatedSizeBytes: bytes > 0 ? Math.round((bytes + 4096) * formatMultiplier) : 0,
    };
  }, [summary.categories, selected, format]);

  const generateExport = async (overrideAllZip = false) => {
    const categoriesToUse = overrideAllZip
      ? summary.categories.map((c) => c.key)
      : Array.from(selected);
    const formatToUse = overrideAllZip ? "ZIP" : format;
    const fromToUse = overrideAllZip ? "" : dateFrom;
    const toToUse = overrideAllZip ? "" : dateTo;

    if (categoriesToUse.length === 0) {
      toast.warning("Select at least one category", "Choose one or more categories to export.");
      return;
    }
    if (fromToUse && toToUse && fromToUse > toToUse) {
      toast.warning("Invalid date range", "Start date must be before or equal to end date.");
      return;
    }

    setExpanded(true);
    setErrorMsg("");
    setLatestJob(null);
    setPhase("PENDING");

    // Brief visual step so users see Pending -> Processing transition clearly
    await new Promise((r) => setTimeout(r, 180));
    setPhase("PROCESSING");

    try {
      const res = await fetch("/api/profile/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: formatToUse,
          categories: categoriesToUse,
          dateFrom: fromToUse,
          dateTo: toToUse,
        }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        setPhase("FAILED");
        setErrorMsg(payload.error || "Could not generate export.");
        toast.error("Export failed", payload.error);
        await refreshData();
        return;
      }

      const job = payload.data as ExportJobItem;
      setLatestJob(job);
      setPhase("COMPLETED");
      toast.success("Your export is ready", `${job.recordCount} records packaged as ${job.format}.`);
      await refreshData();
    } catch {
      setPhase("FAILED");
      setErrorMsg("Network interruption while building your export.");
      toast.error("Network problem", "Could not complete export request.");
    }
  };

  return (
    <Card id="download-information" className="mt-4 sm:mt-5">
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
            style={{ background: "var(--surface-inset)", color: "var(--text-muted)" }}
          >
            <Icon name="download" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight text-[var(--text-strong)]">
              Download Your Information
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)] leading-snug">
              Export a complete, verifiable archive of your DesignSeries account data, activities, and historical change logs.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            icon="download"
            loading={phase === "PENDING" || phase === "PROCESSING"}
            onClick={() => generateExport(true)}
          >
            Download All (ZIP)
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={expanded ? "chevron-down" : "settings"}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Hide Options" : "Customize Export"}
          </Button>
        </div>
      </div>

      {/* Overview Stats Strip */}
      <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/50 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]">
            <Icon name="shield" className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
              {summary.totalRecords.toLocaleString()} total records across {summary.categories.length} modules
            </p>
            <p className="text-[12px] text-[var(--text-muted)] leading-snug mt-0.5">
              Includes current records, admin &amp; user modifications, remarks, and timestamps. Passwords, hashes, and tokens are strictly excluded.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge tone="blue">Est. full archive: {formatBytes(Math.round(summary.estimatedTotalBytes * 0.55))}</Badge>
          {jobs.length > 0 ? <Badge tone="slate">{jobs.length} past exports</Badge> : null}
        </div>
      </div>

      {/* Processing / Ready / Failed Status Banner */}
      {phase !== "IDLE" ? (
        <div
          className={cn(
            "mt-4 rounded-2xl border p-4 transition-all",
            phase === "FAILED"
              ? "border-rose-300 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/20"
              : phase === "COMPLETED"
                ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                : "border-[var(--color-brand-blue)]/40 bg-[var(--color-brand-blue-050)]/50 dark:bg-blue-950/20"
          )}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0">
                {phase === "PENDING" || phase === "PROCESSING" ? (
                  <Icon name="spinner" className="h-5 w-5 animate-spin text-[var(--color-brand-blue)]" />
                ) : phase === "COMPLETED" ? (
                  <Icon name="check-circle" className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Icon name="alert" className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                )}
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                    {phase === "PENDING"
                      ? "Pending — Preparing export request…"
                      : phase === "PROCESSING"
                        ? "Processing — Compiling records, change history & files…"
                        : phase === "COMPLETED"
                          ? "Export Completed — Ready to Download"
                          : "Export Failed"}
                  </span>
                  <Badge tone={phase === "FAILED" ? "red" : phase === "COMPLETED" ? "green" : "blue"}>
                    {phase}
                  </Badge>
                </div>
                {phase === "COMPLETED" && latestJob ? (
                  <p className="text-[12px] text-[var(--text-muted)] mt-1">
                    {latestJob.format} · {latestJob.recordCount} records · {formatBytes(latestJob.estimatedBytes)} · Link expires on{" "}
                    {formatExpiryIst(latestJob.expiresAt)} IST
                  </p>
                ) : null}
                {phase === "FAILED" ? (
                  <p className="text-[12px] text-rose-600 dark:text-rose-400 mt-1">{errorMsg}</p>
                ) : null}
              </div>
            </div>

            {phase === "COMPLETED" && latestJob?.downloadUrl ? (
              <a
                href={latestJob.downloadUrl}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-brand-blue)] px-4 py-2 text-[13px] font-semibold text-white shadow-xs hover:bg-[var(--color-brand-blue-600)] active:scale-95 transition-all shrink-0"
                onClick={() => setTimeout(refreshData, 1200)}
              >
                <Icon name="download" className="h-4 w-4" />
                Download {latestJob.format} ({formatBytes(latestJob.estimatedBytes)})
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Expandable Interactive Export Builder */}
      {expanded ? (
        <div className="mt-5 flex flex-col gap-5 pt-4 border-t border-[var(--line-soft)]">
          {/* 1. Category Selection */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                  1. Select Categories ({selected.size}/{summary.categories.length})
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Choose which personal data modules and change logs to include.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={selectAll} disabled={allSelected}>
                  Select All
                </Button>
                <Button size="sm" variant="ghost" onClick={deselectAll} disabled={selected.size === 0}>
                  Deselect All
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {summary.categories.map((cat) => {
                const checked = selected.has(cat.key);
                return (
                  <label
                    key={cat.key}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-all",
                      checked
                        ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)]/40 dark:bg-blue-950/20"
                        : "border-[var(--line-soft)] bg-[var(--surface-raised)] hover:border-[var(--line-strong)]"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCategory(cat.key)}
                      className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-[var(--color-brand-blue)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[12.5px] font-semibold text-[var(--text-strong)] leading-snug">
                          {cat.label}
                        </span>
                        <span className="shrink-0 text-[10.5px] font-semibold tabular-nums text-[var(--text-faint)]">
                          {cat.count}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)] leading-snug">
                        {cat.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 2. Date Range & Format Selection */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Date Range */}
            <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/30 p-3.5 sm:p-4">
              <h3 className="text-[13.5px] font-semibold text-[var(--text-strong)] mb-2">
                2. Date Range
              </h3>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {(
                  [
                    { key: "all", label: "All time" },
                    { key: "30d", label: "Last 30 days" },
                    { key: "90d", label: "Last 90 days" },
                    { key: "year", label: "This year" },
                    { key: "custom", label: "Custom" },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => applyPreset(preset.key)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                      rangePreset === preset.key
                        ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]"
                        : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Field label="From date" htmlFor="exp-date-from">
                  <Input
                    id="exp-date-from"
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setRangePreset("custom");
                      setDateFrom(e.target.value);
                    }}
                  />
                </Field>
                <Field label="To date" htmlFor="exp-date-to">
                  <Input
                    id="exp-date-to"
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      setRangePreset("custom");
                      setDateTo(e.target.value);
                    }}
                  />
                </Field>
              </div>
            </div>

            {/* Format */}
            <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/30 p-3.5 sm:p-4">
              <h3 className="text-[13.5px] font-semibold text-[var(--text-strong)] mb-2">
                3. Export Format
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {FORMAT_OPTIONS.map((opt) => {
                  const active = format === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFormat(opt.value)}
                      className={cn(
                        "flex flex-col items-start rounded-xl border p-2.5 text-left transition-all cursor-pointer",
                        active
                          ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)]/50 dark:bg-blue-950/25"
                          : "border-[var(--line-default)] bg-[var(--surface-raised)] hover:border-[var(--line-strong)]"
                      )}
                    >
                      <span className="text-[12.5px] font-bold text-[var(--text-strong)]">{opt.label}</span>
                      <span className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Generate Footer Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[var(--line-default)] bg-[var(--surface-inset)] p-3.5 sm:p-4">
            <div className="text-[12.5px] text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--text-strong)]">{selected.size}</span> categories selected ·{" "}
              <span className="font-semibold text-[var(--text-strong)]">{selectedRecordCount.toLocaleString()}</span> records · Est. size{" "}
              <span className="font-semibold text-[var(--text-strong)]">{formatBytes(estimatedSizeBytes)}</span>
            </div>
            <Button
              variant="primary"
              icon="download"
              loading={phase === "PENDING" || phase === "PROCESSING"}
              disabled={selected.size === 0}
              onClick={() => generateExport(false)}
            >
              Generate {format} Export
            </Button>
          </div>
        </div>
      ) : null}

      {/* Previous Export Request History */}
      {jobs.length > 0 ? (
        <div className="mt-5 pt-4 border-t border-[var(--line-soft)]">
          <h3 className="text-[12.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
            Recent Export History
          </h3>
          <ul className="divide-y divide-[var(--line-soft)] rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/30">
            {jobs.slice(0, 6).map((job) => (
              <li key={job.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 sm:px-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="blue">{job.format}</Badge>
                    <Badge tone={job.status === "COMPLETED" ? "green" : job.status === "FAILED" ? "red" : "amber"}>
                      {job.status}
                    </Badge>
                    {job.isExpired ? (
                      <Badge tone="slate">Expired</Badge>
                    ) : (
                      <Badge tone="green">Active link</Badge>
                    )}
                    <span className="text-[12px] font-semibold text-[var(--text-strong)]">
                      {job.categories.length} {job.categories.length === 1 ? "category" : "categories"} · {job.recordCount} records
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-[var(--text-muted)]" suppressHydrationWarning>
                    Generated {relativeTime(job.createdAt)} ({formatBytes(job.estimatedBytes)})
                    {job.dateFrom || job.dateTo
                      ? ` · Range: ${job.dateFrom ? formatDay(job.dateFrom, "short") : "Start"} – ${job.dateTo ? formatDay(job.dateTo, "short") : "Now"}`
                      : " · All time"}
                    {" · "}Downloads: {job.downloadCount}
                    {" · "}
                    {job.isExpired
                      ? "Expired"
                      : `Expires ${formatExpiryIst(job.expiresAt)}`}
                  </p>
                </div>

                {job.downloadUrl && !job.isExpired ? (
                  <a
                    href={job.downloadUrl}
                    onClick={() => setTimeout(refreshData, 1200)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--color-brand-blue)] hover:border-[var(--color-brand-blue)] hover:bg-[var(--color-brand-blue-050)] active:scale-95 transition-all shrink-0"
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                    Download
                  </a>
                ) : (
                  <span className="text-[11.5px] font-medium text-[var(--text-faint)] shrink-0">
                    Link expired
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
