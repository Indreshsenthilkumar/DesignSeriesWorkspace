import { AppShell } from "@/components/shell/AppShell";
import { requireUser } from "@/lib/auth";
import { consoleNavFor, studentNavFor } from "@/lib/nav";
import type { PermissionSubject } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { unreadNotificationCount } from "@/lib/queries";
import { toDayKey } from "@/lib/dates";
import { can, isAdminLike } from "@/lib/permissions";
import { matchesMentor } from "@/lib/leaves";
import { getPortalBadgeSnapshot } from "@/lib/badge-tracking";

/**
 * The authenticated shell. Everything under (portal) is guarded here, so no
 * page below has to repeat the session check.
 *
 * Badge counts reflect real unread/new actionable items for each user.
 * Once a user reads or visits a section, its badge is cleared ("if user read apdi naa katakudatu").
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const subject = user as PermissionSubject;

  const consoleNav = consoleNavFor(subject);
  const studentNav = studentNavFor(user.portalNavDisabled);

  const isGlobalAdmin = isAdminLike(subject);
  const defaultThreshold = user.lastLoginAt ? new Date(user.lastLoginAt) : user.createdAt;
  const canLeaves = can(subject, "permLeaveRequests");
  const canTasks = can(subject, "permMentorTasks");
  const canWorklogs = can(subject, "permWorklogs");
  const canPasses = can(subject, "permActivityApproval");
  const canExtensions = can(subject, "permExtensionRequest");
  const canSupportConsole = isGlobalAdmin || can(subject, "permUserManagement");
  const canQuickCheckInQr =
    ["SUPER_ADMIN", "ADMIN", "MENTOR", "STUDENT_ADMIN"].includes(user.role) &&
    can(subject, "permCheckIn") &&
    consoleNav.some((item) => item.href === "/console/checkin");

  const [unreadAnnouncements, snapshot] = await Promise.all([
    unreadNotificationCount(user),
    getPortalBadgeSnapshot(user.id, defaultThreshold.getTime()),
  ]);

  const {
    unreadTasks,
    unreadMyLeaves,
    flaggedWorklogs,
    unreadMyPasses,
    flaggedLinkedinPosts,
    unreadSupportMessages,
    openStudentTicketCount,
    consoleLeavesThreshold,
    consoleTasksThreshold,
    consoleWorklogsThreshold,
    consolePassesThreshold,
  } = snapshot;

  const [
    pendingLeaves,
    pendingConsoleTasks,
    pendingConsoleWorklogs,
    pendingConsolePasses,
    pendingConsoleExtensions,
    unassignedSupportTickets,
  ] = await Promise.all([
    canLeaves
      ? isGlobalAdmin
        ? prisma.leaveRequest.count({
            where: {
              status: "PENDING",
              createdAt: { gt: consoleLeavesThreshold },
            },
          })
        : prisma.leaveRequest
            .findMany({
              where: {
                status: "PENDING",
                createdAt: { gt: consoleLeavesThreshold },
              },
              orderBy: { createdAt: "desc" },
              take: 250,
              select: { user: { select: { mentorName: true } } },
            })
            .then((list) => list.filter((l) => matchesMentor(l.user?.mentorName, user.name)).length)
      : Promise.resolve(0),
    canTasks
      ? prisma.task.count({
          where: {
            status: "SUBMITTED",
            updatedAt: { gt: consoleTasksThreshold },
          },
        })
      : Promise.resolve(0),
    canWorklogs
      ? prisma.worklog.count({
          where: {
            status: "SUBMITTED",
            createdAt: { gt: consoleWorklogsThreshold },
          },
        })
      : Promise.resolve(0),
    canPasses
      ? prisma.activityPass.count({
          where: {
            status: "PENDING",
            createdAt: { gt: consolePassesThreshold },
          },
        })
      : Promise.resolve(0),
    canExtensions
      ? prisma.extensionRequest.count({
          where: { status: "PENDING" },
        })
      : Promise.resolve(0),
    canSupportConsole
      ? prisma.supportTicket.count({
          where: {
            assignedToId: null,
            status: { in: ["NEW", "OPEN"] },
          },
        })
      : Promise.resolve(0),
  ]);

  const badges: Record<string, number> = {
    "/announcements": unreadAnnouncements,
    "/leaves": unreadMyLeaves,
    "/worklog": flaggedWorklogs + unreadTasks,
    "/personalized-skill": unreadMyPasses,
    "/linkedin": flaggedLinkedinPosts,
    "/support": unreadSupportMessages,
    "/console/leaves": pendingLeaves,
    "/console/tasks": pendingConsoleTasks,
    "/console/worklogs": pendingConsoleWorklogs,
    "/console/personalized-skills": pendingConsolePasses,
    "/console/extensions": pendingConsoleExtensions,
    "/console/support": unassignedSupportTickets,
  };

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        rollNo: user.rollNo,
        role: user.role,
        domain: user.domain,
        year: user.year,
        rewardPoints: user.rewardPoints,
        mustChangePassword: user.mustChangePassword,
        portalNavDisabled: user.portalNavDisabled,
      }}
      studentNav={studentNav}
      consoleNav={consoleNav}
      badges={badges}
      today={toDayKey()}
      hasOpenSupportTickets={openStudentTicketCount > 0}
      canQuickCheckInQr={canQuickCheckInQr}
    >
      {children}
    </AppShell>
  );
}
