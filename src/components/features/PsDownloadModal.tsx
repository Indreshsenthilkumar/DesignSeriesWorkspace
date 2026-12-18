"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { toDayKey } from "@/lib/dates";
import { toCsv } from "@/lib/utils";

type FileFormat = "csv" | "excel";

interface PsDownloadModalProps {
  open: boolean;
  onClose: () => void;
  defaultFrom: string;
  defaultTo: string;
}

/**
 * Cognitive head-with-gear silhouette icon matching the PS Portal emblem.
 */
export function PsMindIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Head profile silhouette */}
      <path
        d="M37 108V91.5C24.5 92 17 88 15.5 79.5C15 76.5 16.5 74.5 15.2 72.5C14 70.5 12.2 69.2 13.5 66.5C14.3 64.8 14.5 63.5 13 61.5C11.5 59.5 13 57 14 54.5C14.8 52.3 8.5 52 7 49.8C5.5 47.6 14 35.5 15.5 31.5C17 26.5 23 18.5 38.5 17C38.2 21.5 37.8 26 37.8 30.5C37.8 49.5 52.5 64 71.5 64C76.2 64 80.5 63 84.5 61.2C80.5 70.5 72.5 76.5 62.5 79V108H37Z"
        fill="currentColor"
      />
      {/* Chin / jaw inner contour highlight */}
      <path
        d="M39 91.5C46 90 48.5 85 48.5 78.5"
        stroke="white"
        strokeOpacity="0.85"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* 8-tooth gear seated inside upper-right crown */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M62.5 4L68 4.4L69.5 10.6C71.7 11.2 73.7 12.1 75.5 13.2L80.9 9.7L85.8 14.6L82.3 20C83.5 21.8 84.4 23.8 85 26L91.2 27.5V34.5L85 36C84.4 38.2 83.5 40.2 82.3 42L85.8 47.4L80.9 52.3L75.5 48.8C73.7 49.9 71.7 50.8 69.5 51.4L68 57.6H61L59.5 51.4C57.3 50.8 55.3 49.9 53.5 48.8L48.1 52.3L43.2 47.4L46.7 42C45.5 40.2 44.6 38.2 44 36L37.8 34.5V27.5L44 26C44.6 23.8 45.5 21.8 46.7 20L43.2 14.6L48.1 9.7L53.5 13.2C55.3 12.1 57.3 11.2 59.5 10.6L61 4.4L62.5 4ZM64.5 18.5C57.6 18.5 52 24.1 52 31C52 37.9 57.6 43.5 64.5 43.5C71.4 43.5 77 37.9 77 31C77 24.1 71.4 18.5 64.5 18.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function PsDownloadModal({
  open,
  onClose,
  defaultFrom,
  defaultTo,
}: PsDownloadModalProps) {
  const toast = useToast();
  const today = toDayKey();

  const [dateMode, setDateMode] = useState<"today" | "range">("today");
  const [from, setFrom] = useState(defaultFrom || today);
  const [to, setTo] = useState(defaultTo || today);
  const [fileFormat, setFileFormat] = useState<FileFormat>("csv");
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    const activeFrom = dateMode === "today" ? today : from;
    const activeTo = dateMode === "today" ? today : to;

    if (!activeFrom || !activeTo || activeFrom > activeTo) {
      toast.error("Invalid date range", "From date must be on or before To date.");
      return;
    }

    setDownloading(true);
    try {
      const params = new URLSearchParams({
        from: activeFrom,
        to: activeTo,
      });

      const res = await fetch(`/api/console/attendance/export?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("PS Download failed", payload.error || "Could not load records.");
        return;
      }

      const rawRecords: Array<{ email: string; hour: number; date: string }> =
        payload.data.records || [];
      if (rawRecords.length === 0) {
        toast.warning(
          "No attendance rows found",
          dateMode === "today"
            ? `No missed OTP attendance hours recorded for today (${today}).`
            : `No records found between ${activeFrom} and ${activeTo}.`
        );
        return;
      }

      // 1 row per logged hour -> email_id, session, date
      const sorted = [...rawRecords].sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        const eCmp = (a.email || "").localeCompare(b.email || "");
        if (eCmp !== 0) return eCmp;
        return Number(a.hour) - Number(b.hour);
      });

      const headers = ["email_id", "session", "date"];
      const rowsData = sorted.map((r) => [
        r.email || "",
        String(r.hour),
        r.date,
      ]);

      const filenameBase =
        dateMode === "today"
          ? `ps-attendance-${today}`
          : `ps-attendance-${activeFrom}-to-${activeTo}`;

      if (fileFormat === "excel") {
        const XLSX = await import("xlsx");
        const sheet = XLSX.utils.aoa_to_sheet([headers, ...rowsData]);
        sheet["!cols"] = [{ wch: 36 }, { wch: 12 }, { wch: 14 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, sheet, "PS Attendance");
        XLSX.writeFile(wb, `${filenameBase}.xlsx`);
      } else {
        const csvStr = toCsv(headers, rowsData);
        const blob = new Blob([csvStr], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${filenameBase}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }

      toast.success(
        "PS Download Ready",
        `Exported ${rowsData.length} row${rowsData.length === 1 ? "" : "s"}.`
      );
      onClose();
    } catch {
      toast.error("Network error while exporting PS attendance");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="PS Download"
      description="Choose Today or a From – To date range to download attendance."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={downloading}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="download"
            loading={downloading}
            onClick={() => void handleDownload()}
          >
            Download PS {fileFormat === "excel" ? "Excel" : "CSV"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <span className="block text-[12px] font-semibold text-[var(--text-strong)]">
            Date Filter
          </span>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)] p-1">
            <button
              type="button"
              onClick={() => setDateMode("today")}
              className={`rounded-lg py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                dateMode === "today"
                  ? "bg-[#1a73e8] text-white shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              Today ({today})
            </button>
            <button
              type="button"
              onClick={() => setDateMode("range")}
              className={`rounded-lg py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                dateMode === "range"
                  ? "bg-[#1a73e8] text-white shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              From – To Date
            </button>
          </div>
        </div>

        {dateMode === "range" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From Date" htmlFor="ps-from">
              <Input
                id="ps-from"
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field label="To Date" htmlFor="ps-to">
              <Input
                id="ps-to"
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <Field label="File Format" htmlFor="ps-file-fmt">
          <Select
            id="ps-file-fmt"
            value={fileFormat}
            onChange={(e) => setFileFormat(e.target.value as FileFormat)}
          >
            <option value="csv">CSV (.csv)</option>
            <option value="excel">Excel (.xlsx)</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
