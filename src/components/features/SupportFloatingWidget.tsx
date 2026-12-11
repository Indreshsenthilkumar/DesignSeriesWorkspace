"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, MessageSquarePlus, RotateCcw, Send, X } from "lucide-react";

import { CATEGORIES_CONFIG, STATUS_CONFIG, type TicketCategory, type TicketStatus } from "@/lib/support";
import { useToast } from "@/components/ui/Toast";

type TicketSummary = {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  status: string;
  updatedAt: string;
  createdAt: string;
  unreadCount?: number;
  messages: Array<{
    id: string;
    senderId?: string;
    message: string;
    senderName: string;
    senderRole: string;
    createdAt: string;
    isInternalNote: boolean;
  }>;
};

type ThreadMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
};

type TicketDetail = Omit<TicketSummary, "messages"> & {
  description: string;
  userId: string;
  messages: ThreadMessage[];
};

function SupportBubbleIcon({ className = "h-7 w-7" }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const headGrad = `${uid}-head`;
  const headsetGrad = `${uid}-headset`;
  const shirtGrad = `${uid}-shirt`;
  const micGrad = `${uid}-mic`;

  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={headsetGrad} x1="12" y1="16" x2="50" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1a73e8" />
          <stop offset="45%" stopColor="#4f46e5" />
          <stop offset="72%" stopColor="#ea4335" />
          <stop offset="100%" stopColor="#f43f5e" />
        </linearGradient>
        <radialGradient id={headGrad} cx="35%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#1a73e8" />
          <stop offset="48%" stopColor="#34a853" stopOpacity="0.95" />
          <stop offset="76%" stopColor="#fbbc04" />
          <stop offset="100%" stopColor="#ea4335" />
        </radialGradient>
        <linearGradient id={shirtGrad} x1="12" y1="44" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34a853" />
          <stop offset="48%" stopColor="#1a9c75" />
          <stop offset="100%" stopColor="#fbbc04" />
        </linearGradient>
        <linearGradient id={micGrad} x1="30" y1="36" x2="48" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fbbc04" />
          <stop offset="100%" stopColor="#ea4335" />
        </linearGradient>
      </defs>

      {/* Top-right yellow accent sparks */}
      <rect x="49.5" y="7" width="3.8" height="9" rx="1.9" transform="rotate(28 49.5 7)" fill="#fbbc04" />
      <rect x="51" y="16" width="9" height="3.8" rx="1.9" transform="rotate(-18 51 16)" fill="#fbbc04" />

      {/* Headset headband */}
      <path
        d="M15 26C15 16.5 21.8 10 30.5 10C39.2 10 46 16.5 46 26"
        stroke={`url(#${headsetGrad})`}
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Agent head */}
      <circle cx="30.5" cy="25.5" r="10.2" fill={`url(#${headGrad})`} />

      {/* Left & Right earcups */}
      <rect x="11.2" y="20.5" width="6.2" height="11" rx="3" fill="#1a73e8" />
      <rect x="43.6" y="20.5" width="6.2" height="11" rx="3" fill="#ea4335" />

      {/* Mic boom + capsule with clean halo */}
      <path
        d="M46.5 30.5C45.8 34.4 42.2 36.2 35.5 36.2"
        stroke={`url(#${micGrad})`}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <rect
        x="29.5"
        y="33.8"
        width="7.6"
        height="4.8"
        rx="2.4"
        fill="#fbbc04"
        stroke="#ffffff"
        strokeWidth="1.1"
      />

      {/* Shirt / shoulders */}
      <path
        d="M12.5 52.5C12.5 43.2 20.5 39.2 26.2 39.2C28 39.2 29.2 41.2 30.5 41.2C31.8 41.2 33 39.2 34.8 39.2C40.5 39.2 48.5 43.2 48.5 52.5C48.5 55.6 40.5 57 30.5 57C20.5 57 12.5 55.6 12.5 52.5Z"
        fill={`url(#${shirtGrad})`}
      />

      {/* DS chest monogram */}
      <text
        x="30.5"
        y="52.6"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="10.5"
        fontWeight="800"
        fontFamily="'Google Sans', 'Google Sans Text', sans-serif"
        letterSpacing="-0.3"
      >
        DS
      </text>
    </svg>
  );
}

function formatShortStamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatTimeOnly(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function SupportFloatingWidget({
  userId,
  pageTitle,
  initialUnreadCount = 0,
}: {
  userId: string;
  pageTitle: string;
  initialUnreadCount?: number;
}) {
  const pathname = usePathname();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"list" | "new" | "thread">("list");
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [hasFetchedOnce, setHasFetchedOnce] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [activeTicket, setActiveTicket] = useState<TicketDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [reopening, setReopening] = useState(false);

  // New query state
  const [category, setCategory] = useState<TicketCategory>("GENERAL");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  // Reply state
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const threadEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUnreadCount(initialUnreadCount);
  }, [initialUnreadCount]);

  const loadMyTickets = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/support/tickets?mine=1", { cache: "no-store" });
      const json = await res.json();
      if (json.ok && Array.isArray(json.data?.tickets)) {
        setTickets(json.data.tickets);
        setHasFetchedOnce(true);
        if (typeof json.data.unreadTotal === "number") {
          setUnreadCount(json.data.unreadTotal);
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingList(false);
    }
  }, []);

  const openThread = useCallback(async (ticketId: string, knownTicketUnread = 0) => {
    setView("thread");
    setLoadingThread(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.ok && json.data?.ticket) {
        setActiveTicket(json.data.ticket);
        // Subtract exact unread count for this opened conversation
        setTickets((prev) =>
          prev.map((t) => (t.id === ticketId ? { ...t, unreadCount: 0 } : t))
        );
        if (knownTicketUnread > 0) {
          setUnreadCount((c) => Math.max(0, c - knownTicketUnread));
        }
      }
    } catch {
      toast.error("Unable to open conversation");
    } finally {
      setLoadingThread(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) {
      void loadMyTickets();
    }
  }, [open, loadMyTickets]);

  // Listen to live support events (from SupportNotificationListener or notification clicks)
  useEffect(() => {
    const onLiveUnread = (e: Event) => {
      const detail = (e as CustomEvent<{ increment?: number }>).detail;
      const inc = typeof detail?.increment === "number" && detail.increment > 0 ? detail.increment : 1;
      setUnreadCount((c) => c + inc);
      if (open) {
        void loadMyTickets();
      }
    };
    const onOpenSupport = (e: Event) => {
      const detail = (e as CustomEvent<{ ticketId?: string }>).detail;
      setOpen(true);
      if (detail?.ticketId) {
        void openThread(detail.ticketId);
      } else {
        setView("list");
      }
    };
    window.addEventListener("ds:support-unread", onLiveUnread);
    window.addEventListener("ds:open-support", onOpenSupport);
    return () => {
      window.removeEventListener("ds:support-unread", onLiveUnread);
      window.removeEventListener("ds:open-support", onOpenSupport);
    };
  }, [open, loadMyTickets, openThread]);

  useEffect(() => {
    if (view === "thread" && activeTicket) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [view, activeTicket?.messages.length, activeTicket]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 4 || description.trim().length < 5) {
      toast.error("Please enter a short subject and message");
      return;
    }
    setCreating(true);
    try {
      const catCfg = CATEGORIES_CONFIG[category] || CATEGORIES_CONFIG.GENERAL;
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          subcategory: "",
          subject: subject.trim(),
          description: description.trim(),
          module: catCfg.module,
          priority: "MEDIUM",
        }),
      });
      const json = await res.json();
      if (!json.ok || !json.data?.ticket) {
        toast.error(json.error || "Could not create query");
        return;
      }
      setSubject("");
      setDescription("");
      await loadMyTickets();
      await openThread(json.data.ticket.id);
    } catch {
      toast.error("Network error");
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: replyText.trim(), isInternalNote: false }),
      });
      const json = await res.json();
      if (!json.ok || !json.data?.message) {
        toast.error(json.error || "Failed to send");
        return;
      }
      setReplyText("");
      setActiveTicket((prev) =>
        prev ? { ...prev, messages: [...prev.messages, json.data.message] } : prev
      );
      void loadMyTickets();
    } catch {
      toast.error("Network error");
    } finally {
      setSending(false);
    }
  };

  const handleReopen = async () => {
    if (!activeTicket) return;
    setReopening(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "OPEN", reopenReason: "Follow-up query reopened by user" }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error || "Could not reopen query");
        return;
      }
      await openThread(activeTicket.id);
      void loadMyTickets();
    } catch {
      toast.error("Network error");
    } finally {
      setReopening(false);
    }
  };

  const isClosed =
    activeTicket?.status === "RESOLVED" || activeTicket?.status === "CLOSED";

  // Hide on full /support page if visited directly
  if (pathname === "/support") return null;

  const renderedMessages: ThreadMessage[] =
    activeTicket?.messages && activeTicket.messages.length > 0
      ? activeTicket.messages
      : activeTicket?.description
        ? [
            {
              id: `${activeTicket.id}-desc`,
              senderId: activeTicket.userId,
              senderName: "You",
              senderRole: "STUDENT",
              message: activeTicket.description,
              createdAt: activeTicket.createdAt,
            },
          ]
        : [];

  return (
    <>
      {/* Floating Support Panel */}
      {open ? (
        <div
          role="dialog"
          aria-label="Help and Support"
          className="fixed left-3 right-3 bottom-[calc(env(safe-area-inset-bottom)+126px)] sm:left-auto sm:right-5 sm:bottom-20 z-[70] flex sm:w-[376px] max-h-[68dvh] sm:max-h-[540px] flex-col overflow-hidden rounded-[20px] border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-[var(--shadow-pop)]"
        >
          {/* Google 4-color top accent strip */}
          <div className="h-[3px] w-full shrink-0 brand-thread-bar" />

          {/* Clean Google Surface Header (High contrast in both Light & Dark mode) */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line-soft)] bg-[var(--surface-raised)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {view !== "list" ? (
                <button
                  type="button"
                  onClick={() => {
                    setView("list");
                    setActiveTicket(null);
                  }}
                  aria-label="Back to conversations"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : (
                <SupportBubbleIcon className="h-6 w-6 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="truncate text-[14.5px] font-semibold leading-tight text-[var(--text-strong)]">
                  {view === "thread" && activeTicket
                    ? activeTicket.subject
                    : view === "new"
                      ? "New query"
                      : "Help & Support"}
                </p>
                <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                  {view === "thread" && activeTicket ? (
                    <>
                      <span className="truncate font-mono text-[10.5px]">
                        {activeTicket.ticketNumber}
                      </span>
                      <span>·</span>
                      <span className="font-medium">
                        {STATUS_CONFIG[activeTicket.status as TicketStatus]?.label || activeTicket.status}
                      </span>
                    </>
                  ) : view === "new" ? (
                    <span>Ask mentors or admin team</span>
                  ) : (
                    <span className="truncate">
                      {pageTitle}
                      {unreadCount > 0 ? ` · ${unreadCount} unread` : ""}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close support"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* VIEW 1: Conversation List */}
          {view === "list" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-[var(--line-soft)] px-4 py-3">
                <button
                  type="button"
                  onClick={() => setView("new")}
                  style={{ color: "#ffffff" }}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1a73e8] px-4 py-2.5 text-[13px] font-medium shadow-sm hover:bg-[#1765cc] active:scale-[0.99] transition-all"
                >
                  <MessageSquarePlus className="h-4 w-4 shrink-0" />
                  <span>New conversation</span>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[var(--line-soft)]">
                {loadingList && !hasFetchedOnce ? (
                  <p className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                    Loading your queries…
                  </p>
                ) : tickets.length === 0 ? (
                  <p className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                    No queries yet. Tap New conversation above to ask the team.
                  </p>
                ) : (
                  tickets.map((t) => {
                    const lastMsg = t.messages?.[0];
                    const catLabel =
                      CATEGORIES_CONFIG[t.category as TicketCategory]?.label || t.category;
                    const stCfg = STATUS_CONFIG[t.status as TicketStatus];
                    const resolvedOrClosed = t.status === "RESOLVED" || t.status === "CLOSED";
                    const ticketUnread = t.unreadCount ?? 0;
                    const isMine = lastMsg?.senderId === userId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void openThread(t.id, ticketUnread)}
                        className={`w-full px-4 py-3 text-left transition-colors hover:bg-[var(--surface-sunken)] ${
                          ticketUnread > 0 ? "bg-[#e8f0fe]/60 dark:bg-[#1a73e8]/10" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-[13px] font-semibold text-[var(--text-strong)]">
                                {t.subject}
                              </p>
                              {ticketUnread > 0 ? (
                                <span
                                  style={{ color: "#ffffff" }}
                                  className="inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#ea4335] px-1.5 text-[10px] font-bold"
                                >
                                  {ticketUnread}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-[11px] text-[var(--text-faint)]">
                              {catLabel} · {t.ticketNumber}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                              resolvedOrClosed
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                : "bg-[#1a73e8]/12 text-[#1a73e8] dark:text-[#8ab4f8]"
                            }`}
                          >
                            {stCfg?.label || t.status}
                          </span>
                        </div>
                        {lastMsg ? (
                          <p
                            className={`mt-1 truncate text-[12px] ${
                              ticketUnread > 0
                                ? "font-medium text-[#1a73e8] dark:text-[#8ab4f8]"
                                : "text-[var(--text-muted)]"
                            }`}
                          >
                            {isMine ? "You: " : "Support: "}
                            {lastMsg.message}
                          </p>
                        ) : null}
                        <p className="mt-1 text-[10.5px] text-[var(--text-faint)] tabular-nums">
                          {formatShortStamp(t.updatedAt)}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* VIEW 2: New Query Form */}
          {view === "new" && (
            <form onSubmit={handleCreate} className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-[var(--text-muted)]">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TicketCategory)}
                  className="h-9 w-full rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 text-[12.5px] text-[var(--text-default)] focus:outline-none"
                >
                  {(Object.keys(CATEGORIES_CONFIG) as TicketCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {CATEGORIES_CONFIG[key].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-[var(--text-muted)]">
                  Topic / Subject
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={160}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short title (e.g. Check-in QR issue)"
                  className="h-9 w-full rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 text-[12.5px] text-[var(--text-default)] focus:outline-none"
                />
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-[11.5px] font-semibold text-[var(--text-muted)]">
                  Message
                </label>
                <textarea
                  required
                  minLength={5}
                  maxLength={4000}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe your query clearly…"
                  className="w-full rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-[12.5px] text-[var(--text-default)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={creating}
                style={{ color: "#ffffff" }}
                className="rounded-full bg-[#1a73e8] py-2.5 text-[13px] font-medium shadow-sm hover:bg-[#1765cc] disabled:opacity-60 transition-colors"
              >
                {creating ? "Sending…" : "Start conversation"}
              </button>
            </form>
          )}

          {/* VIEW 3: Thread Conversation */}
          {view === "thread" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-2.5 overflow-y-auto bg-[var(--surface-sunken)]/70 p-3.5">
                {loadingThread || !activeTicket ? (
                  <p className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                    Loading conversation…
                  </p>
                ) : (
                  <>
                    {renderedMessages.map((m) => {
                      const isMe = m.senderId === userId;
                      return (
                        <div key={m.id} className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}>
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[12.5px] shadow-xs ${
                              isMe
                                ? "rounded-br-sm bg-[#1a73e8]"
                                : "rounded-bl-sm border border-[var(--line-default)] bg-[var(--surface-raised)]"
                            }`}
                          >
                            {!isMe ? (
                              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#1a73e8] dark:text-[#8ab4f8]">
                                {m.senderName || "Support"}
                              </p>
                            ) : null}
                            <p
                              style={isMe ? { color: "#ffffff" } : undefined}
                              className={`whitespace-pre-wrap break-words leading-relaxed ${
                                isMe ? "!text-white" : "text-[var(--text-default)]"
                              }`}
                            >
                              {m.message}
                            </p>
                            <p
                              style={isMe ? { color: "rgba(255,255,255,0.78)" } : undefined}
                              className={`mt-1 text-right text-[10px] tabular-nums ${
                                isMe ? "!text-white/80" : "text-[var(--text-faint)]"
                              }`}
                            >
                              {formatTimeOnly(m.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={threadEndRef} />
                  </>
                )}
              </div>

              {isClosed ? (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--line-soft)] bg-[var(--surface-raised)] px-3.5 py-2.5">
                  <span className="text-[12px] text-[var(--text-muted)]">
                    Marked as {STATUS_CONFIG[activeTicket?.status as TicketStatus]?.label || "Resolved"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleReopen()}
                    disabled={reopening}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-strong)] hover:bg-[var(--surface-inset)] disabled:opacity-60 transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{reopening ? "Reopening…" : "Reopen & reply"}</span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendReply}
                  className="flex items-center gap-2 border-t border-[var(--line-soft)] bg-[var(--surface-raised)] p-2.5"
                >
                  <input
                    type="text"
                    disabled={sending}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply…"
                    className="h-9 min-w-0 flex-1 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 text-[12.5px] text-[var(--text-default)] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    aria-label="Send message"
                    style={{ color: "#ffffff" }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1a73e8] hover:bg-[#1765cc] disabled:opacity-45 transition-colors"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* Floating Corner Support Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close Help and Support" : "Open Help and Support"}
        title="Help & Support"
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] left-3.5 md:left-auto md:bottom-5 md:right-5 z-[70] flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border border-[var(--line-default)] bg-white dark:bg-[#1e293b] shadow-[0_6px_18px_rgba(0,0,0,0.18)] hover:scale-105 active:scale-95 transition-transform"
      >
        {open ? (
          <X className="h-5 w-5 text-[var(--text-strong)]" />
        ) : (
          <SupportBubbleIcon className="h-7 w-7 sm:h-8 sm:w-8" />
        )}
        {unreadCount > 0 ? (
          <span
            style={{ color: "#ffffff" }}
            aria-label={`${unreadCount} unread support replies`}
            className="absolute -top-1.5 -right-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#ea4335] px-1.5 text-[10.5px] font-bold shadow ring-2 ring-[var(--surface-page)]"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>
    </>
  );
}
