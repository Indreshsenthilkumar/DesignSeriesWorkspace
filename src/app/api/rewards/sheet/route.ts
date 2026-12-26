import { handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import {
  fetchStudentSheetRewardPoints,
  REWARD_SHEET_PUB_BASE,
  resolveSheetTabForDepartment,
} from "@/lib/external-reward-sheet";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const user = await requireApiUser();
  const live = await fetchStudentSheetRewardPoints(user.department, user.rollNo);
  if (live.status === "OK") {
    return ok(live);
  }

  // Fallback to latest admin-synced sheet snapshot if live Google Sheet requires @bitsathy.ac.in login
  const latestSnapshot = await prisma.auditLog.findFirst({
    where: { action: "REWARD_SHEET_SNAPSHOT" },
    orderBy: { createdAt: "desc" },
    select: { meta: true },
  });

  if (latestSnapshot?.meta) {
    try {
      const parsed = JSON.parse(latestSnapshot.meta) as {
        byRollNo?: Record<
          string,
          { tabName: string; cumulativePoints: string; redeemedPoints: string; balancePoints: string }
        >;
      };
      const rollKey = (user.rollNo ?? "").trim().toUpperCase();
      const entry = rollKey ? parsed.byRollNo?.[rollKey] : undefined;
      const tab = resolveSheetTabForDepartment(user.department);
      if (entry) {
        return ok({
          status: "OK" as const,
          tabName: entry.tabName || tab?.tabName || "",
          sheetUrl: `${REWARD_SHEET_PUB_BASE}/pubhtml#gid=${tab?.gid ?? "1732876355"}`,
          cumulativePoints: entry.cumulativePoints,
          redeemedPoints: entry.redeemedPoints,
          balancePoints: entry.balancePoints,
        });
      }
    } catch {
      // Ignore malformed snapshot JSON
    }
  }

  return ok(live);
});
