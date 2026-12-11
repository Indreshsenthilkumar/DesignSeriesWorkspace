"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDay, relativeTime } from "@/lib/dates";
import { shortYear } from "@/lib/utils";

export type ExtensionRow = {
  id: string;
  date: string;
  type: string;
  reason: string;
  status: string;
  remark: string;
  createdAt: string;
  reviewerName: string | null;
  extensionCount: number;
  student: { id: string; name: string; rollNo: string; domain: string; year: string };
};

export function ExtensionsClient({ requests, filter }: { requests: ExtensionRow[]; filter: string }) {
  const router = useRouter();
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "WORKLOG" | "CHECKOUT">("ALL");
  const [rejecting, setRejecting] = useState<ExtensionRow | null>(null);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const visibleRequests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return requests.filter((r) => {
      if (typeFilter !== "ALL" && (r.type || "WORKLOG") !== typeFilter) return false;
      if (!q) return true;
      return (
        r.student.name.toLowerCase().includes(q) ||
        r.student.rollNo.toLowerCase().includes(q) ||
        r.student.domain.toLowerCase().includes(q) ||
        r.date.includes(q) ||
        r.reason.toLowerCase().includes(q)
      );
    });
  }, [requests, typeFilter, query]);

  const decide = async (row: ExtensionRow, status: "APPROVED" | "REJECTED", note: string) => {
    setBusy(row.id);
    try {
      const response = await fetch("/api/extensions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status, remark: note }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not save the decision", payload.error);
        return false;
      }
      const isCheckout = (row.type || "WORKLOG") === "CHECKOUT";
      toast.success(
        status === "APPROVED"
          ? isCheckout
            ? "Check-Out Extension Approved"
            : "Extension granted"
          : "Request rejected",
        status === "APPROVED"
          ? isCheckout
            ? `${row.student.name.split(" ")[0]} has been marked checked out for ${formatDay(row.date, "medium")}.`
            : `${row.student.name.split(" ")[0]} can now submit the worklog for ${formatDay(row.date, "medium")}.`
          : undefined
      );
      router.refresh();
      return true;
    } catch {
      toast.error("Network problem");
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-1 rounded-[10px] border p-0.5"
              style={{ borderColor: "var(--line-default)", width: "fit-content" }}
            >
              {["PENDING", "APPROVED", "REJECTED", "ALL"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => router.push(`/console/extensions?status=${key}`)}
                  className="h-8 rounded-[8px] px-3 text-[12.5px] font-semibold capitalize transition-colors cursor-pointer"
                  style={{
                    background: filter === key ? "var(--accent-soft)" : "transparent",
                    color: filter === key ? "var(--accent)" : "var(--text-muted)",
                  }}
                >
                  {key.toLowerCase()}
                </button>
              ))}
            </div>

            <div
              className="flex items-center gap-1 rounded-[10px] border p-0.5"
              style={{ borderColor: "var(--line-default)", width: "fit-content" }}
            >
              {(
                [
                  { key: "ALL", label: "All types" },
                  { key: "CHECKOUT", label: "Check-Out" },
                  { key: "WORKLOG", label: "Worklog" },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTypeFilter(t.key)}
                  className="h-8 rounded-[8px] px-3 text-[12px] font-semibold transition-colors cursor-pointer"
                  style={{
                    background: typeFilter === t.key ? "var(--accent-soft)" : "transparent",
                    color: typeFilter === t.key ? "var(--accent)" : "var(--text-muted)",
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full sm:w-[240px]">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, roll no, date…"
              aria-label="Search extension requests"
              icon="search"
            />
          </div>
        </div>
      </Card>

      {visibleRequests.length === 0 ? (
        <EmptyState
          tone="green"
          icon="check-circle"
          title={filter === "PENDING" ? "Nothing waiting" : "No requests here"}
          description={
            filter === "PENDING"
              ? "No student is waiting on an extension decision right now."
              : "Try a different filter."
          }
        />
      ) : (
        <>
          {/* Desktop Table / List View */}
          <div className="hidden md:block">
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>User Details</TH>
                    <TH>Request Details</TH>
                    <TH>Date &amp; Reason</TH>
                    <TH numeric>Ext. Count</TH>
                    <TH className="text-right">Approve / Reject</TH>
                  </tr>
                </THead>
                <TBody>
                  {visibleRequests.map((row) => {
                    const isCheckout = (row.type || "WORKLOG") === "CHECKOUT";
                    return (
                      <TR key={row.id} interactive>
                        <TD className="min-w-[210px]">
                          <Link href={`/console/people/${row.student.id}`} prefetch={false} className="block">
                            <PersonCell
                              name={row.student.name}
                              seed={row.student.id}
                              meta={`${row.student.rollNo} · ${row.student.domain || "—"} · ${shortYear(row.student.year)}`}
                            />
                          </Link>
                        </TD>

                        <TD className="whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex items-center gap-1.5">
                              <Badge tone={isCheckout ? "amber" : "blue"} icon={isCheckout ? "qr" : "clipboard"}>
                                {isCheckout ? "Check-Out" : "Worklog"}
                              </Badge>
                              <StatusBadge status={row.status} />
                            </div>
                            <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
                              Asked {relativeTime(row.createdAt)}
                            </span>
                          </div>
                        </TD>

                        <TD className="max-w-[360px]">
                          <div className="flex flex-col gap-1">
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: "var(--text-strong)" }}>
                              <Icon name="calendar" className="h-3.5 w-3.5 text-[var(--accent)]" />
                              {formatDay(row.date, "medium")}
                            </span>
                            <p className="text-[12.5px] leading-snug break-words" style={{ color: "var(--text-muted)" }}>
                              {row.reason}
                            </p>
                            {row.remark ? (
                              <span
                                className="mt-0.5 inline-block rounded-[6px] px-2 py-1 text-[11px]"
                                style={{ background: "var(--surface-sunken)", color: "var(--text-muted)" }}
                              >
                                <strong style={{ color: "var(--text-strong)" }}>
                                  {row.reviewerName ?? "Reviewer"}:
                                </strong>{" "}
                                {row.remark}
                              </span>
                            ) : null}
                          </div>
                        </TD>

                        <TD numeric className="whitespace-nowrap">
                          <Badge tone={row.extensionCount >= 3 ? "amber" : "slate"}>
                            {row.extensionCount} {row.extensionCount === 1 ? "req" : "reqs"}
                          </Badge>
                        </TD>

                        <TD className="whitespace-nowrap text-right">
                          {row.status === "PENDING" ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="danger"
                                icon="close"
                                disabled={busy === row.id}
                                onClick={() => {
                                  setRemark("");
                                  setRejecting(row);
                                }}
                              >
                                Reject
                              </Button>
                              <Button
                                size="sm"
                                variant="success"
                                icon="check"
                                loading={busy === row.id}
                                onClick={() => decide(row, "APPROVED", "")}
                              >
                                {isCheckout ? "Approve & Out" : "Approve"}
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                              {row.reviewerName ? `By ${row.reviewerName}` : "Decided"}
                            </span>
                          )}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableWrap>
          </div>

          {/* Mobile Card List View */}
          <ul className="grid gap-2.5 md:hidden">
            {visibleRequests.map((row) => {
              const isCheckout = (row.type || "WORKLOG") === "CHECKOUT";
              return (
                <li
                  key={row.id}
                  data-accent={row.status === "APPROVED" ? "green" : row.status === "PENDING" ? "amber" : "red"}
                  className="surface-flat overflow-hidden"
                >
                  <div className="flex items-stretch">
                    <span className="w-[3px] shrink-0" style={{ background: "var(--tone)" }} />
                    <div className="min-w-0 flex-1 p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <Link href={`/console/people/${row.student.id}`} prefetch={false} className="min-w-0">
                          <PersonCell
                            name={row.student.name}
                            seed={row.student.id}
                            meta={`${row.student.rollNo} · ${row.student.domain || "—"} · ${shortYear(row.student.year)}`}
                          />
                        </Link>
                        <StatusBadge status={row.status} />
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={isCheckout ? "amber" : "blue"} icon={isCheckout ? "qr" : "calendar"}>
                          {isCheckout
                            ? `Check-Out · ${formatDay(row.date, "medium")}`
                            : `Worklog · ${formatDay(row.date, "medium")}`}
                        </Badge>
                        <Badge tone={row.extensionCount >= 3 ? "amber" : "slate"}>
                          {row.extensionCount} {row.extensionCount === 1 ? "ext" : "exts"}
                        </Badge>
                        <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
                          {relativeTime(row.createdAt)}
                        </span>
                      </div>

                      <p className="mt-2 text-[12.5px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                        {row.reason}
                      </p>

                      {row.remark ? (
                        <p className="mt-2 rounded-[8px] px-2.5 py-1.5 text-[11.5px]" style={{ background: "var(--tone-soft)", color: "var(--tone)" }}>
                          <span className="font-semibold">{row.reviewerName ?? "Reviewer"}:</span> {row.remark}
                        </p>
                      ) : null}

                      {row.status === "PENDING" ? (
                        <div className="mt-3 flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="danger"
                            icon="close"
                            disabled={busy === row.id}
                            onClick={() => {
                              setRemark("");
                              setRejecting(row);
                            }}
                          >
                            Reject
                          </Button>
                          <Button
                            size="sm"
                            variant="success"
                            icon="check"
                            loading={busy === row.id}
                            onClick={() => decide(row, "APPROVED", "")}
                          >
                            {isCheckout ? "Approve & Check Out" : "Approve"}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Modal
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        size="sm"
        title="Reject this extension?"
        description="A reason is required — the student needs to know why the date stays locked."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejecting(null)} disabled={Boolean(busy)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={Boolean(busy)}
              disabled={remark.trim().length < 4}
              onClick={async () => {
                if (rejecting && (await decide(rejecting, "REJECTED", remark.trim()))) setRejecting(null);
              }}
            >
              Reject request
            </Button>
          </>
        }
      >
        <Field label="Reason" htmlFor="ext-remark" required>
          <Textarea
            id="ext-remark"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            rows={3}
            placeholder="e.g. This is the third late request this month — talk to your mentor in person."
          />
        </Field>
      </Modal>
    </>
  );
}
