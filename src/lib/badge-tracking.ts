import { cache } from "react";
import { prisma } from "./prisma";

export type TrackedSection =
  | "tasks"
  | "leaves"
  | "worklog"
  | "passes"
  | "console_leaves"
  | "console_tasks"
  | "console_worklogs"
  | "console_passes"
  | "announcements"
  | "support"
  | "console_support";

/**
 * Marks that a user has opened/read a specific section right now.
 * Non-blocking and catches errors so navigation is never interrupted.
 */
export async function markSectionViewed(userId: string, section: TrackedSection) {
  try {
    const delegate = (prisma as any)?.userSectionView;
    if (!delegate?.upsert) return;

    await delegate.upsert({
      where: {
        userId_section: {
          userId,
          section,
        },
      },
      update: {
        viewedAt: new Date(),
      },
      create: {
        userId,
        section,
        viewedAt: new Date(),
      },
    });
  } catch (err) {
    console.error(`[badge-tracking] Failed to mark section viewed for ${userId}:${section}`, err);
  }
}

/**
 * Returns a dictionary of section -> last viewed DateTime for the given user.
 */
export async function getSectionViewTimes(userId: string): Promise<Record<string, Date>> {
  try {
    const delegate = (prisma as any)?.userSectionView;
    if (!delegate?.findMany) return {};

    const views = await delegate.findMany({
      where: { userId },
      select: { section: true, viewedAt: true },
    });

    const result: Record<string, Date> = {};
    for (const v of views) {
      result[v.section] = v.viewedAt;
    }
    return result;
  } catch (err) {
    console.error(`[badge-tracking] Failed to get section view times for ${userId}`, err);
    return {};
  }
}

export type PortalBadgeSnapshot = {
  unreadTasks: number;
  unreadMyLeaves: number;
  flaggedWorklogs: number;
  unreadMyPasses: number;
  flaggedLinkedinPosts: number;
  unreadSupportMessages: number;
  openStudentTicketCount: number;
  consoleLeavesThreshold: Date;
  consoleTasksThreshold: Date;
  consoleWorklogsThreshold: Date;
  consolePassesThreshold: Date;
};

/**
 * Computes all user-scoped portal sidebar badge counts and staff console section
 * thresholds in a single SQL roundtrip, memoized per request via React cache().
 */
export const getPortalBadgeSnapshot = cache(
  async (userId: string, defaultThresholdMs: number): Promise<PortalBadgeSnapshot> => {
    const fallback = new Date(defaultThresholdMs);
    try {
      const rows = await prisma.$queryRaw<
        Array<{
          unread_tasks: number;
          unread_my_leaves: number;
          flagged_worklogs: number;
          unread_my_passes: number;
          flagged_linkedin_posts: number;
          unread_support_messages: number;
          open_student_ticket_count: number;
          console_leaves_viewed: Date | null;
          console_tasks_viewed: Date | null;
          console_worklogs_viewed: Date | null;
          console_passes_viewed: Date | null;
        }>
      >`
        WITH vt AS (
          SELECT section, "viewedAt"
          FROM "UserSectionView"
          WHERE "userId" = ${userId}
        ),
        th AS (
          SELECT
            COALESCE((SELECT MAX("viewedAt") FROM vt WHERE section = 'tasks'), ${fallback}) AS tasks_th,
            COALESCE((SELECT MAX("viewedAt") FROM vt WHERE section = 'leaves'), ${fallback}) AS leaves_th,
            COALESCE((SELECT MAX("viewedAt") FROM vt WHERE section = 'worklog'), ${fallback}) AS worklog_th,
            COALESCE((SELECT MAX("viewedAt") FROM vt WHERE section = 'passes'), ${fallback}) AS passes_th,
            (SELECT MAX("viewedAt") FROM vt WHERE section = 'console_leaves') AS console_leaves_viewed,
            (SELECT MAX("viewedAt") FROM vt WHERE section = 'console_tasks') AS console_tasks_viewed,
            (SELECT MAX("viewedAt") FROM vt WHERE section = 'console_worklogs') AS console_worklogs_viewed,
            (SELECT MAX("viewedAt") FROM vt WHERE section = 'console_passes') AS console_passes_viewed
        )
        SELECT
          (SELECT COUNT(*)::int FROM "Task" t, th WHERE t."assigneeId" = ${userId} AND t.status IN ('TODO', 'IN_PROGRESS', 'BLOCKED') AND t."createdAt" > th.tasks_th) AS unread_tasks,
          (SELECT COUNT(*)::int FROM "LeaveRequest" l, th WHERE l."userId" = ${userId} AND l.status IN ('APPROVED', 'REJECTED') AND l."reviewedAt" > th.leaves_th) AS unread_my_leaves,
          (SELECT COUNT(*)::int FROM "Worklog" w, th WHERE w."userId" = ${userId} AND w.status = 'FLAGGED' AND w."updatedAt" > th.worklog_th) AS flagged_worklogs,
          (SELECT COUNT(*)::int FROM "PersonalizedSkill" p, th WHERE p."userId" = ${userId} AND p.status IN ('APPROVED', 'REJECTED') AND p."updatedAt" > th.passes_th) AS unread_my_passes,
          (SELECT COUNT(*)::int FROM "LinkedinPost" lp WHERE lp."userId" = ${userId} AND lp.verified = false AND lp."reviewStatus" = 'FLAGGED') AS flagged_linkedin_posts,
          (SELECT COUNT(*)::int FROM "TicketMessage" tm INNER JOIN "SupportTicket" st ON st.id = tm."ticketId" WHERE st."userId" = ${userId} AND tm."senderId" <> ${userId} AND tm."isInternalNote" = false AND tm."readAt" IS NULL) AS unread_support_messages,
          (SELECT COUNT(*)::int FROM "SupportTicket" st WHERE st."userId" = ${userId} AND st.status NOT IN ('RESOLVED', 'CLOSED')) AS open_student_ticket_count,
          th.console_leaves_viewed,
          th.console_tasks_viewed,
          th.console_worklogs_viewed,
          th.console_passes_viewed
        FROM th
      `;

      const r = rows[0];
      return {
        unreadTasks: Number(r?.unread_tasks ?? 0),
        unreadMyLeaves: Number(r?.unread_my_leaves ?? 0),
        flaggedWorklogs: Number(r?.flagged_worklogs ?? 0),
        unreadMyPasses: Number(r?.unread_my_passes ?? 0),
        flaggedLinkedinPosts: Number(r?.flagged_linkedin_posts ?? 0),
        unreadSupportMessages: Number(r?.unread_support_messages ?? 0),
        openStudentTicketCount: Number(r?.open_student_ticket_count ?? 0),
        consoleLeavesThreshold: r?.console_leaves_viewed ? new Date(r.console_leaves_viewed) : fallback,
        consoleTasksThreshold: r?.console_tasks_viewed ? new Date(r.console_tasks_viewed) : fallback,
        consoleWorklogsThreshold: r?.console_worklogs_viewed ? new Date(r.console_worklogs_viewed) : fallback,
        consolePassesThreshold: r?.console_passes_viewed ? new Date(r.console_passes_viewed) : fallback,
      };
    } catch (err) {
      console.error(`[badge-tracking] Failed badge snapshot for ${userId}`, err);
      return {
        unreadTasks: 0,
        unreadMyLeaves: 0,
        flaggedWorklogs: 0,
        unreadMyPasses: 0,
        flaggedLinkedinPosts: 0,
        unreadSupportMessages: 0,
        openStudentTicketCount: 0,
        consoleLeavesThreshold: fallback,
        consoleTasksThreshold: fallback,
        consoleWorklogsThreshold: fallback,
        consolePassesThreshold: fallback,
      };
    }
  }
);
