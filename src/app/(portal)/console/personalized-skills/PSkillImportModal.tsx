"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";

type PreviewRow = {
  rowNumber: number;
  sNo: string;
  name: string;
  regNumber: string;
  mailId: string;
  year: string;
  department: string;
  counts: {
    software: number;
    hardware: number;
    general: number;
    advanced: number;
    beginner: number;
    other: number;
    total: number;
  };
  skillsCountParsed: number;
  discrepancies: string[];
  validationError: string | null;
  status: "NEW" | "UPDATED" | "UNCHANGED" | "UNMATCHED" | "INVALID" | "DUPLICATE";
  diffSummary: string;
  matchedUserId: string | null;
  matchedUserName: string | null;
};

type PreviewPayload = {
  sheetName: string;
  fileName: string;
  duplicateFile: boolean;
  requiresConfirmation: boolean;
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    matchedStudents: number;
    unmatchedStudents: number;
    duplicateRegNumbers: string[];
    discrepancyRowCount: number;
    totalSkillsDetected: number;
    newProfiles: number;
    updatedProfiles: number;
    unchangedProfiles: number;
  };
  rows: PreviewRow[];
};

export function PSkillImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resetAll = () => {
    setSelectedFile(null);
    setPreview(null);
    setConfirmOverwrite(false);
    setErrorMsg(null);
  };

  const handleClose = () => {
    if (committing || loadingPreview) return;
    resetAll();
    onClose();
  };

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setPreview(null);
    setConfirmOverwrite(false);
    setErrorMsg(null);
    if (!file) return;

    setLoadingPreview(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", "preview");

      const res = await fetch("/api/console/ps-skills/import", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!json.ok) {
        setErrorMsg(json.error || "Failed to read Excel workbook.");
        return;
      }
      setPreview(json.data as PreviewPayload);
    } catch {
      setErrorMsg("Network error while reading workbook.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    if (!selectedFile || !preview || committing) return;
    if (preview.requiresConfirmation && !confirmOverwrite) return;

    setCommitting(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      fd.append("mode", "commit");
      fd.append("confirmOverwrite", String(confirmOverwrite));

      const res = await fetch("/api/console/ps-skills/import", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!json.ok) {
        setErrorMsg(json.error || "Import failed.");
        return;
      }

      toast.success(
        "P-Skill Workbook Imported",
        `${json.data.createdProfiles} created · ${json.data.updatedProfiles} updated · ${json.data.totalSkillsImported} skills`
      );
      resetAll();
      onImported();
      onClose();
    } catch {
      setErrorMsg("Network error while saving imported skills.");
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="xl"
      title="Import P-Skill Excel Workbook"
      description="Upload the original ALL STUDENTS workbook (.xlsx / .xls). Columns, counts, skill names, and levels are preserved exactly as uploaded."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" onClick={handleClose} disabled={committing || loadingPreview}>
            Cancel
          </Button>
          {preview ? (
            <Button
              variant="primary"
              icon="check"
              loading={committing}
              disabled={
                preview.summary.matchedStudents === 0 ||
                (preview.requiresConfirmation && !confirmOverwrite)
              }
              onClick={handleCommit}
            >
              Confirm & Import ({preview.summary.matchedStudents} students)
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4 text-[13px]">
        {/* Upload dropbox */}
        <div
          className="rounded-[14px] border border-dashed p-4 text-center"
          style={{ borderColor: "var(--line-default)", background: "var(--surface-sunken)" }}
        >
          <input
            id="pskill-excel-file"
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
            className="block w-full text-[12.5px] text-[var(--text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-brand-blue)] file:px-4 file:py-1.5 file:text-[12px] file:font-medium file:text-white hover:file:opacity-90 cursor-pointer"
          />
          <p className="mt-2 text-[11.5px] text-[var(--text-faint)]">
            Reads sheet <code>ALL STUDENTS</code> with all 19 columns (`S.No` through `TOTAL Count`).
          </p>
        </div>

        {loadingPreview ? (
          <Card className="text-center text-[13px] text-[var(--text-faint)]">
            Reading and matching student register numbers…
          </Card>
        ) : null}

        {errorMsg ? (
          <div className="rounded-[12px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] text-red-800">
            {errorMsg}
          </div>
        ) : null}

        {preview ? (
          <div className="space-y-3">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              <MetricBox label="Total Rows" value={preview.summary.totalRows} />
              <MetricBox label="Valid" value={preview.summary.validRows} />
              <MetricBox label="Matched" value={preview.summary.matchedStudents} tone="green" />
              <MetricBox label="Unmatched" value={preview.summary.unmatchedStudents} tone={preview.summary.unmatchedStudents > 0 ? "amber" : undefined} />
              <MetricBox label="Duplicates" value={preview.summary.duplicateRegNumbers.length} tone={preview.summary.duplicateRegNumbers.length > 0 ? "red" : undefined} />
              <MetricBox label="Invalid" value={preview.summary.invalidRows} tone={preview.summary.invalidRows > 0 ? "red" : undefined} />
              <MetricBox label="Skills" value={preview.summary.totalSkillsDetected} tone="blue" />
            </div>

            {/* Warnings */}
            {preview.duplicateFile ? (
              <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-3.5 py-2 text-[12.5px] text-amber-900">
                Duplicate workbook detected: an identical file was already imported previously.
              </div>
            ) : null}

            {preview.summary.discrepancyRowCount > 0 ? (
              <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-3.5 py-2 text-[12.5px] text-amber-900">
                {preview.summary.discrepancyRowCount} row(s) have a difference between Excel count columns and parsed skill lines. Original Excel counts will be preserved without silent overwriting.
              </div>
            ) : null}

            {preview.summary.duplicateRegNumbers.length > 0 ? (
              <div className="rounded-[12px] border border-red-200 bg-red-50 px-3.5 py-2 text-[12.5px] text-red-800">
                Duplicate Reg Numbers in workbook (skipped):{" "}
                {preview.summary.duplicateRegNumbers.join(", ")}
              </div>
            ) : null}

            {/* Overwrite confirmation */}
            {preview.requiresConfirmation ? (
              <label className="flex items-start gap-2 rounded-[12px] border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-[12.5px] text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmOverwrite}
                  onChange={(e) => setConfirmOverwrite(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm updating <strong>{preview.summary.updatedProfiles}</strong> existing student skill profile(s)
                  {preview.duplicateFile ? " and re-importing this workbook" : ""}.
                  ({preview.summary.newProfiles} new, {preview.summary.unchangedProfiles} unchanged)
                </span>
              </label>
            ) : null}

            {/* Preview Table */}
            <div className="max-h-72 overflow-y-auto rounded-[12px] border" style={{ borderColor: "var(--line-soft)" }}>
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH>S.No</TH>
                      <TH>Name</TH>
                      <TH>Reg Number</TH>
                      <TH>Year / Dept</TH>
                      <TH className="text-right">SW</TH>
                      <TH className="text-right">HW</TH>
                      <TH className="text-right">GEN</TH>
                      <TH className="text-right">ADV</TH>
                      <TH className="text-right">BEG</TH>
                      <TH className="text-right">OTH</TH>
                      <TH className="text-right">TOTAL</TH>
                      <TH>Status</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {preview.rows.slice(0, 100).map((r) => (
                      <TR key={`${r.rowNumber}-${r.regNumber}`}>
                        <TD className="text-[12px]">{r.sNo || r.rowNumber}</TD>
                        <TD className="text-[12px] font-medium">{r.name || "—"}</TD>
                        <TD className="font-mono text-[11.5px]">{r.regNumber || "—"}</TD>
                        <TD className="text-[11.5px]">
                          {r.year} {r.department ? `· ${r.department}` : ""}
                        </TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.software}</TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.hardware}</TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.general}</TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.advanced}</TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.beginner}</TD>
                        <TD className="text-right tabular-nums text-[12px]">{r.counts.other}</TD>
                        <TD className="text-right tabular-nums text-[12px] font-semibold">
                          {r.counts.total}
                        </TD>
                        <TD>
                          <div className="flex flex-col gap-0.5">
                            <Badge
                              tone={
                                r.status === "NEW"
                                  ? "green"
                                  : r.status === "UPDATED"
                                  ? "blue"
                                  : r.status === "UNCHANGED"
                                  ? "slate"
                                  : r.status === "UNMATCHED"
                                  ? "amber"
                                  : "red"
                              }
                            >
                              {r.status}
                            </Badge>
                            {r.diffSummary ? (
                              <span className="text-[10.5px] text-[var(--text-faint)]">
                                {r.diffSummary}
                              </span>
                            ) : null}
                            {r.discrepancies.length > 0 ? (
                              <span className="text-[10.5px] text-amber-700" title={r.discrepancies.join("; ")}>
                                Count mismatch
                              </span>
                            ) : null}
                            {r.validationError ? (
                              <span className="text-[10.5px] text-red-700">
                                {r.validationError}
                              </span>
                            ) : null}
                          </div>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
              {preview.rows.length > 100 ? (
                <p className="px-3 py-2 text-[11.5px] text-[var(--text-faint)]">
                  Showing first 100 of {preview.rows.length} rows in preview.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function MetricBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "blue" | "green" | "amber" | "red";
}) {
  const color =
    tone === "green"
      ? "text-emerald-700"
      : tone === "amber"
      ? "text-amber-700"
      : tone === "red"
      ? "text-red-700"
      : tone === "blue"
      ? "text-[var(--color-brand-blue)]"
      : "text-[var(--text-strong)]";

  return (
    <div
      className="rounded-[10px] border px-2.5 py-2"
      style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
    >
      <p className="text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-faint)]">
        {label}
      </p>
      <p className={`text-[17px] font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
