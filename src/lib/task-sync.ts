import "server-only";

import { toDayKey } from "./dates";
import { prisma } from "./prisma";

/**
 * Transitions tasks whose deadline (`dueDate`) has passed without submission
 * (`SUBMITTED`) or completion (`DONE`) into `OVERDUE`.
 */
export async function syncOverdueTasks(assigneeId?: string): Promise<void> {
  const today = toDayKey();
  await prisma.task.updateMany({
    where: {
      ...(assigneeId ? { assigneeId } : {}),
      dueDate: { not: null, lt: today },
      status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] },
    },
    data: { status: "OVERDUE" },
  });
}
