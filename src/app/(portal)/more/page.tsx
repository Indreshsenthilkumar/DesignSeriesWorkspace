import type { Metadata } from "next";

import { requireUser } from "@/lib/auth";
import { consoleNavFor, studentNavFor } from "@/lib/nav";
import type { PermissionSubject } from "@/lib/permissions";
import { MoreHubClient } from "./MoreHubClient";

export const metadata: Metadata = { title: "More" };
export const dynamic = "force-dynamic";

export default async function MorePage() {
  const user = await requireUser();
  const studentNav = studentNavFor(user.portalNavDisabled);
  const consoleNav = consoleNavFor(user as PermissionSubject);

  return (
    <MoreHubClient
      user={{
        id: user.id,
        name: user.name,
        rollNo: user.rollNo,
        role: user.role,
        rewardPoints: user.rewardPoints,
      }}
      studentNav={studentNav}
      consoleNav={consoleNav}
    />
  );
}
