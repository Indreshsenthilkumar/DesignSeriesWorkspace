import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { LinkButton } from "@/components/ui/Button";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission } from "@/lib/auth";
import { getAdminLinkedinConsoleData } from "@/lib/linkedin-queries";
import { getAdminPeerEvaluationOverview } from "@/lib/linkedin-peer";
import { filterOptions } from "@/lib/queries";

import { LinkedinConsole } from "./LinkedinConsole";

export const metadata: Metadata = { title: "LinkedIn tracker" };
export const dynamic = "force-dynamic";

export default async function ConsoleLinkedinPage({
  searchParams,
}: {
  searchParams: Promise<{
    week?: string;
    scope?: string;
    status?: string;
    domain?: string;
    year?: string;
    view?: string;
  }>;
}) {
  const user = await requirePermission("permLinkedinTracker");
  const params = await searchParams;

  const status = params.status ?? "ALL";
  const scope = params.scope === "ALL" ? "ALL" : "WEEK";
  const domain = params.domain ?? "ALL";
  const year = params.year ?? "ALL";
  const initialView =
    params.view === "embedded" ? "EMBEDDED" : params.view === "peer" ? "PEER" : "LIST";

  const [data, options, peerOverview] = await Promise.all([
    getAdminLinkedinConsoleData({
      viewerId: user.id,
      weekAnchor: params.week,
      scope,
      status,
      domain,
      year,
    }),
    filterOptions(),
    getAdminPeerEvaluationOverview(),
  ]);

  return (
    <div>
      <PageHeader
        title="LinkedIn tracker"
        description="Track weekly cohort targets (Sun–Sat), review submissions in list or embedded view, and leave mentor remarks."
        actions={
          <LinkButton href="/api/export?table=linkedin" variant="secondary" icon="download" size="sm">
            Export CSV
          </LinkButton>
        }
      />

      <StatGrid>
        <StatTile
          label="Weekly Target Met"
          value={`${data.stats.targetMetCount}/${data.stats.totalStudents}`}
          icon="target"
          tone={
            data.stats.totalStudents > 0 && data.stats.targetMetCount === data.stats.totalStudents
              ? "green"
              : "blue"
          }
          caption={`${data.week.label} · ${data.stats.weekPostCount} posts`}
        />
        <StatTile
          label="Awaiting Sign-off"
          value={data.stats.pendingTotal}
          icon="clock"
          tone={data.stats.pendingTotal > 10 ? "red" : data.stats.pendingTotal > 0 ? "amber" : "green"}
          caption={data.stats.pendingTotal === 0 ? "Queue is clear" : "Needs mentor review"}
        />
        <StatTile
          label="Signed Off"
          value={data.stats.approvedTotal}
          icon="check-circle"
          tone="green"
          caption="All time verified posts"
        />
        <StatTile
          label="Flagged Posts"
          value={data.stats.flaggedTotal}
          icon="flag"
          tone={data.stats.flaggedTotal > 0 ? "red" : "slate"}
          caption="Returned with remarks"
        />
      </StatGrid>

      <LinkedinConsole
        posts={data.posts}
        weeklyRoster={data.weeklyRoster}
        week={data.week}
        target={data.target}
        filters={{ scope, status, domain, year }}
        initialView={initialView}
        options={{ domains: options.domains, years: options.years }}
        peerOverview={peerOverview}
      />
    </div>
  );
}
