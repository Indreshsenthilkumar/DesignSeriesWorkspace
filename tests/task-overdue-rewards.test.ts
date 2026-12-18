import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  CORE_REWARD_RULES,
  evaluateUserCompliance,
  type PolicyWithRules,
} from "../src/lib/rewards-engine";

function makePolicy(yearConfigs: PolicyWithRules["yearConfigs"] = []): PolicyWithRules {
  return {
    id: "pol-task",
    name: "Default",
    isActive: true,
    baseScore: 100,
    minScore: 0,
    maxScore: 100,
    effectiveFrom: "2026-12-01",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    effectiveTo: "2026-12-31",
    description: "",
    rules: [
      {
        id: "r-task-overdue",
        policyId: "pol-task",
        code: "TASK_OVERDUE",
        name: CORE_REWARD_RULES.TASK_OVERDUE.name,
        category: "TASK",
        type: "DEDUCTION",
        subCategory: null,
        description: CORE_REWARD_RULES.TASK_OVERDUE.description,
        points: 5,
        isEnabled: true,
        gracePeriodDays: 0,
        configJson: "{}",
      },
    ],
    yearConfigs,
  } as unknown as PolicyWithRules;
}

describe("Task Overdue Reward Rule & Non-Reversal After Deadline", () => {
  it("registers TASK_OVERDUE in CORE_REWARD_RULES and supports year-wise overrides", () => {
    assert.ok(CORE_REWARD_RULES.TASK_OVERDUE);
    assert.equal(CORE_REWARD_RULES.TASK_OVERDUE.category, "TASK");

    const policy = makePolicy([
      {
        id: "yc-2026",
        policyId: "pol-task",
        year: "2026 - 2030",
        baseScore: 100,
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        rulesJson: JSON.stringify({
          TASK_OVERDUE: { points: 12, isEnabled: true },
        }),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const user = {
      id: "u-year",
      year: "2026 - 2030",
      domain: "UIUX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [],
      leaveRequests: [
        {
          id: "lv-all",
          leaveType: "OD",
          fromDate: "2026-12-01",
          toDate: "2026-12-31",
          status: "APPROVED",
          reason: "OD",
          duration: "31 days",
        },
      ],
      worklogs: [],
      tasksAssigned: [
        {
          id: "t-missed",
          title: "Wireframe Sprint",
          dueDate: "2026-12-10",
          createdAt: new Date("2026-12-01T10:00:00+05:30"),
        },
      ],
      extensions: [],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    const res = evaluateUserCompliance(user, policy, [], "2026-12-15");
    const taskTx = res.finalTransactions.find((t) => t.ruleCode === "TASK_OVERDUE");
    assert.ok(taskTx);
    assert.equal(taskTx.points, -12);
    assert.equal(taskTx.entityId, "task_overdue_t-missed");
    assert.equal(res.score, 88);
  });

  it("does NOT revert TASK_OVERDUE deduction if worklog is linked after the deadline, but exempts on-time worklogs", () => {
    const policy = makePolicy();
    const user = {
      id: "u-late",
      year: "2024 - 2028",
      domain: "Full Stack",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [],
      leaveRequests: [
        {
          id: "lv-all",
          leaveType: "OD",
          fromDate: "2026-12-01",
          toDate: "2026-12-31",
          status: "APPROVED",
          reason: "OD",
          duration: "31 days",
        },
      ],
      worklogs: [
        // Linked ON time for t-ontime (due 2026-12-10, worklog 2026-12-10)
        {
          id: "wl-1",
          date: "2026-12-10",
          taskId: "t-ontime",
          createdAt: new Date("2026-12-10T18:00:00+05:30"),
        },
        // Linked LATE for t-late (due 2026-12-10, worklog 2026-12-12) -> MUST NOT revert deduction
        {
          id: "wl-2",
          date: "2026-12-12",
          taskId: "t-late",
          createdAt: new Date("2026-12-12T18:00:00+05:30"),
        },
      ],
      tasksAssigned: [
        {
          id: "t-ontime",
          title: "On-time Task",
          dueDate: "2026-12-10",
          createdAt: new Date("2026-12-05T10:00:00+05:30"),
        },
        {
          id: "t-late",
          title: "Late Task",
          dueDate: "2026-12-10",
          createdAt: new Date("2026-12-05T10:00:00+05:30"),
        },
        {
          id: "t-upcoming",
          title: "Due Today Task",
          dueDate: "2026-12-15",
          createdAt: new Date("2026-12-05T10:00:00+05:30"),
        },
      ],
      extensions: [],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    const res = evaluateUserCompliance(user, policy, [], "2026-12-15");
    const taskTxs = res.finalTransactions.filter((t) => t.ruleCode === "TASK_OVERDUE");
    assert.equal(taskTxs.length, 1);
    assert.equal(taskTxs[0].entityId, "task_overdue_t-late");
    assert.equal(taskTxs[0].points, -5);
  });

  it("hides user-updated statuses in Admin TaskConsole and supports admin task editing", () => {
    const consoleSrc = readFileSync(
      join(process.cwd(), "src/app/(portal)/console/tasks/TaskConsole.tsx"),
      "utf8"
    );
    const routeSrc = readFileSync(
      join(process.cwd(), "src/app/api/tasks/route.ts"),
      "utf8"
    );

    assert.ok(!consoleSrc.includes("TASK_STATUS_LABEL"));
    assert.ok(consoleSrc.includes("EditTaskDialog"));
    assert.ok(consoleSrc.includes('status="OVERDUE"'));
    assert.ok(routeSrc.includes("editTaskSchema"));
    assert.ok(routeSrc.includes('"TASK_EDIT"'));
  });
});
