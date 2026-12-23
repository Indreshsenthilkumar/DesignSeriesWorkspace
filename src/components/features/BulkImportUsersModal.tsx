"use client";

import { useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import {
  BULK_CONSOLE_COLUMNS,
  BULK_PORTAL_COLUMNS,
  buildBulkImportSampleRows,
  normalizeBulkRole,
  parseSheetRowToUser,
  type BulkImportUserPayload,
} from "@/lib/bulk-import-schema";
import { PERMISSIONS, PORTAL_MODULES, ROLE_LABEL } from "@/lib/constants";

export function BulkImportUsersModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"file" | "paste">("file");
  const [pasteText, setPasteText] = useState("");
  const [fileName, setFileName] = useState("");
  const [parsedRows, setParsedRows] = useState<BulkImportUserPayload[]>([]);
  const [showSchema, setShowSchema] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const processJsonRows = (rawRows: Record<string, unknown>[]): BulkImportUserPayload[] => {
    const results: BulkImportUserPayload[] = [];
    for (const raw of rawRows) {
      const mapped = parseSheetRowToUser(raw);
      if (mapped) results.push(mapped);
    }
    return results;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    const reader = new FileReader();

    reader.onload = async (event) => {
      try {
        const XLSX = await import("xlsx");
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const json: Record<string, unknown>[] = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

        if (json.length === 0) {
          setErrorMsg("The selected sheet is empty. Please check your file.");
          setParsedRows([]);
          return;
        }

        const rows = processJsonRows(json);
        if (rows.length === 0) {
          setErrorMsg("No valid user rows detected. Include headers such as Role, Name, Roll Number / Faculty ID, and Email.");
        }
        setParsedRows(rows);
      } catch {
        setErrorMsg("Failed to read file. Please upload a valid .xlsx, .xls, or .csv sheet.");
      }
    };

    reader.readAsArrayBuffer(file);
  };

  const handlePasteParse = async () => {
    setErrorMsg(null);
    if (!pasteText.trim()) {
      setErrorMsg("Please paste spreadsheet rows including the header row first.");
      return;
    }

    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(pasteText, { type: "string" });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const json: Record<string, unknown>[] = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

      if (json.length === 0) {
        setErrorMsg("Could not parse pasted rows. Copy directly from Excel or Google Sheets including the top header row.");
        setParsedRows([]);
        return;
      }

      const rows = processJsonRows(json);
      if (rows.length === 0) {
        setErrorMsg("No valid user rows found. Ensure headers include Role, Name, Roll Number / Faculty ID, and Email.");
      }
      setParsedRows(rows);
    } catch {
      setErrorMsg("Failed to parse pasted rows. Try downloading and re-uploading the template as .xlsx or .csv.");
    }
  };

  const handleDownloadTemplate = async (format: "xlsx" | "csv") => {
    const XLSX = await import("xlsx");
    const sampleRows = buildBulkImportSampleRows();
    const worksheet = XLSX.utils.json_to_sheet(sampleRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Users");
    if (format === "csv") {
      XLSX.writeFile(workbook, "designseries-users-single-sheet-template.csv", { bookType: "csv" });
    } else {
      XLSX.writeFile(workbook, "designseries-users-single-sheet-template.xlsx");
    }
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) {
      toast.warning("No rows to import", "Upload a sheet or paste rows first.");
      return;
    }

    setImporting(true);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/admin/users/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ users: parsedRows }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "Failed to import users.");
      }

      const { created, updated, total, errors } = payload.data;

      toast.success(
        "Import complete",
        `Processed ${total} users (${created} added, ${updated} updated).`
      );

      if (errors && errors.length > 0) {
        toast.warning(
          `${errors.length} row(s) had errors`,
          errors[0]?.error || "Review invalid emails or duplicate IDs."
        );
      }

      onSuccess();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "An unexpected error occurred during import.");
    } finally {
      setImporting(false);
    }
  };

  const validRowCount = parsedRows.filter((r) => (r.name || r.scholarMode || r.gender) && r.rollNo && r.email).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk Import Users from Single Sheet"
      description="Supports all roles (Student, Student + Admin, Mentor, Admin, Super Admin), all profile fields, custom passwords, Admin Console navigation (13 modules), and My Portal navigation (11 modules) in one sheet."
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            onClick={handleImport}
            loading={importing}
            disabled={parsedRows.length === 0 || validRowCount === 0}
            icon="upload"
          >
            Import {validRowCount > 0 ? `${validRowCount} Users` : "Users"} to Database
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-500">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Mode Switch + Sample Template Downloads */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b pb-3 border-[var(--line-soft)]">
          <div className="flex items-center gap-1 rounded-[10px] border p-0.5 self-start" style={{ borderColor: "var(--line-default)" }}>
            <button
              type="button"
              onClick={() => setMode("file")}
              className="flex items-center gap-1.5 h-7 rounded-[8px] px-3 text-[12px] font-semibold transition-colors cursor-pointer"
              style={{
                background: mode === "file" ? "var(--accent-soft)" : "transparent",
                color: mode === "file" ? "var(--accent)" : "var(--text-muted)",
              }}
            >
              <Icon name="upload" className="h-3.5 w-3.5" />
              Upload Excel / CSV
            </button>
            <button
              type="button"
              onClick={() => setMode("paste")}
              className="flex items-center gap-1.5 h-7 rounded-[8px] px-3 text-[12px] font-semibold transition-colors cursor-pointer"
              style={{
                background: mode === "paste" ? "var(--accent-soft)" : "transparent",
                color: mode === "paste" ? "var(--accent)" : "var(--text-muted)",
              }}
            >
              <Icon name="clipboard" className="h-3.5 w-3.5" />
              Copy &amp; Paste from Sheet
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setShowSchema((s) => !s)}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              <Icon name="info" className="h-3.5 w-3.5" />
              {showSchema ? "Hide Format Guide" : "Sheet Format Guide"}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate("xlsx")}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer"
            >
              <Icon name="download" className="h-3.5 w-3.5" />
              Sample Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate("csv")}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer"
            >
              <Icon name="download" className="h-3.5 w-3.5" />
              Sample CSV (.csv)
            </button>
          </div>
        </div>

        {showSchema && (
          <div className="rounded-[12px] border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3.5 text-[11.5px] space-y-2.5">
            <p className="font-bold text-[var(--text-strong)]">
              Single-Sheet Columns Reference (All Roles + Navigation Enables)
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <p className="font-semibold text-[var(--text-strong)]">1. Identity &amp; Profile Fields</p>
                <p className="mt-0.5 text-[var(--text-muted)] leading-relaxed">
                  <code className="font-mono text-[10.5px]">Role</code> (<code className="font-mono text-[10.5px]">STUDENT</code>, <code className="font-mono text-[10.5px]">STUDENT_ADMIN</code>, <code className="font-mono text-[10.5px]">MENTOR</code>, <code className="font-mono text-[10.5px]">ADMIN</code>, <code className="font-mono text-[10.5px]">SUPER_ADMIN</code>),{" "}
                  <code className="font-mono text-[10.5px]">Legend</code> (Dr/Mr/Mrs/Ms),{" "}
                  <code className="font-mono text-[10.5px]">Name*</code>,{" "}
                  <code className="font-mono text-[10.5px]">Roll Number / Faculty ID*</code>,{" "}
                  <code className="font-mono text-[10.5px]">Email*</code>,{" "}
                  <code className="font-mono text-[10.5px]">Department*</code>,{" "}
                  <code className="font-mono text-[10.5px]">Year</code>,{" "}
                  <code className="font-mono text-[10.5px]">Mentor</code>,{" "}
                  <code className="font-mono text-[10.5px]">Gender</code>,{" "}
                  <code className="font-mono text-[10.5px]">Domain</code>,{" "}
                  <code className="font-mono text-[10.5px]">Designation</code>,{" "}
                  <code className="font-mono text-[10.5px]">Mobile</code>,{" "}
                  <code className="font-mono text-[10.5px]">Custom Password</code> (blank = ID),{" "}
                  <code className="font-mono text-[10.5px]">Status</code> (ACTIVE/SUSPENDED),{" "}
                  <code className="font-mono text-[10.5px]">Reward Points Enabled</code> (TRUE/FALSE)
                </p>
              </div>
              <div>
                <p className="font-semibold text-[var(--text-strong)]">2. Admin Console (13) &amp; My Portal (11) Enables</p>
                <p className="mt-0.5 text-[var(--text-muted)] leading-relaxed">
                  Use <code className="font-mono text-[10.5px]">TRUE</code> / <code className="font-mono text-[10.5px]">FALSE</code> per column (downloaded in template), OR use shorthand <code className="font-mono text-[10.5px]">Admin Console Nav</code> (<code className="font-mono text-[10.5px]">ALL</code>, <code className="font-mono text-[10.5px]">NONE</code>, or comma list e.g. <code className="font-mono text-[10.5px]">Overview, Worklogs, Tasks</code>) &amp; <code className="font-mono text-[10.5px]">Portal Nav Disabled</code>.
                </p>
                <p className="mt-1 text-[10.5px] text-[var(--text-faint)]">
                  Console columns: {BULK_CONSOLE_COLUMNS.map((c) => c.header.replace("Console: ", "")).join(", ")}
                </p>
                <p className="mt-0.5 text-[10.5px] text-[var(--text-faint)]">
                  Portal columns: {BULK_PORTAL_COLUMNS.map((c) => c.header.replace("Portal: ", "")).join(", ")}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Upload / Paste Area */}
        {mode === "file" ? (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--line-default)] bg-[var(--surface-inset)] p-7 text-center cursor-pointer transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-raised)]"
            >
              <div className="grid h-10 w-10 place-items-center rounded-full bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]">
                <Icon name="upload" className="h-5 w-5" />
              </div>
              <p className="text-[13px] font-bold text-[var(--text-strong)]">
                {fileName ? fileName : "Click to choose your single-sheet file (.xlsx / .csv)"}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] max-w-lg">
                Download the sample single-sheet template above for all roles (<span className="font-semibold text-[var(--text-strong)]">Student, Student + Admin, Mentor, Admin, Super Admin</span>) and module enable columns.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11.5px] text-[var(--text-muted)]">
              Copy rows from Excel or Google Sheets including the top header row and paste below:
            </p>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Role\tLegend\tName\tRoll Number / Faculty ID\tEmail\tDepartment\tYear\tMentor\tGender\tDomain\tDesignation\tMobile\nSTUDENT\t\tJohn Doe\t24AD001\tjohndoe@bitsathy.ac.in\tAIDS\t2024 - 2028\tDr. Raghunath M\tMale\tUI/UX Design\t\t9876543210"}
              className="w-full font-mono text-[11px] rounded-lg border border-[var(--line-default)] bg-[var(--surface-inset)] p-3 text-[var(--text-strong)] focus:outline-none focus:border-[var(--accent)]"
            />
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={handlePasteParse}>
                Parse Pasted Rows
              </Button>
            </div>
          </div>
        )}

        {/* Live Preview Table */}
        {parsedRows.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-bold text-[var(--text-strong)]">
                  Preview ({parsedRows.length} {parsedRows.length === 1 ? "record" : "records"} found)
                </span>
                <Badge tone="green" dot>
                  {validRowCount} Ready
                </Badge>
                {parsedRows.length - validRowCount > 0 && (
                  <Badge tone="red">
                    {parsedRows.length - validRowCount} Missing Required
                  </Badge>
                )}
              </div>
              <span className="text-[11px] text-[var(--text-faint)]">
                Showing first {Math.min(8, parsedRows.length)} rows
              </span>
            </div>

            <div className="max-h-[240px] overflow-auto rounded-lg border border-[var(--line-default)] bg-[var(--surface-raised)]">
              <table className="w-full text-left text-[11.5px]">
                <thead className="sticky top-0 bg-[var(--surface-inset)] border-b border-[var(--line-default)] text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 px-2.5">#</th>
                    <th className="py-2 px-2.5">Role</th>
                    <th className="py-2 px-2.5">Name</th>
                    <th className="py-2 px-2.5">Roll / ID</th>
                    <th className="py-2 px-2.5">Email</th>
                    <th className="py-2 px-2.5">Scholar Mode</th>
                    <th className="py-2 px-2.5">Dept / Designation</th>
                    <th className="py-2 px-2.5 text-center">Console</th>
                    <th className="py-2 px-2.5 text-center">Portal</th>
                    <th className="py-2 px-2.5">Password</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-soft)]">
                  {parsedRows.slice(0, 8).map((row, idx) => {
                    const isValid = Boolean((row.name || row.scholarMode || row.gender) && row.rollNo && row.email);
                    const normalizedRole = normalizeBulkRole(row.role);
                    const consoleCount = PERMISSIONS.filter((p) => Boolean(row[p])).length;
                    const disabledPortalCount = (row.portalNavDisabled || "")
                      .split(",")
                      .filter((s) => s.trim().length > 0).length;
                    const portalCount = Math.max(0, PORTAL_MODULES.length - disabledPortalCount);
                    return (
                      <tr key={idx} className={!isValid ? "bg-rose-500/5 text-rose-600" : ""}>
                        <td className="py-2 px-2.5 text-[var(--text-faint)]">{idx + 1}</td>
                        <td className="py-2 px-2.5">
                          <span className="rounded-full bg-[var(--surface-inset)] px-2 py-0.5 font-medium text-[10.5px] whitespace-nowrap">
                            {ROLE_LABEL[normalizedRole]}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 font-semibold text-[var(--text-strong)] whitespace-nowrap">
                          {row.legend ? `${row.legend} ` : ""}
                          {row.name || "—"}
                        </td>
                        <td className="py-2 px-2.5 font-mono whitespace-nowrap">{row.rollNo || "—"}</td>
                        <td className="py-2 px-2.5 text-[var(--text-muted)]">{row.email || "—"}</td>
                        <td className="py-2 px-2.5 text-[10.5px] font-medium whitespace-nowrap">
                          {row.scholarMode || "—"}
                        </td>
                        <td className="py-2 px-2.5 truncate max-w-[140px]">
                          {row.designation || row.department || "—"}
                        </td>
                        <td className="py-2 px-2.5 text-center font-mono">
                          {normalizedRole === "STUDENT" ? "—" : `${consoleCount}/13`}
                        </td>
                        <td className="py-2 px-2.5 text-center font-mono">
                          {`${portalCount}/11`}
                        </td>
                        <td className="py-2 px-2.5 text-[10.5px] text-[var(--text-muted)] whitespace-nowrap">
                          {row.password ? "Custom" : "Default ID"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
