"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, MessageSquarePlus, Send, X } from "lucide-react";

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
  messages: Array<{
    id: string;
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
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="dsSupportGrad" x1="8" y1="22" x2="50" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1a73e8" />
          <stop offset="35%" stopColor="#34a853" />
          <stop offset="68%" stopColor="#fbbc04" />
          <stop offset="100%" stopColor="#ea4335" />
        </linearGradient>
        <linearGradient id="dsSparkGrad" x1="42" y1="8" x2="58" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fbbc04" />
          <stop offset="100%" stopColor="#ea4335" />
        </linearGradient>
      </defs>
      {/* Top-right accent sparks matching user icon */}
      <rect x="44" y="8" width="5.5" height="12" rx="2.75" transform="rotate(22 44 8)" fill="url(#dsSparkGrad)" />
      <rect x="49.5" y="18.5" width="12" height="5.5" rx="2.75" transform="rotate(-18 49.5 18.5)" fill="url(#dsSparkGrad)" />
      {/* Speech bubble */}
      <path
        d="M31 15C19.4 15 10 23.7 10 34.5C10 39.4 11.9 43.9 15.1 47.3L12.6 54.4C12.2 55.6 13.4 56.7 14.6 56.2L22.3 52.8C25 53.6 27.9 54 31 54C42.6 54 52 45.3 52 34.5C52 23.7 42.6 15 31 15Z"
        fill="url(#dsSupportGrad)"
      />
      {/* Centered question mark */}
      <path
        d="M25.6 28.4C25.9 24.9 28.6 22.8 32 22.8C35.6 22.8 38.2 25 38.2 28.1C38.2 30.4 37 31.8 34.7 33.1C32.9 34.1 32.3 34.9 32.3 36.8V37.6H28.3V36.4C28.3 33.4 29.4 31.9 31.8 30.5C33.4 29.6 34.1 29 34.1 27.9C34.1 26.8 33.2 26.1 31.9 26.1C30.4 26.1 29.5 27 29.4 28.5L25.6 28.4ZM28.1 41.2C28.1 39.8 29.2 38.8 30.6 38.8C32 38.8 33.1 39.8 33.1 41.2C33.1 42.6 32 43.6 30.6 43.6C29.2 43.6 28.1 42.6 28.1 41.2Z"
        fill="#ffffff"
      />
    </svg>
  );
}

function formatShortStamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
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
  const [loadingList, setLoadingList] = useState(false);
  const [activeTicket, setActiveTicket] = useState<TicketDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);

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
      }
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadMyTickets();
    }
  }, [open, loadMyTickets]);

  const openThread = async (ticketId: string) => {
    setView("thread");
    setLoadingThread(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.ok && json.data?.ticket) {
        setActiveTicket(json.data.ticket);
        // Opening ticket marks incoming admin replies read
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch {
      toast.error("Unable to open conversation");
    } finally {
      setLoadingThread(false);
    }
  };

  useEffect(() => {
    if (view === "thread" && activeTicket) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [view, activeTicket?.messages.length, activeTicket]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 4 || description.trim().length < 5) {
      toast.error("Please enter a short title and question details");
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

  const isClosed =
    activeTicket?.status === "RESOLVED" || activeTicket?.status === "CLOSED";

  // Hide on full /support page if visited directly
  if (pathname === "/support") return null;

  return (
    <>
      {/* Floating Support Panel */}
      {open ? (
        <div
          role="dialog"
          aria-label="Help and Support"
          className="fixed left-3 right-3 bottom-[calc(env(safe-area-inset-bottom)+130px)] sm:left-auto sm:right-5 sm:bottom-20 z-[70] flex sm:w-[360px] max-h-[66dvh] sm:max-h-[520px] flex-col overflow-hidden rounded-[20px] border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-2xl"
        >
          {/* Google Blue Header */}
          <div className="flex items-center justify-between gap-2 bg-[#1a73e8] px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              {view !== "list" ? (
                <button
                  type="button"
                  onClick={() => {
                    setView("list");
                    setActiveTicket(null);
                  }}
                  aria-label="Back to conversations"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : null}
              <div className="min-w-0">
                <p className="truncate text-[14.5px] font-semibold leading-tight">
                  {view === "thread" && activeTicket
                    ? activeTicket.subject
                    : view === "new"
                      ? "New Query"
                      : "Support"}
                </p>
                <p className="truncate text-[11.5px] text-white/80">
                  {view === "thread" && activeTicket
                    ? STATUS_CONFIG[activeTicket.status as TicketStatus]?.label || activeTicket.status
                    : pageTitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close support"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* VIEW 1: Conversation List */}
          {view === "list" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-[var(--line-soft)] p-3">
                <button
                  type="button"
                  onClick={() => setView("new")}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1a73e8] px-4 py-2.5 text-[13px] font-medium text-white shadow-sm hover:bg-[#1765cc] transition-colors"
                >
                  <MessageSquarePlus className="h-4 w-4" />
                  <span>New conversation</span>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[var(--line-soft)]">
                {loadingList && tickets.length === 0 ? (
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
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void openThread(t.id)}
                        className="w-full px-4 py-3 text-left hover:bg-[var(--surface-sunken)] transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[var(--text-strong)]">
                              {t.subject}
                            </p>
                            <p className="truncate text-[11px] text-[var(--text-faint)]">
                              {catLabel}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                              resolvedOrClosed
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-[#1a73e8]/12 text-[#1a73e8]"
                            }`}
                          >
                            {stCfg?.label || t.status}
                          </span>
                        </div>
                        {lastMsg ? (
                          <p className="mt-1 truncate text-[12px] text-[#1a73e8]">
                            {lastMsg.senderRole === "STUDENT" ? "You: " : "Support: "}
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
                  placeholder="Describe your query clearly..."
                  className="w-full rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-[12.5px] text-[var(--text-default)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={creating}
                className="rounded-full bg-[#1a73e8] py-2.5 text-[13px] font-medium text-white shadow-sm hover:bg-[#1765cc] disabled:opacity-60"
              >
                {creating ? "Sending…" : "Start conversation"}
              </button>
            </form>
          )}

          {/* VIEW 3: Thread Conversation */}
          {view === "thread" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-2.5 overflow-y-auto bg-[var(--surface-sunken)]/50 p-3.5">
                {loadingThread || !activeTicket ? (
                  <p className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                    Loading conversation…
                  </p>
                ) : (
                  <>
                    {/* Initial description bubble */}
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#1a73e8] px-3.5 py-2.5 text-[12.5px] text-white shadow-sm">
                        <p className="whitespace-pre-wrap leading-relaxed">{activeTicket.description}</p>
                      </div>
                    </div>
                    {activeTicket.messages.map((m) => {
                      const isMe = m.senderId === userId;
                      return (
                        <div key={m.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[12.5px] shadow-sm ${
                              isMe
                                ? "rounded-br-sm bg-[#1a73e8] text-white"
                                : "rounded-bl-sm border border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-default)]"
                            }`}
                          >
                            {!isMe ? (
                              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                                Support
                              </p>
                            ) : null}
                            <p className="whitespace-pre-wrap leading-relaxed">{m.message}</p>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={threadEndRef} />
                  </>
                )}
              </div>

              <form
                onSubmit={handleSendReply}
                className="flex items-center gap-2 border-t border-[var(--line-soft)] bg-[var(--surface-raised)] p-2.5"
              >
                <input
                  type="text"
                  disabled={Boolean(isClosed) || sending}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={isClosed ? "Conversation resolved" : "Write a reply…"}
                  className="h-9 min-w-0 flex-1 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 text-[12.5px] text-[var(--text-default)] focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={Boolean(isClosed) || sending || !replyText.trim()}
                  aria-label="Send message"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1a73e8] text-white disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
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
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] left-3.5 md:left-auto md:bottom-5 md:right-5 z-[70] flex h-12 w-12 items-center justify-center rounded-full border border-[var(--line-default)] bg-white dark:bg-[#1e293b] shadow-[0_6px_18px_rgba(0,0,0,0.18)] hover:scale-105 active:scale-95 transition-transform"
      >
        {open ? (
          <X className="h-5 w-5 text-[#1a73e8]" />
        ) : (
          <SupportBubbleIcon className="h-8 w-8" />
        )}
        {unreadCount > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#ea4335] px-1 text-[10.5px] font-bold text-white shadow">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>
    </>
  );
}
