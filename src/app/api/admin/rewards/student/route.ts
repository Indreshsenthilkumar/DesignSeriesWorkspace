import { NextRequest } from "next/server";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { can, isAdminLike } from "@/lib/permissions";
import { getStudentComplianceDetail } from "@/lib/student-compliance";

export const GET = handler(async (request: NextRequest) => {
  const actor = await requireApiUser();
  if (!isAdminLike(actor) && !can(actor, "permRewardManagement") && !can(actor, "permUserManagement")) {
    return fail("Forbidden", 403);
  }

  const userId = request.nextUrl.searchParams.get("userId")?.trim();
  if (!userId) return fail("userId is required", 400);

  const detail = await getStudentComplianceDetail(userId, {
    weekStart: request.nextUrl.searchParams.get("weekStart") ?? undefined,
    month: request.nextUrl.searchParams.get("month") ?? undefined,
  });
  if (!detail) return fail("User not found", 404);

  return ok(detail);
});
