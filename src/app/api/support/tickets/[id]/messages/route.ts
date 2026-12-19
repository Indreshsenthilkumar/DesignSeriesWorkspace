import { after } from "next/server";
import { z } from "zod";
import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdminLike } from "@/lib/permissions";
import { sendUserPush } from "@/lib/push";

const createMessageSchema = z.object({
  message: z.string().trim().min(1, "Message cannot be empty").max(4000),
  isInternalNote: z.boolean().default(false),
});

const updateMessageSchema = z.object({
  messageId: z.string().trim().min(1, "Message ID is required"),
  message: z.string().trim().min(1, "Message cannot be empty").max(4000),
});

export const POST = handler(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireApiUser();
  const { id: ticketId } = await params;
  const body = await request.json();
  const data = createMessageSchema.parse(body);

  const isStaff = isAdminLike(user) || user.role === "MENTOR" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" || user.role === "STUDENT_ADMIN";

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
  });

  if (!ticket) {
    return fail("Support ticket not found", 404);
  }

  // Access check
  if (!isStaff && ticket.userId !== user.id) {
    return fail("Unauthorized", 403);
  }

  // Enforce: Ticket owners (including STUDENT_ADMIN/MENTOR writing on their own ticket) cannot create internal notes
  const actingAsStaff = isStaff && ticket.userId !== user.id;
  const isInternalNote = actingAsStaff ? data.isInternalNote : false;

  const message = await prisma.ticketMessage.create({
    data: {
      ticketId,
      senderId: user.id,
      senderName: user.name,
      senderRole: user.role,
      message: data.message,
      isInternalNote,
    },
  });

  // Ticket updates on message
  const ticketUpdates: any = {
    updatedAt: new Date(),
  };

  if (actingAsStaff) {
    // Record first response time if this is the first staff response
    if (!ticket.firstResponseAt && !isInternalNote) {
      ticketUpdates.firstResponseAt = new Date();
    }

    // If staff sent a public response, move status to WAITING_STUDENT or IN_PROGRESS
    if (!isInternalNote) {
      if (ticket.status === "NEW" || ticket.status === "OPEN" || ticket.status === "ASSIGNED") {
        ticketUpdates.status = "IN_PROGRESS";
      }
    }
  } else {
    // Student replied: if it was WAITING_STUDENT, move back to IN_PROGRESS
    if (ticket.status === "WAITING_STUDENT") {
      ticketUpdates.status = "IN_PROGRESS";
    }
  }

  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: ticketUpdates,
  });

  // Auto-mark previous incoming unread messages as read upon sending a reply
  await prisma.ticketMessage.updateMany({
    where: {
      ticketId,
      senderId: { not: user.id },
      readAt: null,
    },
    data: { readAt: new Date() },
  });

  // Activity log
  await prisma.ticketActivity.create({
    data: {
      ticketId,
      actorId: user.id,
      actorName: user.name,
      action: isInternalNote ? "NOTE_ADDED" : "MESSAGE_SENT",
      meta: isInternalNote ? "Internal staff note added" : `Message sent by ${user.name}`,
    },
  });

  // Only notify the ticket owner student when admin/staff sends a public reply.
  // Never notify admins when students send tickets or messages.
  if (actingAsStaff && !isInternalNote) {
    const preview = data.message.trim().slice(0, 120);
    after(async () => {
      await sendUserPush({
        userId: ticket.userId,
        title: `Support Reply · ${ticket.ticketNumber}`,
        body: preview,
        tag: `support-reply-${message.id}`,
        url: `/support?ticket=${encodeURIComponent(ticketId)}`,
      }).catch(() => {});
    });
  }

  return ok({ message });
});

export const PATCH = handler(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireApiUser();
  const { id: ticketId } = await params;
  const body = await request.json();
  const data = updateMessageSchema.parse(body);

  const isStaff = isAdminLike(user) || user.role === "MENTOR" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" || user.role === "STUDENT_ADMIN";
  if (!isStaff) {
    return fail("Unauthorized", 403);
  }

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: { id: true, userId: true },
  });
  if (!ticket) {
    return fail("Support ticket not found", 404);
  }
  if (ticket.userId === user.id) {
    return fail("Unauthorized", 403);
  }

  const existing = await prisma.ticketMessage.findFirst({
    where: { id: data.messageId, ticketId },
    select: { id: true, senderId: true },
  });
  if (!existing) {
    return fail("Message not found", 404);
  }
  if (existing.senderId === ticket.userId) {
    return fail("Only staff messages can be edited", 403);
  }

  // Update text silently without marking isEdited so no edited badge/indicator is exposed to students.
  const updated = await prisma.ticketMessage.update({
    where: { id: existing.id },
    data: { message: data.message },
  });

  return ok({ message: updated });
});
