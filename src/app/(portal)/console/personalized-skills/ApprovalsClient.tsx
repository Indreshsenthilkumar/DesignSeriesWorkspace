"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, DataRow } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { formatDay, relativeTime } from "@/lib/dates";
import { splitCourseAndLevel, type PsSlotDisplayState } from "@/lib/ps-slot";

export type ApprovalRow = {
  id: string;
  date: string;
  fromTime: string;
  toTime: string;
  destination: string;
  reason: string;
  category: string;
  status: string;
  displayState: PsSlotDisplayState;
  passCode: string;
  remark: string;
  createdAt: string;
  reviewerName: string | null;
  student: {
    id: string;
    name: string;
    rollNo: string;
    department?: string;
    domain: string;
    year: string;
    mobile: string;
  };
};

export function ApprovalsClient({
  passes,
  filter,
}: {
  passes: ApprovalRow[];
  filter: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [viewing, setViewing] = useState<ApprovalRow | null>(null);

  const activeFilter = ["ALL", "SCHEDULED", "AWAITING_STATUS", "COMPLETED", "NOT_COMPLETED"].includes(filter)
    ? filter
    : "ALL";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return passes.filter((pass) => {
      if (activeFilter !== "ALL" && pass.displayState !== activeFilter) return false;
      if (dateFilter && pass.date !== dateFilter) return false;
      if (q) {
        const hay = `${pass.student.name} ${pass.student.rollNo} ${pass.destination} ${pass.reason} ${pass.remark}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [passes, activeFilter, dateFilter, query]);

  const setFilter = (next: string) => router.push(`/console/passes?status=${next}`);

  const renderStateBadge = (state: PsSlotDisplayState) => {
    if (state === "COMPLETED") return <Badge tone="green" icon="check-circle">Completed</Badge>;
    if (state === "NOT_COMPLETED") return <Badge tone="red" icon="close">Not Completed</Badge>;
    if (state === "AWAITING_STATUS") return <Badge tone="amber" icon="clock">Awaiting Status</Badge>;
    return <Badge tone="blue" icon="calendar">Scheduled</Badge>;
  };

  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-[210px] flex-1 sm:max-w-xs">
            <Input
              icon="search"
              placeholder="Search student, roll no, course, status…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search PS slots"
            />
          </div>
          <div className="w-[155px]">
            <Input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by slot date"
            />
          </div>
          {dateFilter ? (
            <Button size="sm" variant="ghost" onClick={() => setDateFilter("")}>
              All dates
            </Button>
          ) : null}

          <div className="flex flex-wrap items-center gap-1 rounded-[10px] border p-0.5 ml-auto" style={{ borderColor: "var(--line-default)" }}>
            {[
              { key: "ALL", label: "All" },
              { key: "SCHEDULED", label: "Scheduled" },
              { key: "AWAITING_STATUS", label: "Pending Status" },
              { key: "COMPLETED", label: "Completed" },
              { key: "NOT_COMPLETED", label: "Not Completed" },
            ].map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setFilter(option.key)}
                className="h-8 rounded-[8px] px-2.5 text-[12px] font-semibold transition-colors cursor-pointer"
                style={{
                  background: activeFilter === option.key ? "var(--accent-soft)" : "transparent",
                  color: activeFilter === option.key ? "var(--accent)" : "var(--text-muted)",
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          tone="slate"
          icon="ticket"
          title="No PS slot entries found"
          description="Try clearing the date filter or switching the status filter."
        />
      ) : (
        <>
          {/* Desktop List View Table */}
          <TableWrap className="hidden lg:block">
            <Table>
              <THead>
                <TR>
                  <TH>Student</TH>
                  <TH>Course &amp; Level</TH>
                  <TH>Date</TH>
                  <TH>Timing</TH>
                  <TH>Status</TH>
                  <TH>Course Status</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {filtered.map((pass) => {
                  const { courseName, level } = splitCourseAndLevel(pass.destination);
                  return (
                    <TR key={pass.id} interactive>
                      <TD>
                        <Link href={`/console/people/${encodeURIComponent(pass.student.rollNo?.trim() || pass.student.id)}`} prefetch={false}>
                          <PersonCell
                            name={pass.student.name}
                            seed={pass.student.id}
                            meta={`${pass.student.rollNo}`}
                            size={32}
                          />
                        </Link>
                      </TD>
                      <TD>
                        <div className="min-w-0 max-w-[190px]">
                          <p className="truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {courseName}
                          </p>
                          {level ? (
                            <span className="mt-0.5 inline-block rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ color: "var(--text-muted)" }}>
                              {level}
                            </span>
                          ) : null}
                        </div>
                      </TD>
                      <TD>
                        <span className="text-[12.5px] whitespace-nowrap" style={{ color: "var(--text-default)" }}>
                          {formatDay(pass.date, "medium")}
                        </span>
                      </TD>
                      <TD>
                        <span className="font-mono text-[12px] whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                          {pass.fromTime} – {pass.toTime}
                        </span>
                      </TD>
                      <TD>{renderStateBadge(pass.displayState)}</TD>
                      <TD>
                        <p className="max-w-[180px] truncate text-[12px]" style={{ color: "var(--text-muted)" }}>
                          {pass.remark
                            ? pass.remark
                            : pass.displayState === "SCHEDULED"
                              ? `Opens at ${pass.toTime}`
                              : "Pending status"}
                        </p>
                      </TD>
                      <TD>
                        <Button size="sm" variant="ghost" onClick={() => setViewing(pass)}>
                          View
                        </Button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>

          {/* Compact Mobile List View below lg */}
          <ul className="grid min-w-0 gap-2.5 sm:grid-cols-2 lg:hidden">
            {filtered.map((pass) => {
              const { courseName, level } = splitCourseAndLevel(pass.destination);
              return (
                <li key={pass.id} className="surface-flat min-w-0 overflow-hidden p-3.5">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <Link href={`/console/people/${encodeURIComponent(pass.student.rollNo?.trim() || pass.student.id)}`} prefetch={false} className="min-w-0 flex-1">
                      <PersonCell
                        name={pass.student.name}
                        seed={pass.student.id}
                        meta={pass.student.rollNo}
                        size={32}
                      />
                    </Link>
                    <div className="shrink-0">{renderStateBadge(pass.displayState)}</div>
                  </div>

                  <div className="mt-2.5 space-y-1">
                    <p className="truncate text-[13.5px] font-bold" style={{ color: "var(--text-strong)" }}>
                      {courseName}
                      {level ? <span className="ml-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">({level})</span> : null}
                    </p>
                    <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                      {formatDay(pass.date, "medium")} · <span className="font-mono">{pass.fromTime} – {pass.toTime}</span>
                    </p>
                    <p className="text-[12px] rounded-[8px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-2.5 py-1.5" style={{ color: "var(--text-default)" }}>
                      {pass.remark
                        ? pass.remark
                        : pass.displayState === "SCHEDULED"
                          ? `Status opens after ${pass.toTime}`
                          : "Awaiting student completion update"}
                    </p>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px]" style={{ color: "var(--text-faint)" }}>
                    <span>Booked {relativeTime(pass.createdAt)}</span>
                    <Button size="sm" variant="ghost" onClick={() => setViewing(pass)}>
                      View details
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {viewing ? (
        <Modal
          open
          onClose={() => setViewing(null)}
          title="Personalized Skill Entry Details"
          size="md"
          footer={
            <Button variant="secondary" onClick={() => setViewing(null)}>
              Close
            </Button>
          }
        >
          <dl>
            <DataRow label="Student" value={<strong>{viewing.student.name}</strong>} />
            <DataRow label="Roll number" value={viewing.student.rollNo} mono />
            <DataRow label="Domain" value={viewing.student.domain} />
            <DataRow label="Course & Level" value={viewing.destination} />
            <DataRow label="Slot Date" value={formatDay(viewing.date, "long")} />
            <DataRow label="Slot Timing" value={`${viewing.fromTime} – ${viewing.toTime}`} mono />
            <DataRow label="Slot Status" value={renderStateBadge(viewing.displayState)} />
            <DataRow
              label="Course Completion Note"
              value={viewing.remark || "Not updated by student yet"}
            />
            {viewing.reason && !viewing.reason.startsWith("PS Slot") ? (
              <DataRow label="Slot Notes" value={viewing.reason} />
            ) : null}
            <DataRow label="Code" value={viewing.passCode} mono />
          </dl>
        </Modal>
      ) : null}
    </>
  );
}
