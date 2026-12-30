"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Field";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Table, TBody, TD, TH, THead, TR, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import {
  BOOKING_CATEGORIES,
  format12hTime,
  getBookingCategoryMeta,
} from "@/lib/activity-booking";

type AdminBookingRow = {
  id: string;
  userId: string;
  date: string;
  fromTime: string;
  toTime: string;
  category: string;
  remarks: string;
  course: string;
  level: string;
  status: string;
  cancelReason: string;
  cancelledAt: string | null;
  createdAt: string;
  user: {
    id: string;
    name: string;
    rollNo: string;
    year: string;
    department: string;
    domain: string;
  };
};

export function AdminBookingsPanel() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [cancelTarget, setCancelTarget] = useState<AdminBookingRow | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/activities/bookings?scope=admin");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load student bookings");
      const payload = json.data ?? json;
      setBookings(Array.isArray(payload) ? payload : (payload.bookings ?? []));
    } catch (err) {
      push({
        kind: "error",
        title: "Failed to load bookings",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (b.status === "CANCELLED") return false;
      if (categoryFilter !== "ALL" && b.category !== categoryFilter) return false;
      if (dateFilter && b.date !== dateFilter) return false;
      if (q) {
        const hay = `${b.user.name} ${b.user.rollNo} ${b.user.department} ${b.course} ${b.level} ${b.remarks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bookings, search, dateFilter, categoryFilter]);

  const executeCancel = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      const res = await fetch("/api/activities/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: cancelTarget.id,
          cancelReason: "Cancelled by admin",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to cancel booking");
      push({
        kind: "success",
        title: "Booking cancelled",
        description: `Cancelled ${cancelTarget.user.name}'s slot on ${cancelTarget.date}.`,
      });
      setCancelTarget(null);
      await loadBookings();
    } catch (err) {
      push({
        kind: "error",
        title: "Cancel failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <Card>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-strong)]">
              Student Self-Booked Schedule Slots ({filtered.length})
            </h3>
            <p className="text-[12px] text-[var(--text-muted)]">
              Students cannot cancel once booked. Admins can review and cancel any slot here.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={loadBookings} loading={loading}>
            Refresh
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <Input
            placeholder="Search student, roll no, course, remarks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {BOOKING_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            Loading student bookings…
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No student bookings found"
            description="Adjust filters or wait for students to self-book schedule slots."
          />
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>Student</TH>
                  <TH>Date &amp; Time</TH>
                  <TH>Category</TH>
                  <TH>Details / Remarks</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Action</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.map((b) => {
                  const meta = getBookingCategoryMeta(b.category);
                  return (
                    <TR key={b.id}>
                      <TD>
                        <div className="font-semibold text-[var(--text-strong)]">
                          {b.user.name}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          {b.user.rollNo} · {b.user.year} {b.user.department}
                        </div>
                      </TD>
                      <TD>
                        <div className="font-medium text-[var(--text-strong)]">{b.date}</div>
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          {format12hTime(b.fromTime)} – {format12hTime(b.toTime)}
                        </div>
                      </TD>
                      <TD>
                        <Badge
                          tone={
                            meta.tone === "teal"
                              ? "green"
                              : meta.tone === "indigo"
                              ? "blue"
                              : meta.tone
                          }
                        >
                          {meta.label}
                        </Badge>
                      </TD>
                      <TD className="max-w-[260px]">
                        {b.course && (
                          <div className="font-medium text-[var(--text-strong)]">
                            {b.course}
                            {b.level ? ` · ${b.level}` : ""}
                          </div>
                        )}
                        <div className="text-[12px] text-[var(--text-muted)] truncate">
                          {b.remarks || (b.course ? "PS Slot" : "—")}
                        </div>
                      </TD>
                      <TD>
                        <Badge tone={b.status === "CANCELLED" ? "red" : "green"} dot>
                          {b.status === "CANCELLED" ? "Cancelled" : "Active"}
                        </Badge>
                      </TD>
                      <TD className="text-right">
                        {b.status === "ACTIVE" ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setCancelTarget(b)}
                          >
                            Cancel Slot
                          </Button>
                        ) : (
                          <span className="text-[11.5px] text-[var(--text-faint)]">
                            Cancelled
                          </span>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => !cancelBusy && setCancelTarget(null)}
        onConfirm={executeCancel}
        loading={cancelBusy}
        destructive
        title="Cancel student booking?"
        message={
          cancelTarget
            ? `Cancel ${cancelTarget.user.name}'s ${
                getBookingCategoryMeta(cancelTarget.category).label
              } slot on ${cancelTarget.date} (${format12hTime(
                cancelTarget.fromTime
              )} – ${format12hTime(cancelTarget.toTime)})?`
            : ""
        }
        confirmLabel="Cancel Slot"
      />
    </Card>
  );
}
