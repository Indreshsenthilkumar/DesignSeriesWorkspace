import { fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { calculateUserRewardScore, ensureDefaultPolicyAndRules } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const EXPORT_SYNC_BATCH_SIZE = 15;
const EXPORT_SYNC_MAX_BATCHES = 12;
const EXPORT_SYNC_TIME_BUDGET_MS = 20_000;

export const GET = handler(async (request: Request) => {
  try {
    await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") || "summary"; // "summary" | "ledger"
  const year = searchParams.get("year")?.trim() || "ALL";
  const format = (searchParams.get("format") || "csv").toLowerCase();

  // Synchronize ALL dirty students in the exported scope cleanly in bounded batches.
  // If any user fails or budget is reached before full sync, fail explicitly instead of exporting stale CSV.
  const whereDirty = {
    role: { in: ["STUDENT", "STUDENT_ADMIN"] },
    systemStatus: "ACTIVE",
    rewardPointsEnabled: true,
    rewardDirty: true,
    ...(year !== "ALL" ? { year } : {}),
  };

  const policy = await ensureDefaultPolicyAndRules();
  const attemptedIds = new Set<string>();
  const startedAt = Date.now();
  let syncError: string | null = null;

  for (let batch = 0; batch < EXPORT_SYNC_MAX_BATCHES; batch++) {
    if (Date.now() - startedAt > EXPORT_SYNC_TIME_BUDGET_MS) {
      break;
    }

    const dirtyStudents = await prisma.user.findMany({
      where: {
        ...whereDirty,
        ...(attemptedIds.size > 0 ? { id: { notIn: Array.from(attemptedIds) } } : {}),
      },
      orderBy: [{ rewardVersion: "desc" }, { id: "asc" }],
      select: { id: true },
      take: EXPORT_SYNC_BATCH_SIZE,
    });

    if (dirtyStudents.length === 0) {
      break;
    }

    for (const s of dirtyStudents) {
      attemptedIds.add(s.id);
    }

    for (let i = 0; i < dirtyStudents.length; i += 5) {
      await Promise.all(
        dirtyStudents.slice(i, i + 5).map(async (s) => {
          try {
            await calculateUserRewardScore(s.id, { persist: true, policy });
          } catch (err) {
            syncError = err instanceof Error ? err.message : "Failed to synchronize student reward ledger";
          }
        })
      );
    }

    if (syncError) {
      break;
    }
  }

  const remainingDirty = await prisma.user.count({ where: whereDirty });
  if (syncError || remainingDirty > 0) {
    return fail(
      `Export aborted: ${remainingDirty} student reward record(s) still require synchronization${syncError ? ` (${syncError})` : ""}. Please retry or run Recalculate All first.`,
      409
    );
  }

  if (type === "ledger") {
    const transactions = await prisma.rewardTransaction.findMany({
      where: year !== "ALL" ? { user: { year } } : undefined,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { name: true, rollNo: true, email: true, department: true, year: true } },
        rule: { select: { name: true, code: true } },
        actor: { select: { name: true } },
      },
      take: 5000,
    });

    if (format === "json") {
      return ok({
        type: "ledger",
        year,
        rows: transactions.map((t) => ({
          timestamp: t.createdAt.toISOString(),
          name: t.user.name || "",
          rollNo: t.user.rollNo || "",
          email: t.user.email || "",
          department: t.user.department || "",
          year: t.user.year || "",
          category: t.category,
          ruleCode: t.ruleCode,
          ruleName: t.rule?.name || "",
          points: t.points,
          previousScore: t.previousScore,
          newScore: t.newScore,
          reason: t.reason || "",
          isManual: t.isManual ? "YES" : "NO",
          actorName: t.actor?.name || "System",
        })),
      });
    }

    const header = [
      "Timestamp",
      "Student Name",
      "Roll No",
      "Department",
      "Category",
      "Rule Code",
      "Rule Name",
      "Points Delta",
      "Previous Score",
      "New Score",
      "Reason",
      "Is Manual",
      "Adjusted By",
    ].join(",");

    const rows = transactions.map((t) =>
      [
        `"${t.createdAt.toISOString()}"`,
        `"${(t.user.name || "").replace(/"/g, '""')}"`,
        `"${t.user.rollNo || ""}"`,
        `"${t.user.department || ""}"`,
        `"${t.category}"`,
        `"${t.ruleCode}"`,
        `"${(t.rule?.name || "").replace(/"/g, '""')}"`,
        t.points,
        t.previousScore,
        t.newScore,
        `"${(t.reason || "").replace(/"/g, '""')}"`,
        t.isManual ? "YES" : "NO",
        `"${(t.actor?.name || "System").replace(/"/g, '""')}"`,
      ].join(",")
    );

    const csv = [header, ...rows].join("\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="reward-points-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  // Summary export
  const users = await prisma.user.findMany({
    where: {
      role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      systemStatus: "ACTIVE",
      ...(year !== "ALL" ? { year } : {}),
    },
    select: {
      id: true,
      name: true,
      rollNo: true,
      email: true,
      department: true,
      year: true,
      domain: true,
      rewardPoints: true,
      rewardPointsEnabled: true,
      portalNavDisabled: true,
      attendance: { select: { id: true, status: true } },
      worklogs: { select: { id: true, status: true } },
      tasksAssigned: { select: { id: true, status: true } },
      leaveRequests: { select: { id: true, status: true } },
    },
    orderBy: [{ rewardPoints: "desc" }, { name: "asc" }],
  });

  if (format === "json") {
    return ok({
      type: "summary",
      year,
      rows: users.map((u) => {
        let tier = "Good Standing (85–94.9%)";
        if (u.rewardPoints >= 95) tier = "Outstanding (95–100%)";
        else if (u.rewardPoints < 70) tier = "Needs Attention (<70%)";
        else if (u.rewardPoints < 85) tier = "Satisfactory (70–84.9%)";

        const isFeatureDisabled =
          u.rewardPointsEnabled === false ||
          (u.portalNavDisabled || "").split(",").map((s) => s.trim().toLowerCase()).includes("rewards");

        return {
          name: u.name || "",
          rollNo: u.rollNo || "",
          email: u.email || "",
          department: u.department || "",
          year: u.year || "",
          domain: u.domain || "",
          rewardPoints: u.rewardPoints,
          tier,
          enabled: isFeatureDisabled ? "NO" : "YES",
          attendanceCount: u.attendance.length,
          worklogCount: u.worklogs.length,
          taskCount: u.tasksAssigned.length,
          leaveCount: u.leaveRequests.length,
        };
      }),
    });
  }

  if (format === "json") {
    return ok({
      type: "summary",
      year,
      rows: users.map((u) => {
        let tier = "Good Standing (85–94.9%)";
        if (u.rewardPoints >= 95) tier = "Outstanding (95–100%)";
        else if (u.rewardPoints < 70) tier = "Needs Attention (<70%)";
        else if (u.rewardPoints < 85) tier = "Satisfactory (70–84.9%)";

        const isFeatureDisabled =
          u.rewardPointsEnabled === false ||
          (u.portalNavDisabled || "").split(",").map((s) => s.trim().toLowerCase()).includes("rewards");

        return {
          name: u.name || "",
          rollNo: u.rollNo || "",
          email: u.email || "",
          department: u.department || "",
          year: u.year || "",
          domain: u.domain || "",
          rewardPoints: u.rewardPoints,
          tier,
          enabled: isFeatureDisabled ? "NO" : "YES",
          attendanceCount: u.attendance.length,
          worklogCount: u.worklogs.length,
          taskCount: u.tasksAssigned.length,
          leaveCount: u.leaveRequests.length,
        };
      }),
    });
  }

  const header = [
    "Student Name",
    "Roll No",
    "Email",
    "Department",
    "Year",
    "Domain",
    "Current Reward Score (%)",
    "Status Tier",
    "Feature Enabled",
    "Attendance Records",
    "Worklogs Submitted",
    "Tasks Assigned",
    "Leaves Requested",
  ].join(",");

  const rows = users.map((u) => {
    let tier = "Good Standing (85–94.9%)";
    if (u.rewardPoints >= 95) tier = "Outstanding (95–100%)";
    else if (u.rewardPoints < 70) tier = "Needs Attention (<70%)";
    else if (u.rewardPoints < 85) tier = "Satisfactory (70–84.9%)";

    const isFeatureDisabled =
      u.rewardPointsEnabled === false ||
      (u.portalNavDisabled || "").split(",").map((s) => s.trim().toLowerCase()).includes("rewards");

    return [
      `"${(u.name || "").replace(/"/g, '""')}"`,
      `"${u.rollNo}"`,
      `"${u.email}"`,
      `"${u.department || ""}"`,
      `"${u.year || ""}"`,
      `"${u.domain || ""}"`,
      u.rewardPoints,
      `"${tier}"`,
      isFeatureDisabled ? "NO" : "YES",
      u.attendance.length,
      u.worklogs.length,
      u.tasksAssigned.length,
      u.leaveRequests.length,
    ].join(",");
  });

  const csv = [header, ...rows].join("\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reward-points-summary-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
