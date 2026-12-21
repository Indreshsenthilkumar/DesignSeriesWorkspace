"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { StatusBadge, Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { formatDay, relativeTime } from "@/lib/dates";
import {
  getCategoryMeta,
  MODULES_CONFIG,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  type TicketModule,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support";

export type AdminTicketDetail = {
  id: string;
  ticketNumber: string;
  userId: string;
  name: string;
  rollNo: string;
  email: string;
  department: string;
  year: string;
  category: string;
  subcategory: string;
  subject: string;
  description: string;
  module: string;
  priority: string;
  status: string;
  assignedToId: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  reopenedAt: string | null;
  slaDueAt: string | null;
  isEscalated: boolean;
  rating: number | null;
  feedback: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    rollNo: string;
    email: string;
    department: string;
    year: string;
    domain: string;
    mentorName: string;
    mobile: string;
  };
  assignedTo?: { id: string; name: string; role: string; email: string } | null;
  messages: Array<{
    id: string;
    senderId: string;
    senderName: string;
    senderRole: string;
    message: string;
    isInternalNote: boolean;
    isEdited: boolean;
    createdAt: string;
    readAt: string | null;
  }>;
  activities: Array<{
    id: string;
    action: string;
    actorName: string;
    meta: string;
    createdAt: string;
  }>;
};

export function AdminTicketDrawer({
  ticket,
  staffList,
  currentUserId: _currentUserId,
  onClose,
  onUpdated,
}: {
  ticket: AdminTicketDetail;
  staffList: Array<{ id: string; name: string; role: string }>;
  currentUserId: string;
  onClose: () => void;
  onUpdated: () => void;
}) {
  void _currentUserId;
  const toast = useToast();

  const [detailTicket, setDetailTicket] = useState<AdminTicketDetail>(ticket);
  const [loadingThread, setLoadingThread] = useState(
    !ticket.messages || ticket.messages.length === 0
  );
  const [messageText, setMessageText] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingTicket, setDeletingTicket] = useState(false);

  const [status, setStatus] = useState<TicketStatus>(ticket.status as TicketStatus);
  const [priority, setPriority] = useState<TicketPriority>(ticket.priority as TicketPriority);
  const [assignedToId, setAssignedToId] = useState<string>(ticket.assignedToId || "");

  const activeTicket = detailTicket.id === ticket.id ? detailTicket : ticket;

  const categoryConfig = getCategoryMeta(activeTicket.category);
  const moduleConfig = MODULES_CONFIG[activeTicket.module as TicketModule];
  const isOverdue = activeTicket.slaDueAt && new Date(activeTicket.slaDueAt) < new Date() && activeTicket.status !== "RESOLVED" && activeTicket.status !== "CLOSED";

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const latestTicketIdRef = useRef<string>(ticket.id);
  const requestSeqRef = useRef<number>(0);
  const loadedTicketIdRef = useRef<string | null>(
    ticket.messages && ticket.messages.length > 0 ? ticket.id : null
  );

  const fetchFullTicket = useCallback(async (targetId = ticket.id, signal?: AbortSignal) => {
    const reqSeq = ++requestSeqRef.current;
    setLoadingThread(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(targetId)}`, {
        cache: "no-store",
        signal,
      });
      const json = await res.json();
      if (
        reqSeq === requestSeqRef.current &&
        targetId === latestTicketIdRef.current &&
        json.ok &&
        json.data?.ticket
      ) {
        loadedTicketIdRef.current = targetId;
        setDetailTicket(json.data.ticket as AdminTicketDetail);
      }
    } catch {
      // ignore aborted/transient error and preserve current ticket state
    } finally {
      if (reqSeq === requestSeqRef.current && targetId === latestTicketIdRef.current) {
        setLoadingThread(false);
      }
    }
  }, [ticket.id]);

  useEffect(() => {
    latestTicketIdRef.current = ticket.id;
    if (loadedTicketIdRef.current === ticket.id) {
      return;
    }
    const controller = new AbortController();
    void fetchFullTicket(ticket.id, controller.signal);
    return () => controller.abort();
  }, [ticket.id, fetchFullTicket]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeTicket.messages]);

  // Send public reply to student
  const handleSendMessage = async () => {
    if (!messageText.trim() || sendingMessage) return;
    setSendingMessage(true);

    try {
      const res = await fetch(`/api/support/tickets/${ticket.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: messageText.trim(),
          isInternalNote: false,
        }),
      });

      const data = await res.json();
      if (!data.ok) {
        toast.error("Failed to post message", data.error);
        return;
      }

      setMessageText("");
      toast.success("Reply Sent to Student", "Student has been notified.");
      await fetchFullTicket();
      onUpdated();
    } catch {
      toast.error("Network error");
    } finally {
      setSendingMessage(false);
    }
  };

  // Silently edit a staff message without exposing any edited indicator to the student
  const handleSaveEditMessage = async (messageId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed || savingEdit) return;
    setSavingEdit(true);

    try {
      const res = await fetch(`/api/support/tickets/${ticket.id}/messages`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId,
          message: trimmed,
        }),
      });

      const data = await res.json();
      if (!data.ok) {
        toast.error("Failed to edit message", data.error);
        return;
      }

      setEditingMessageId(null);
      setEditingText("");
      toast.success("Message Updated");
      await fetchFullTicket();
    } catch {
      toast.error("Network error");
    } finally {
      setSavingEdit(false);
    }
  };

  // Delete ticket permanently
  const handleDeleteTicket = async () => {
    if (deletingTicket) return;
    setDeletingTicket(true);

    try {
      const res = await fetch(`/api/support/tickets/${ticket.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!data.ok) {
        toast.error("Failed to delete ticket", data.error);
        return;
      }

      toast.success("Ticket Deleted");
      onUpdated();
      onClose();
    } catch {
      toast.error("Network error");
    } finally {
      setDeletingTicket(false);
    }
  };

  // Update Ticket attributes (Status, Priority, Assignee)
  const handleUpdateAttributes = async (newStatus?: string, newPriority?: string, newAssignee?: string) => {
    setUpdating(true);
    try {
      const res = await fetch(`/api/support/tickets/${ticket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus !== undefined ? newStatus : status,
          priority: newPriority !== undefined ? newPriority : priority,
          assignedToId: newAssignee !== undefined ? (newAssignee || null) : (assignedToId || null),
        }),
      });

      const data = await res.json();
      if (!data.ok) {
        toast.error("Update failed", data.error);
        return;
      }

      toast.success("Ticket Updated");
      await fetchFullTicket();
      onUpdated();
    } catch {
      toast.error("Network error");
    } finally {
      setUpdating(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`${activeTicket.ticketNumber} — ${activeTicket.subject}`}
      description={`${categoryConfig?.label || activeTicket.category} · Opened by ${activeTicket.name} (${activeTicket.rollNo})`}
      footer={
        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-2">
            {activeTicket.status !== "RESOLVED" && activeTicket.status !== "CLOSED" ? (
              <Button
                size="sm"
                variant="success"
                icon="check"
                loading={updating}
                onClick={() => {
                  setStatus("RESOLVED");
                  handleUpdateAttributes("RESOLVED");
                }}
              >
                Mark as Resolved
              </Button>
            ) : null}
            {confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="danger"
                  icon="trash"
                  loading={deletingTicket}
                  onClick={handleDeleteTicket}
                >
                  Confirm Delete
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={deletingTicket}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="danger"
                icon="trash"
                onClick={() => setConfirmDelete(true)}
              >
                Delete Ticket
              </Button>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-3 min-w-0">
        {/* Left Column (2 spans): Conversation & Messages */}
        <div className="flex flex-col gap-3 lg:col-span-2 min-w-0">
          {/* SLA and Status Banner */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border p-2.5 text-[12px]"
            style={{
              background: isOverdue ? "#FEE2E2" : "var(--surface-sunken)",
              borderColor: isOverdue ? "#FCA5A5" : "var(--line-soft)",
            }}
          >
            <div className="flex items-center gap-2">
              <StatusBadge status={activeTicket.status} />
              <Badge tone={PRIORITY_CONFIG[activeTicket.priority as TicketPriority]?.tone || "slate"}>
                {activeTicket.priority} Priority
              </Badge>
              {isOverdue ? (
                <span className="font-bold text-red-700">⚠️ Overdue SLA Target</span>
              ) : activeTicket.slaDueAt ? (
                <span className="text-[11px] text-[var(--text-faint)]">
                  Target resolution: {formatDay(activeTicket.slaDueAt.slice(0, 10), "medium")}
                </span>
              ) : null}
            </div>

            <div className="text-[11px] text-[var(--text-faint)]">
              {activeTicket.firstResponseAt ? (
                <span>First reply {relativeTime(activeTicket.firstResponseAt)}</span>
              ) : (
                <span className="text-amber-600 font-medium">Awaiting First Response</span>
              )}
            </div>
          </div>

          {/* Conversation Messages */}
          <div
            className="flex max-h-[400px] flex-col gap-3 overflow-y-auto overflow-x-hidden min-w-0 rounded-[12px] border p-3.5"
            style={{ background: "var(--surface-sunken)", borderColor: "var(--line-soft)" }}
          >
            {loadingThread && activeTicket.messages.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[var(--text-faint)]">Loading conversation…</p>
            ) : null}
            {activeTicket.messages.map((msg) => {
              const isStudentSender = msg.senderId === activeTicket.userId;
              const isStaffMsg = !isStudentSender;
              const isEditingThis = editingMessageId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col w-full min-w-0 ${
                    isStaffMsg ? "items-end" : "items-start"
                  }`}
                >
                  <div className="flex items-center gap-1.5 pb-1 text-[11px]" style={{ color: "var(--text-faint)" }}>
                    <span className="font-semibold" style={{ color: isStaffMsg ? "var(--accent)" : "var(--text-strong)" }}>
                      {msg.senderName}
                    </span>
                    <span>·</span>
                    <span>{relativeTime(msg.createdAt)}</span>
                    {isStaffMsg ? (
                      <span className="rounded bg-blue-100 px-1 text-[9.5px] font-bold text-blue-800">
                        Staff
                      </span>
                    ) : null}
                    {isStaffMsg && !isEditingThis ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMessageId(msg.id);
                          setEditingText(msg.message);
                        }}
                        className="ml-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                        title="Edit message"
                      >
                        Edit
                      </button>
                    ) : null}
                  </div>

                  <div
                    style={{ wordBreak: "break-word", overflowWrap: "anywhere" }}
                    className={`max-w-[85%] min-w-0 break-words break-all rounded-[16px] px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                      isStaffMsg
                        ? "rounded-tr-xs bg-[#DCF8C6] dark:bg-[#005C4B] border border-[#BDE5A7] dark:border-transparent text-[#111827] dark:text-[#E9EDEF]"
                        : "rounded-tl-xs border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#202C33] text-[#111827] dark:text-[#E9EDEF]"
                    }`}
                  >
                    {isEditingThis ? (
                      <div className="flex flex-col gap-2 min-w-[220px]">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          className="w-full rounded-[8px] border bg-white p-2 text-[12.5px] text-slate-900 focus:outline-none focus:ring-2"
                          style={{ borderColor: "var(--line-default)" }}
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={savingEdit}
                            onClick={() => {
                              setEditingMessageId(null);
                              setEditingText("");
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            loading={savingEdit}
                            disabled={!editingText.trim()}
                            onClick={() => handleSaveEditMessage(msg.id)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p
                        style={{ wordBreak: "break-word", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
                        className="font-normal break-words break-all min-w-0 text-[#111827] dark:text-[#E9EDEF]"
                      >
                        {msg.message}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Reply Box */}
          <div className="flex flex-col gap-2 rounded-[12px] border p-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}>
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (messageText.trim() && !sendingMessage) {
                    handleSendMessage();
                  }
                }
              }}
              placeholder="Type your public reply to the student… (Press Enter to send, Shift+Enter for newline)"
              rows={3}
              className="w-full rounded-[8px] border bg-white p-2.5 text-[12.8px] focus:outline-none focus:ring-2"
              style={{ borderColor: "var(--line-default)" }}
            />

            <div className="flex items-center justify-between">
              <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
                Student receives in-app notification.
              </span>
              <Button
                size="sm"
                variant="primary"
                icon="arrow-right"
                loading={sendingMessage}
                disabled={!messageText.trim()}
                onClick={handleSendMessage}
              >
                Send Reply
              </Button>
            </div>
          </div>
        </div>

        {/* Right Column: Student Details & Operations Controls */}
        <div className="flex flex-col gap-3">
          {/* Student Profile Card */}
          <div
            className="rounded-[12px] border p-3.5 text-[12px]"
            style={{ background: "var(--surface-sunken)", borderColor: "var(--line-soft)" }}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--line-soft)]">
              <h4 className="font-semibold text-[13px] text-[var(--text-strong)]">Student Details</h4>
              <Link
                href={`/console/people/${encodeURIComponent(ticket.user.rollNo?.trim() || ticket.user.id)}`}
                prefetch={false}
                target="_blank"
                className="text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Profile ↗
              </Link>
            </div>

            <div className="mt-2.5 flex flex-col gap-1.5 text-[11.5px]">
              <div>
                <span className="text-[10px] uppercase font-bold text-[var(--text-faint)]">Name: </span>
                <span className="font-semibold text-[var(--text-strong)]">{ticket.user.name}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[var(--text-faint)]">Roll No: </span>
                <span className="font-mono text-[var(--text-default)]">{ticket.user.rollNo}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[var(--text-faint)]">Dept & Year: </span>
                <span className="text-[var(--text-default)]">{ticket.user.department} ({ticket.user.year})</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[var(--text-faint)]">Domain: </span>
                <span className="text-[var(--text-default)]">{ticket.user.domain}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[var(--text-faint)]">Mentor: </span>
                <span className="text-[var(--text-default)]">{ticket.user.mentorName || "Unassigned"}</span>
              </div>
            </div>

            {/* Contextual Link to Existing Module */}
            <div className="mt-3 border-t border-[var(--line-soft)] pt-2.5">
              <span className="text-[10.5px] uppercase font-bold text-[var(--text-faint)]">Related Module:</span>
              <div className="mt-1 flex items-center justify-between">
                <Badge tone="blue">{moduleConfig?.label || ticket.module}</Badge>
                {ticket.module === "ATTENDANCE" ? (
                  <Link
                    href={`/console/attendance?search=${ticket.user.rollNo}`}
                    prefetch={false}
                    target="_blank"
                    className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    View Attendance ↗
                  </Link>
                ) : ticket.module === "WORKLOG" ? (
                  <Link
                    href={`/console/worklogs?search=${ticket.user.rollNo}`}
                    prefetch={false}
                    target="_blank"
                    className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    View Worklogs ↗
                  </Link>
                ) : null}
              </div>
            </div>
          </div>

          {/* Ticket Management Controls */}
          <div
            className="flex flex-col gap-3 rounded-[12px] border p-3.5 text-[12px]"
            style={{ background: "var(--surface-raised)", borderColor: "var(--line-soft)" }}
          >
            <h4 className="font-semibold text-[13px] text-[var(--text-strong)]">Operational Controls</h4>

            {/* Status Selector */}
            <div>
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Workflow Status
              </label>
              <select
                value={status}
                onChange={(e) => {
                  const s = e.target.value as TicketStatus;
                  setStatus(s);
                  handleUpdateAttributes(s);
                }}
                className="mt-1 h-8 w-full rounded-[6px] border bg-transparent px-2 text-[12px] focus:outline-none"
                style={{ borderColor: "var(--line-default)" }}
              >
                <option value="NEW">New (Unreviewed)</option>
                <option value="OPEN">Open (Acknowledged)</option>
                <option value="ASSIGNED">Assigned</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="WAITING_STUDENT">Waiting for Student</option>
                <option value="RESOLVED">Resolved</option>
                <option value="CLOSED">Closed</option>
              </select>
            </div>

            {/* Assignee Selector */}
            <div>
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Assigned Team Member
              </label>
              <select
                value={assignedToId}
                onChange={(e) => {
                  const val = e.target.value;
                  setAssignedToId(val);
                  handleUpdateAttributes(undefined, undefined, val);
                }}
                className="mt-1 h-8 w-full rounded-[6px] border bg-transparent px-2 text-[12px] focus:outline-none"
                style={{ borderColor: "var(--line-default)" }}
              >
                <option value="">Unassigned</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.role})
                  </option>
                ))}
              </select>
            </div>

            {/* Priority Selector */}
            <div>
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Priority Tier
              </label>
              <select
                value={priority}
                onChange={(e) => {
                  const p = e.target.value as TicketPriority;
                  setPriority(p);
                  handleUpdateAttributes(undefined, p);
                }}
                className="mt-1 h-8 w-full rounded-[6px] border bg-transparent px-2 text-[12px] focus:outline-none"
                style={{ borderColor: "var(--line-default)" }}
              >
                <option value="LOW">Low (96h resolution)</option>
                <option value="MEDIUM">Medium (72h resolution)</option>
                <option value="HIGH">High (36h resolution)</option>
                <option value="CRITICAL">Critical (24h resolution)</option>
              </select>
            </div>
          </div>

      {/* Satisfaction Rating if resolved */}
      {activeTicket.rating ? (
        <div
          className="rounded-[10px] border p-3 text-[12px]"
          style={{ background: "var(--surface-sunken)", borderColor: "var(--line-soft)" }}
        >
          <p className="font-semibold text-emerald-800">Student Satisfaction</p>
          <div className="mt-1 flex items-center gap-1 text-amber-500">
            {"★".repeat(activeTicket.rating)}
            {"☆".repeat(5 - activeTicket.rating)}
            <span className="ml-1 text-[11px] text-[var(--text-muted)]">({activeTicket.rating}/5)</span>
          </div>
          {activeTicket.feedback ? (
            <p className="mt-1 text-[11.5px] text-[var(--text-default)] italic">"{activeTicket.feedback}"</p>
          ) : null}
        </div>
      ) : null}
        </div>
      </div>
    </Modal>
  );
}
