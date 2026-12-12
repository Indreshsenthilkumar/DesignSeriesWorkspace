import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { Avatar, PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/Progress";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { requirePortalModule } from "@/lib/auth";
import { formatRewardPercent, roundRewardScore } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { leaderboard, leaderboardRank } from "@/lib/queries";
import { ensureDefaultPolicyAndRules, syncUserRewardsIfDirty } from "@/lib/rewards-engine";
import { SubmitLinkedinButton } from "@/components/features/SubmitLinkedinModal";
import { shortYear } from "@/lib/utils";

export const metadata: Metadata = { title: "Leaderboard" };
export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const user = await requirePortalModule("/leaderboard");
  if (user.rewardDirty) {
    await syncUserRewardsIfDirty(user.id).catch(() => {});
  }

  const [rows, rank, myLedger, policy] = await Promise.all([
    leaderboard(60, user.year),
    leaderboardRank(user.id),
    prisma.rewardTransaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, points: true, reason: true, category: true, createdAt: true },
    }),
    ensureDefaultPolicyAndRules(),
  ]);

  const top = Math.max(100, rows[0]?.rewardPoints ?? 100);
  const podium = rows.slice(0, 3);

  const ruleMap = new Map(policy.rules.map((r) => [r.code, r]));
  const checkinPts = ruleMap.get("CHECKIN_CHECKOUT_MISSED")?.points ?? 0.15;
  const linkedinPts = ruleMap.get("LINKEDIN_WEEKLY_TARGET_MISSED")?.points ?? 0.15;
  const worklogPts = ruleMap.get("WORKLOG_MISSED")?.points ?? 0.15;
  const extensionPts = ruleMap.get("WORKLOG_EXTENSION_USED")?.points ?? 0.15;

  const batchLabel =
    user.year && user.year.trim() && user.year.trim().toLowerCase() !== "staff"
      ? `${user.year} Batch`
      : "All Batches";

  return (
    <div>
      <PageHeader
        title="Leaderboard"
        description={`${batchLabel} standings — everyone starts at 100%. Consistent Check-In/Out, daily worklogs, and weekly LinkedIn targets maintain your standing; approved leaves and scheduled holidays are exempt.`}
      />

      {/* Podium — three columns, ordered 2 / 1 / 3 */}
      {podium.length === 3 ? (
        <div className="mb-4 grid grid-cols-3 gap-2.5 sm:gap-4 sm:mb-5">
          {[podium[1], podium[0], podium[2]].map((person, index) => {
            const place = index === 0 ? 2 : index === 1 ? 1 : 3;
            const tone = place === 1 ? "amber" : place === 2 ? "slate" : "red";
            return (
              <Card key={person.id} className={place === 1 ? "sm:-mt-4" : ""} thread={place === 1}>
                <div data-accent={tone} className="flex flex-col items-center text-center">
                  <span className="relative">
                    <Avatar name={person.name} seed={person.id} size={place === 1 ? 58 : 46} ring />
                    <span
                      className="absolute -bottom-1 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full text-[11px] font-bold text-white"
                      style={{ background: "var(--tone)", boxShadow: "0 0 0 2px var(--surface-raised)" }}
                    >
                      {place}
                    </span>
                  </span>
                  <p
                    className="mt-4 line-clamp-2 text-[12.5px] font-semibold leading-tight"
                    style={{ color: "var(--text-strong)" }}
                  >
                    {person.name}
                  </p>
                  <p className="mt-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                    {shortYear(person.year)}
                  </p>
                  <p
                    className="mt-2 text-[20px] font-bold tabular-nums leading-none"
                    style={{ color: "var(--tone)", letterSpacing: "-0.03em" }}
                  >
                    {formatRewardPercent(person.rewardPoints)}
                  </p>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em]" style={{ color: "var(--text-faint)" }}>
                    score
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] sm:gap-5">
        <Card padded={false}>
          <div className="p-4 pb-0 sm:p-5 sm:pb-0">
            <CardHeader
              icon="trophy"
              title="Standings"
              subtitle={`Top ${rows.length} of the active cohort.`}
            />
          </div>

          <TableWrap className="rounded-none border-x-0 border-b-0 hidden md:block">
            <Table>
              <THead>
                <TR>
                  <TH className="w-14">#</TH>
                  <TH>Student</TH>
                  <TH>Domain</TH>
                  <TH className="w-40">Standing</TH>
                  <TH numeric>Score</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((person, index) => {
                  const isMe = person.id === user.id;
                  return (
                    <TR key={person.id} interactive className={isMe ? "font-semibold" : undefined}>
                      <TD>
                        <span
                          className="grid h-7 w-7 place-items-center rounded-[8px] text-[12px] font-bold tabular-nums"
                          style={{
                            background: index < 3 ? "var(--color-brand-amber-050)" : "var(--surface-inset)",
                            color: index < 3 ? "var(--color-brand-amber-600)" : "var(--text-muted)",
                          }}
                        >
                          {index + 1}
                        </span>
                      </TD>
                      <TD>
                        <span className="flex items-center gap-2">
                          <PersonCell
                            name={person.name}
                            seed={person.id}
                            meta={`${person.rollNo} · ${shortYear(person.year)}`}
                            size={30}
                          />
                          {isMe ? <Badge tone="blue">You</Badge> : null}
                        </span>
                      </TD>
                      <TD>
                        <span className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                          {person.domain}
                        </span>
                      </TD>
                      <TD>
                        <ProgressBar value={(person.rewardPoints / top) * 100} tone={index < 3 ? "amber" : "blue"} />
                      </TD>
                      <TD numeric>
                        <span className="text-[13.5px] font-bold tabular-nums" style={{ color: "var(--text-strong)" }}>
                          {formatRewardPercent(person.rewardPoints)}
                        </span>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>

          <ul className="px-4 pb-4 md:hidden">
            {rows.map((person, index) => (
              <li
                key={person.id}
                className="flex items-center gap-3 border-b py-2.5 last:border-0"
                style={{ borderColor: "var(--line-soft)" }}
              >
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-[11.5px] font-bold tabular-nums"
                  style={{
                    background: index < 3 ? "var(--color-brand-amber-050)" : "var(--surface-inset)",
                    color: index < 3 ? "var(--color-brand-amber-600)" : "var(--text-muted)",
                  }}
                >
                  {index + 1}
                </span>
                <PersonCell
                  name={person.name}
                  seed={person.id}
                  meta={person.domain}
                  size={30}
                  className="flex-1"
                />
                <span className="shrink-0 text-[13px] font-bold tabular-nums" style={{ color: "var(--text-strong)" }}>
                  {formatRewardPercent(person.rewardPoints)}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <div className="flex flex-col gap-4 sm:gap-5">
          {rank ? (
            <Card thread>
              <CardHeader icon="target" title="Where you stand" />
              <div className="flex items-center gap-4">
                <Avatar name={user.name} seed={user.id} size={54} ring />
                <div className="min-w-0">
                  <p className="text-[26px] font-bold leading-none tabular-nums" style={{ letterSpacing: "-0.03em" }}>
                    #{rank.position}
                    <span className="ml-1.5 text-[14px] font-semibold" style={{ color: "var(--text-muted)" }}>
                      of {rank.total}
                    </span>
                  </p>
                  <p className="mt-1.5 text-[13px] font-semibold tabular-nums" style={{ color: "var(--color-brand-amber-600)" }}>
                    {formatRewardPercent(rank.points)}
                  </p>
                </div>
              </div>
              <div className="mt-4">
                <ProgressBar value={(rank.points / top) * 100} tone="amber" height={8} showValue />
                <p className="mt-2 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                  {rank.position === 1
                    ? "You are top of the cohort. Hold it."
                    : `${formatRewardPercent(roundRewardScore(top - rank.points))} behind the leader.`}
                </p>
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              icon="info"
              title="100% Compliance Criteria"
              action={<SubmitLinkedinButton size="sm" variant="secondary" label="+ Submit Post" />}
            />
            <ul className="flex flex-col gap-2">
              <RuleRow tone="red" icon="qr" label="Missed Check-In or Check-Out (no leave)" points={checkinPts} />
              <RuleRow tone="blue" icon="linkedin" label="LinkedIn weekly target missed (< 2 posts)" points={linkedinPts} />
              <RuleRow tone="amber" icon="clipboard" label="Missed daily worklog (no leave)" points={worklogPts} />
              <RuleRow tone="red" icon="clock" label="Worklog submitted via extension" points={extensionPts} />
            </ul>
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border p-2.5"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
            >
              <div className="min-w-0">
                <p className="text-[12px] font-semibold" style={{ color: "var(--text-strong)" }}>
                  Scheduled holidays &amp; approved leaves exempt
                </p>
                <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Post 2x/week on LinkedIn and log studio hours cleanly to stay at 100%.
                </p>
              </div>
              <SubmitLinkedinButton size="sm" label="Submit Post" />
            </div>
          </Card>

          <Card>
            <CardHeader icon="clock" title="Your recent transactions" subtitle="Newest first." />
            {myLedger.length === 0 ? (
              <p className="py-6 text-center text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                Clean standing — no deductions recorded.
              </p>
            ) : (
              <ul className="flex flex-col">
                {myLedger.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center gap-3 border-b py-2.5 last:border-0"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium" style={{ color: "var(--text-default)" }}>
                        {entry.reason}
                      </span>
                      <span className="block text-[10.5px] uppercase tracking-[0.08em]" style={{ color: "var(--text-faint)" }}>
                        {entry.category.toLowerCase()}
                      </span>
                    </span>
                    <span
                      data-accent={entry.points >= 0 ? "green" : "red"}
                      className="shrink-0 text-[13px] font-bold tabular-nums"
                      style={{ color: "var(--tone)" }}
                    >
                      {entry.points > 0 ? `+${formatRewardPercent(entry.points)}` : formatRewardPercent(entry.points)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function RuleRow({
  tone,
  icon,
  label,
  points,
}: {
  tone: "blue" | "red" | "amber" | "green";
  icon: "qr" | "clipboard" | "clock" | "linkedin";
  label: string;
  points: number;
}) {
  return (
    <li data-accent={tone} className="flex items-center gap-3 rounded-[10px] px-2.5 py-2" style={{ background: "var(--tone-soft)" }}>
      <Icon name={icon} className="h-4 w-4 shrink-0" style={{ color: "var(--tone)" }} />
      <span className="flex-1 text-[12.5px] font-medium" style={{ color: "var(--text-default)" }}>
        {label}
      </span>
      <span className="text-[13px] font-bold tabular-nums" style={{ color: "var(--tone)" }}>
        -{formatRewardPercent(points)}
      </span>
    </li>
  );
}
