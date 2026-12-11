import { z } from "zod";
import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdminLike } from "@/lib/permissions";
import { PRIORITY_CONFIG, type TicketPriority } from "@/lib/support";

const createTicketSchema = z.object({
  category: z.string().min(1, "Category is required"),
  subcategory: z.string().default(""),
  subject: z.string().trim().min(4, "Subject must be at least 4 characters").max(160),
  description: z.string().trim().min(5, "Please provide a detailed description (at least 5 characters)").max(4000),
  module: z.string().default("GENERAL"),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
});

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { searchParams } = new URL(request.url);

  const status = searchParams.get("status") || "ALL";
  const category = searchParams.get("category") || "ALL";
  const priority = searchParams.get("priority") || "ALL";
  const query = (searchParams.get("q") || "").trim().toLowerCase();
  const assigned = searchParams.get("assigned") || "ALL"; // ALL | ME | UNASSIGNED
  const mine = searchParams.get("mine") === "1";

  const isStaff = isAdminLike(user) || user.role === "MENTOR" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" || user.role === "STUDENT_ADMIN";

  // Filter conditions
  const where: any = {};

  if (!isStaff || mine) {
    // Regular students (or staff viewing their own floating-widget queries) only see their own tickets
    where.userId = user.id;
  } else {
    // Admin filtering
    if (assigned === "ME") {
      where.assignedToId = user.id;
    } else if (assigned === "UNASSIGNED") {
      where.assignedToId = null;
    }
  }

  if (status !== "ALL") {
    if (status === "OVERDUE") {
      where.slaDueAt = { lt: new Date() };
      where.status = { notIn: ["RESOLVED", "CLOSED"] };
    } else {
      where.status = status;
    }
  }

  if (category !== "ALL") {
    where.category = category;
  }

  if (priority !== "ALL") {
    where.priority = priority;
  }

  if (query) {
    where.OR = [
      { ticketNumber: { contains: query, mode: "insensitive" } },
      { subject: { contains: query, mode: "insensitive" } },
      { name: { contains: query, mode: "insensitive" } },
      { rollNo: { contains: query, mode: "insensitive" } },
    ];
  }

  const ownerScoped = !isStaff || mine;

  const [tickets, stats] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
      include: {
        assignedTo: { select: { id: true, name: true, role: true } },
        _count: { select: { messages: true } },
        messages: {
          ...(ownerScoped ? { where: { isInternalNote: false } } : {}),
          take: 1,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            senderId: true,
            message: true,
            senderName: true,
            senderRole: true,
            createdAt: true,
            isInternalNote: true,
          },
        },
      },
      take: 100,
    }),
    (isStaff && !mine
      ? prisma.$queryRaw<
          Array<{
            total: number;
            newCount: number;
            inProgress: number;
            waitingStudent: number;
            resolved: number;
            closed: number;
            overdue: number;
            unassigned: number;
          }>
        >`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'NEW')::int AS "newCount",
            COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS "inProgress",
            COUNT(*) FILTER (WHERE status = 'WAITING_STUDENT')::int AS "waitingStudent",
            COUNT(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved,
            COUNT(*) FILTER (WHERE status = 'CLOSED')::int AS closed,
            COUNT(*) FILTER (WHERE status NOT IN ('RESOLVED', 'CLOSED') AND "slaDueAt" < NOW())::int AS overdue,
            COUNT(*) FILTER (WHERE "assignedToId" IS NULL AND status NOT IN ('RESOLVED', 'CLOSED'))::int AS unassigned
          FROM "SupportTicket"
        `
      : prisma.$queryRaw<
          Array<{
            total: number;
            newCount: number;
            inProgress: number;
            waitingStudent: number;
            resolved: number;
            closed: number;
            overdue: number;
            unassigned: number;
          }>
        >`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'NEW')::int AS "newCount",
            COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS "inProgress",
            COUNT(*) FILTER (WHERE status = 'WAITING_STUDENT')::int AS "waitingStudent",
            COUNT(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved,
            COUNT(*) FILTER (WHERE status = 'CLOSED')::int AS closed,
            COUNT(*) FILTER (WHERE status NOT IN ('RESOLVED', 'CLOSED') AND "slaDueAt" < NOW())::int AS overdue,
            0::int AS unassigned
          FROM "SupportTicket"
          WHERE "userId" = ${user.id}
        `),
  ]);

  let unreadTotal = 0;
  const unreadByTicket = new Map<string, number>();
  if (ownerScoped && tickets.length > 0) {
    const unreadRows = await prisma.ticketMessage.groupBy({
      by: ["ticketId"],
      where: {
        ticketId: { in: tickets.map((t) => t.id) },
        senderId: { not: user.id },
        isInternalNote: false,
        readAt: null,
      },
      _count: { id: true },
    });
    for (const row of unreadRows) {
      const cnt = Number(row._count.id ?? 0);
      unreadByTicket.set(row.ticketId, cnt);
      unreadTotal += cnt;
    }
  }

  const enrichedTickets = tickets.map((t) => ({
    ...t,
    assignedTo: ownerScoped ? null : t.assignedTo,
    messages: ownerScoped
      ? t.messages.map((m) =>
          m.senderId === user.id ? m : { ...m, senderName: "Support", senderRole: "STAFF" }
        )
      : t.messages,
    unreadCount: unreadByTicket.get(t.id) ?? 0,
  }));

  const {
    total = 0,
    newCount = 0,
    inProgress = 0,
    waitingStudent = 0,
    resolved = 0,
    closed = 0,
    overdue = 0,
    unassigned = 0,
  } = stats[0] ?? {};

  return ok({
    tickets: enrichedTickets,
    unreadTotal,
    stats: {
      total,
      newCount,
      inProgress,
      waitingStudent,
      resolved,
      closed,
      overdue,
      unassigned,
    },
    isStaff,
  });
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const body = await request.json();
  const data = createTicketSchema.parse(body);

  // Generate unique sequential ticket number e.g. TKT-2026-0042 without collisions
  const year = new Date().getFullYear();
  const prefix = `TKT-${year}-`;
  const existingTickets = await prisma.supportTicket.findMany({
    where: { ticketNumber: { startsWith: prefix } },
    select: { ticketNumber: true },
  });

  let maxSeq = 0;
  for (const t of existingTickets) {
    const numPart = t.ticketNumber.replace(prefix, "");
    const parsed = parseInt(numPart, 10);
    if (!isNaN(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }

  let nextSeq = maxSeq + 1;
  let ticketNumber = `${prefix}${String(nextSeq).padStart(4, "0")}`;
  while (await prisma.supportTicket.findUnique({ where: { ticketNumber } })) {
    nextSeq++;
    ticketNumber = `${prefix}${String(nextSeq).padStart(4, "0")}`;
  }

  // Calculate SLA deadline
  const priorityConfig = PRIORITY_CONFIG[data.priority as TicketPriority] || PRIORITY_CONFIG.MEDIUM;
  const slaDueAt = new Date(Date.now() + priorityConfig.resolveHours * 60 * 60 * 1000);

  const ticket = await prisma.supportTicket.create({
    data: {
      ticketNumber,
      userId: user.id,
      name: user.name,
      rollNo: user.rollNo || "",
      email: user.email || "",
      department: user.department || "",
      year: user.year || "",
      category: data.category,
      subcategory: data.subcategory,
      subject: data.subject,
      description: data.description,
      module: data.module,
      priority: data.priority,
      status: "NEW",
      slaDueAt,
      // Create initial conversation message containing description
      messages: {
        create: {
          senderId: user.id,
          senderName: user.name,
          senderRole: user.role,
          message: data.description,
          isInternalNote: false,
        },
      },
      // Create initial audit activity
      activities: {
        create: {
          actorId: user.id,
          actorName: user.name,
          action: "CREATED",
          fromStatus: null,
          toStatus: "NEW",
          meta: `Ticket created with ${data.priority} priority under ${data.category}`,
        },
      },
    },
    include: {
      messages: true,
    },
  });

  return ok({ ticket });
});
