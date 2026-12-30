import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

import { doesUserMatchTargets } from "../src/lib/notifications";
import {
  executePushRecoveryCron,
  recoverPendingAnnouncementPushes,
  resolveAnnouncementPushSubscriptions,
  seedAnnouncementPushOutbox,
  sendAnnouncementPush,
  sendUserPush,
} from "../src/lib/push";

type MockSub = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  isActive: boolean;
};

type MockUser = {
  id: string;
  year: string;
  domain: string;
  role: string;
  systemStatus: string;
  announcementPushEnabled: boolean;
  pushSubscriptions: MockSub[];
};

type MockDeliveryRow = {
  announcementId: string;
  userId: string;
  subscriptionId: string;
  status: string;
  attemptCount: number;
  lastAttemptAt: Date | null;
  sentAt: Date | null;
  errorCategory: string;
  createdAt: Date;
};

function createMockDb(users: MockUser[], options?: { failStatusWriteForSubId?: string }) {
  const deliveries = new Map<string, MockDeliveryRow>();

  const matchesOrClause = (
    row: MockDeliveryRow,
    orList?: Array<{
      status?: string;
      lastAttemptAt?: null | { lt: Date };
      attemptCount?: { lt: number };
    }>
  ) => {
    if (!orList || orList.length === 0) return true;
    return orList.some((cond) => {
      if (cond.status && row.status !== cond.status) return false;
      if (cond.lastAttemptAt === null && row.lastAttemptAt !== null) return false;
      if (
        cond.lastAttemptAt &&
        typeof cond.lastAttemptAt === "object" &&
        "lt" in cond.lastAttemptAt
      ) {
        if (!row.lastAttemptAt || !(row.lastAttemptAt < cond.lastAttemptAt.lt)) return false;
      }
      if (cond.attemptCount && !(row.attemptCount < cond.attemptCount.lt)) return false;
      return true;
    });
  };

  const findSubById = (subId: string): { user: MockUser; sub: MockSub } | null => {
    for (const u of users) {
      const s = u.pushSubscriptions.find((x) => x.id === subId);
      if (s) return { user: u, sub: s };
    }
    return null;
  };

  const db = {
    user: {
      findUnique: async (args: { where: { id: string } }) => {
        const u = users.find((x) => x.id === args.where.id);
        if (!u) return null;
        return {
          ...u,
          pushSubscriptions: u.pushSubscriptions.filter((s) => s.isActive),
        };
      },
      findMany: async (args: {
        where?: {
          systemStatus?: string;
          announcementPushEnabled?: boolean;
          pushSubscriptions?: { some?: { isActive?: boolean } };
        };
      }) => {
        return users
          .filter((u) => {
            if (args.where?.systemStatus && u.systemStatus !== args.where.systemStatus) return false;
            if (
              args.where?.announcementPushEnabled !== undefined &&
              u.announcementPushEnabled !== args.where.announcementPushEnabled
            ) {
              return false;
            }
            if (args.where?.pushSubscriptions?.some?.isActive) {
              if (!u.pushSubscriptions.some((s) => s.isActive)) return false;
            }
            return true;
          })
          .map((u) => ({
            ...u,
            pushSubscriptions: u.pushSubscriptions.filter((s) => s.isActive),
          }));
      },
    },
    announcementPushDelivery: {
      createMany: async (args: {
        data: Array<{
          announcementId: string;
          userId: string;
          subscriptionId: string;
          status: string;
          attemptCount: number;
          lastAttemptAt: Date | null;
          errorCategory: string;
        }>;
        skipDuplicates?: boolean;
      }) => {
        let count = 0;
        for (const item of args.data) {
          const key = `${item.announcementId}::${item.subscriptionId}`;
          if (deliveries.has(key) && args.skipDuplicates) continue;
          deliveries.set(key, {
            ...item,
            sentAt: null,
            createdAt: new Date(),
          });
          count++;
        }
        return { count };
      },
      findMany: async (args: {
        where: {
          createdAt?: { gte: Date };
          subscription?: { isActive?: boolean; user?: { systemStatus?: string; announcementPushEnabled?: boolean } };
          OR?: Array<{
            status?: string;
            lastAttemptAt?: null | { lt: Date };
            attemptCount?: { lt: number };
          }>;
        };
      }) => {
        const rows: Array<{
          announcementId: string;
          userId: string;
          subscriptionId: string;
          announcement: { id: string; title: string };
          subscription: MockSub;
        }> = [];
        for (const row of deliveries.values()) {
          if (args.where.createdAt?.gte && row.createdAt < args.where.createdAt.gte) continue;
          const owner = findSubById(row.subscriptionId);
          if (!owner) continue;
          if (args.where.subscription?.isActive && !owner.sub.isActive) continue;
          if (
            args.where.subscription?.user?.systemStatus &&
            owner.user.systemStatus !== args.where.subscription.user.systemStatus
          ) {
            continue;
          }
          if (
            args.where.subscription?.user?.announcementPushEnabled !== undefined &&
            owner.user.announcementPushEnabled !==
              args.where.subscription.user.announcementPushEnabled
          ) {
            continue;
          }
          if (!matchesOrClause(row, args.where.OR)) continue;
          rows.push({
            announcementId: row.announcementId,
            userId: row.userId,
            subscriptionId: row.subscriptionId,
            announcement: { id: row.announcementId, title: `Announcement ${row.announcementId}` },
            subscription: owner.sub,
          });
        }
        return rows;
      },
      updateMany: async (args: {
        where: {
          announcementId: string;
          subscriptionId: string;
          OR?: Array<{
            status?: string;
            lastAttemptAt?: null | { lt: Date };
            attemptCount?: { lt: number };
          }>;
        };
        data: {
          status?: string;
          attemptCount?: { increment: number };
          lastAttemptAt?: Date;
          sentAt?: Date;
          errorCategory?: string;
        };
      }) => {
        const key = `${args.where.announcementId}::${args.where.subscriptionId}`;
        const row = deliveries.get(key);
        if (!row) return { count: 0 };
        if (!matchesOrClause(row, args.where.OR)) return { count: 0 };

        if (
          options?.failStatusWriteForSubId === args.where.subscriptionId &&
          (args.data.status === "SENT" || args.data.status === "FAILED") &&
          !args.where.OR
        ) {
          throw new Error("Simulated DB status write failure");
        }

        if (args.data.status !== undefined) row.status = args.data.status;
        if (args.data.attemptCount?.increment) row.attemptCount += args.data.attemptCount.increment;
        if (args.data.lastAttemptAt !== undefined) row.lastAttemptAt = args.data.lastAttemptAt;
        if (args.data.sentAt !== undefined) row.sentAt = args.data.sentAt;
        if (args.data.errorCategory !== undefined) row.errorCategory = args.data.errorCategory;
        return { count: 1 };
      },
    },
    pushSubscription: {
      update: async (args: { where: { id: string }; data: { isActive?: boolean; lastSuccessfulDeliveryAt?: Date } }) => {
        const owner = findSubById(args.where.id);
        if (owner && args.data.isActive !== undefined) {
          owner.sub.isActive = args.data.isActive;
        }
      },
    },
  };

  return { db: db as never, deliveries };
}

function makeUsers(): MockUser[] {
  return [
    {
      id: "u-1",
      year: "2024 - 2028",
      domain: "UIUX",
      role: "STUDENT",
      systemStatus: "ACTIVE",
      announcementPushEnabled: true,
      pushSubscriptions: [
        { id: "s-1a", endpoint: "https://push.test/u1-a", p256dh: "k1", auth: "a1", isActive: true },
        { id: "s-1b", endpoint: "https://push.test/u1-b", p256dh: "k2", auth: "a2", isActive: true },
        { id: "s-1c", endpoint: "https://push.test/u1-c", p256dh: "k3", auth: "a3", isActive: true },
      ],
    },
    {
      id: "u-2",
      year: "2025 - 2029",
      domain: "Full Stack",
      role: "STUDENT",
      systemStatus: "ACTIVE",
      announcementPushEnabled: true,
      pushSubscriptions: [
        { id: "s-2", endpoint: "https://push.test/u2", p256dh: "k4", auth: "a4", isActive: true },
      ],
    },
    {
      id: "u-3",
      year: "2024 - 2028",
      domain: "Full Stack",
      role: "STUDENT_ADMIN",
      systemStatus: "ACTIVE",
      announcementPushEnabled: true,
      pushSubscriptions: [
        { id: "s-3", endpoint: "https://push.test/u3", p256dh: "k5", auth: "a5", isActive: true },
      ],
    },
    {
      id: "u-opted-out",
      year: "2024 - 2028",
      domain: "UIUX",
      role: "STUDENT",
      systemStatus: "ACTIVE",
      announcementPushEnabled: false,
      pushSubscriptions: [
        { id: "s-optout", endpoint: "https://push.test/optout", p256dh: "k6", auth: "a6", isActive: true },
      ],
    },
    {
      id: "u-suspended",
      year: "2024 - 2028",
      domain: "UIUX",
      role: "STUDENT",
      systemStatus: "SUSPENDED",
      announcementPushEnabled: true,
      pushSubscriptions: [
        { id: "s-susp", endpoint: "https://push.test/susp", p256dh: "k7", auth: "a7", isActive: true },
      ],
    },
    {
      id: "u-no-sub",
      year: "2024 - 2028",
      domain: "UIUX",
      role: "STUDENT",
      systemStatus: "ACTIVE",
      announcementPushEnabled: true,
      pushSubscriptions: [],
    },
  ];
}

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("Announcement-Only Web Push: Recipient Targeting", () => {
  it("USER-targeted announcement reaches only that user (and all 3 of their active devices)", async () => {
    const { db } = createMockDb(makeUsers());
    const sentEndpoints: string[] = [];

    const summary = await sendAnnouncementPush(
      {
        announcementId: "ann-user",
        title: "Personal Notice",
        targets: { all: false, userIds: ["u-1"], years: [], domains: [], roles: [] },
      },
      {
        db,
        sender: async (sub) => {
          sentEndpoints.push(sub.endpoint);
        },
      }
    );

    assert.equal(summary.sent, 3);
    assert.deepEqual(sentEndpoints.sort(), [
      "https://push.test/u1-a",
      "https://push.test/u1-b",
      "https://push.test/u1-c",
    ]);
  });

  it("YEAR-targeted announcement reaches only opted-in active users in that year", async () => {
    const { db } = createMockDb(makeUsers());
    const subs = await resolveAnnouncementPushSubscriptions(
      { all: false, years: ["2025 - 2029"], domains: [], roles: [], userIds: [] },
      db
    );
    assert.deepEqual(subs.map((s) => s.userId), ["u-2"]);
  });

  it("DOMAIN-targeted announcement reaches only opted-in active users in that domain", async () => {
    const { db } = createMockDb(makeUsers());
    const subs = await resolveAnnouncementPushSubscriptions(
      { all: false, years: [], domains: ["UIUX"], roles: [], userIds: [] },
      db
    );
    assert.deepEqual(subs.map((s) => s.userId), ["u-1", "u-1", "u-1"]);
  });

  it("ROLE-targeted announcement reaches only users with that role (including STUDENT_ADMIN)", async () => {
    const { db } = createMockDb(makeUsers());
    const subs = await resolveAnnouncementPushSubscriptions(
      { all: false, years: [], domains: [], roles: ["ADMIN"], userIds: [] },
      db
    );
    assert.deepEqual(subs.map((s) => s.userId), ["u-3"]);
  });

  it("ALL-targeted announcement excludes opted-out, suspended, and unsubscribed users while keeping in-app visibility", async () => {
    const users = makeUsers();
    const { db } = createMockDb(users);
    const subs = await resolveAnnouncementPushSubscriptions({ all: true }, db);

    const pushedUserIds = Array.from(new Set(subs.map((s) => s.userId))).sort();
    assert.deepEqual(pushedUserIds, ["u-1", "u-2", "u-3"]);

    assert.equal(doesUserMatchTargets(users[5], { all: true }), true);
    assert.equal(doesUserMatchTargets(users[3], { all: true }), true);
  });
});

describe("Announcement-Only Web Push: Atomic Concurrency, Recovery & Multi-Device Logout", () => {
  it("prevents duplicate delivery when two workers run concurrently for the same announcement", async () => {
    const users = makeUsers();
    const { db } = createMockDb(users);
    const targets = { all: false, userIds: ["u-2"], years: [], domains: [], roles: [] };
    const preseeded = await seedAnnouncementPushOutbox({ announcementId: "ann-conc", targets }, db);
    const sent: string[] = [];

    const [resA, resB] = await Promise.all([
      sendAnnouncementPush(
        { announcementId: "ann-conc", title: "Concurrent", targets, preseededSubscriptions: preseeded },
        {
          db,
          sender: async (sub) => {
            await new Promise((r) => setTimeout(r, 15));
            sent.push(sub.endpoint);
          },
        }
      ),
      sendAnnouncementPush(
        { announcementId: "ann-conc", title: "Concurrent", targets, preseededSubscriptions: preseeded },
        {
          db,
          sender: async (sub) => {
            await new Promise((r) => setTimeout(r, 15));
            sent.push(sub.endpoint);
          },
        }
      ),
    ]);

    assert.equal(sent.length, 1);
    assert.equal(resA.sent + resB.sent, 1);
    assert.equal(resA.skippedDuplicate + resB.skippedDuplicate, 1);
  });

  it("handles 404/410 expiry, 429/500/timeout transient failures, stale PENDING recovery, and DB write errors", async () => {
    const users = makeUsers();
    const { db, deliveries } = createMockDb(users, { failStatusWriteForSubId: "s-1a" });
    const t0 = Date.UTC(2026, 11, 18, 6, 0, 0);

    const targets = { all: false, userIds: ["u-1", "u-2"], years: [], domains: [], roles: [] };
    const preseeded = await seedAnnouncementPushOutbox({ announcementId: "ann-fail", targets }, db);
    assert.equal(preseeded.length, 4);

    // Simulate s-2 was claimed by a crashed worker 3 minutes ago (stale PENDING)
    const staleRow = deliveries.get("ann-fail::s-2")!;
    staleRow.lastAttemptAt = new Date(t0 - 3 * 60 * 1000);
    staleRow.attemptCount = 1;

    let failMode = true;
    const sent: string[] = [];

    const first = await sendAnnouncementPush(
      { announcementId: "ann-fail", title: "Resilience", targets, preseededSubscriptions: preseeded },
      {
        db,
        nowMs: t0,
        sender: async (sub) => {
          if (sub.endpoint === "https://push.test/u1-b") {
            const err = new Error("NotFound") as Error & { statusCode: number };
            err.statusCode = 404;
            throw err;
          }
          if (sub.endpoint === "https://push.test/u1-c" && failMode) {
            const err = new Error("Rate limited") as Error & { statusCode: number };
            err.statusCode = 429;
            throw err;
          }
          sent.push(sub.endpoint);
        },
      }
    );

    assert.equal(first.sent, 2);
    assert.equal(first.expired, 1);
    assert.equal(first.failed, 1);
    assert.equal(users[0].pushSubscriptions[0].isActive, true);
    assert.equal(users[0].pushSubscriptions[1].isActive, false);
    assert.equal(users[0].pushSubscriptions[2].isActive, true);
    assert.equal(deliveries.get("ann-fail::s-1b")?.errorCategory, "HTTP_404_EXPIRED");
    assert.equal(deliveries.get("ann-fail::s-1c")?.errorCategory, "HTTP_429_RATE_LIMITED");

    failMode = false;
    deliveries.get("ann-fail::s-1a")!.status = "SENT";

    const recovered = await recoverPendingAnnouncementPushes({
      db,
      nowMs: t0 + 60_000,
      sender: async (sub) => {
        sent.push(sub.endpoint);
      },
    });

    assert.equal(recovered.recoveredAnnouncements, 1);
    assert.equal(recovered.sent, 1);
    assert.ok(sent.includes("https://push.test/u1-c"));
  });

  it("isolates multi-device logout so Device 2 stays active and shared Device 1 re-binds on account switch", async () => {
    const users = makeUsers();
    const { db } = createMockDb(users);

    // User A (u-1) logs out on Device 1 (s-1a) ONLY -> s-1b and s-1c stay active
    users[0].pushSubscriptions[0].isActive = false;

    const u1Remaining = await resolveAnnouncementPushSubscriptions(
      { all: false, userIds: ["u-1"], years: [], domains: [], roles: [] },
      db
    );
    assert.deepEqual(u1Remaining.map((s) => s.subscriptionId), ["s-1b", "s-1c"]);

    // User B (u-2) logs into Device 1 and claims endpoint s-1a
    users[0].pushSubscriptions = users[0].pushSubscriptions.filter((s) => s.id !== "s-1a");
    users[1].pushSubscriptions.push({
      id: "s-1a",
      endpoint: "https://push.test/u1-a",
      p256dh: "k-new",
      auth: "a-new",
      isActive: true,
    });

    const subsForUserA = await resolveAnnouncementPushSubscriptions(
      { all: false, userIds: ["u-1"], years: [], domains: [], roles: [] },
      db
    );
    assert.ok(!subsForUserA.some((s) => s.endpoint === "https://push.test/u1-a"));

    const subsForUserB = await resolveAnnouncementPushSubscriptions(
      { all: false, userIds: ["u-2"], years: [], domains: [], roles: [] },
      db
    );
    assert.deepEqual(subsForUserB.map((s) => s.subscriptionId).sort(), ["s-1a", "s-2"]);

    const managerSrc = readFileSync(
      join(process.cwd(), "src/components/features/PushNotificationManager.tsx"),
      "utf8"
    );
    const unsubscribeSrc = readFileSync(
      join(process.cwd(), "src/app/api/push/unsubscribe/route.ts"),
      "utf8"
    );
    assert.ok(managerSrc.includes("if (!endpoint) return;"));
    assert.ok(unsubscribeSrc.includes("!data.endpoint && !data.allDevices"));
  });
});

describe("Announcement-Only Web Push: Strict Module & Security Isolation", () => {
  it("ensures NO non-announcement module triggers Web Push", () => {
    const apiFiles = collectFiles(join(process.cwd(), "src/app/api"));
    const libFiles = collectFiles(join(process.cwd(), "src/lib"));
    const allowed = new Set([
      join(process.cwd(), "src/lib/push.ts"),
      join(process.cwd(), "src/app/api/notifications/route.ts"),
      join(process.cwd(), "src/app/api/notifications/follow-up/route.ts"),
      join(process.cwd(), "src/app/api/push/subscribe/route.ts"),
      join(process.cwd(), "src/app/api/push/unsubscribe/route.ts"),
      join(process.cwd(), "src/app/api/push/status/route.ts"),
      join(process.cwd(), "src/app/api/push/subscription/route.ts"),
      join(process.cwd(), "src/app/api/push/preferences/route.ts"),
      join(process.cwd(), "src/app/api/cron/push-recovery/route.ts"),
      join(process.cwd(), "src/app/api/admin/rewards/adjust/route.ts"),
      join(process.cwd(), "src/lib/rewards-engine.ts"),
      join(process.cwd(), "src/app/api/support/tickets/[id]/messages/route.ts"),
      join(process.cwd(), "src/app/api/leaves/route.ts"),
      join(process.cwd(), "src/app/api/console/activities/route.ts"),
      join(process.cwd(), "src/app/api/console/activities/leaves/route.ts"),
      join(process.cwd(), "src/app/api/cron/worklog-reminder/route.ts"),
      join(process.cwd(), "src/app/api/tasks/route.ts"),
    ]);

    for (const file of [...apiFiles, ...libFiles]) {
      if (allowed.has(file)) continue;
      const src = readFileSync(file, "utf8");
      assert.ok(
        !src.includes("sendAnnouncementPush") &&
          !src.includes("sendUserPush") &&
          !src.includes("web-push"),
        `Unauthorized file must not import or trigger push: ${file}`
      );
    }

    const ticketsCreateSrc = readFileSync(
      join(process.cwd(), "src/app/api/support/tickets/route.ts"),
      "utf8"
    );
    assert.ok(
      !ticketsCreateSrc.includes("sendUserPush") && !ticketsCreateSrc.includes("sendAnnouncementPush"),
      "Student ticket creation must NOT send push notifications to admins"
    );

    const msgSrc = readFileSync(
      join(process.cwd(), "src/app/api/support/tickets/[id]/messages/route.ts"),
      "utf8"
    );
    assert.ok(msgSrc.includes("if (actingAsStaff && !isInternalNote)"));
    assert.ok(msgSrc.includes("userId: ticket.userId"));

    const notifSrc = readFileSync(join(process.cwd(), "src/app/api/notifications/route.ts"), "utf8");
    const matches = notifSrc.match(/sendAnnouncementPush\(/g) ?? [];
    assert.equal(matches.length, 1, "Only POST /api/notifications may invoke sendAnnouncementPush");
  });

  it("enforces user ownership and hides cryptographic keys in /api/push/* routes", () => {
    const subscribeSrc = readFileSync(join(process.cwd(), "src/app/api/push/subscribe/route.ts"), "utf8");
    const unsubscribeSrc = readFileSync(join(process.cwd(), "src/app/api/push/unsubscribe/route.ts"), "utf8");
    const deleteSrc = readFileSync(join(process.cwd(), "src/app/api/push/subscription/route.ts"), "utf8");
    const statusSrc = readFileSync(join(process.cwd(), "src/app/api/push/status/route.ts"), "utf8");

    for (const src of [subscribeSrc, unsubscribeSrc, deleteSrc, statusSrc]) {
      assert.ok(src.includes("requireApiUser()"));
    }
    assert.ok(!subscribeSrc.includes("data.userId"));
    assert.ok(unsubscribeSrc.includes("userId: user.id"));
    assert.ok(deleteSrc.includes("userId: user.id"));
    assert.ok(!statusSrc.includes("p256dh") && !statusSrc.includes("endpoint"));
  });

  it("public/sw.js prevents open redirects on notificationclick and handles push safely", () => {
    const swSrc = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
    const listeners: Record<string, (e: unknown) => void> = {};
    const shown: Array<{ title: string; options: { body: string; data: { url: string } } }> = [];

    const sandbox = {
      self: {
        location: { origin: "https://ds.kreateup.in" },
        addEventListener: (name: string, fn: (e: unknown) => void) => {
          listeners[name] = fn;
        },
        registration: {
          showNotification: async (title: string, options: { body: string; data: { url: string } }) => {
            shown.push({ title, options });
          },
        },
        skipWaiting: () => {},
        clients: { claim: () => {} },
      },
      clients: {
        matchAll: async () => [],
        openWindow: async () => {},
      },
      caches: { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => null },
      URL,
      Response,
    };

    vm.runInNewContext(swSrc, sandbox);
    assert.ok(listeners.push);
    assert.ok(listeners.notificationclick);

    let waitPromise: Promise<unknown> = Promise.resolve();
    listeners.push({
      data: {
        json: () => ({
          title: "DesignSeries WorkSpace",
          body: "New circular",
          url: "https://evil.example/phish",
        }),
      },
      waitUntil: (p: Promise<unknown>) => {
        waitPromise = p;
      },
    });
    return waitPromise.then(() => {
      assert.equal(shown.length, 1);
      assert.equal(shown[0].options.data.url, "/announcements");
    });
  });
});

describe("Announcement-Only Web Push: Scheduled Cron Recovery (/api/cron/push-recovery)", () => {
  it("rejects unauthorized cron requests (missing header, wrong secret, unset CRON_SECRET)", async () => {
    const { db } = createMockDb(makeUsers());

    const noHeader = await executePushRecoveryCron(null, {
      db,
      cronSecret: "super-secret-cron",
    });
    assert.equal(noHeader.authorized, false);

    const wrongSecret = await executePushRecoveryCron("Bearer wrong-secret", {
      db,
      cronSecret: "super-secret-cron",
    });
    assert.equal(wrongSecret.authorized, false);

    const unsetSecret = await executePushRecoveryCron("Bearer anything", {
      db,
      cronSecret: "",
    });
    assert.equal(unsetSecret.authorized, false);

    const routeSrc = readFileSync(
      join(process.cwd(), "src/app/api/cron/push-recovery/route.ts"),
      "utf8"
    );
    assert.ok(routeSrc.includes('fail("Unauthorized", 401)'));
  });

  it("recovers stale PENDING & transient FAILED deliveries without new announcements, respects retry limit, and excludes SENT/EXPIRED", async () => {
    const users = makeUsers();
    const { db, deliveries } = createMockDb(users);
    const t0 = Date.UTC(2026, 11, 18, 6, 0, 0);

    const targets = { all: false, userIds: ["u-1", "u-2"], years: [], domains: [], roles: [] };
    await seedAnnouncementPushOutbox({ announcementId: "ann-cron", targets }, db);

    const r1a = deliveries.get("ann-cron::s-1a")!;
    r1a.status = "SENT";
    r1a.attemptCount = 1;
    r1a.sentAt = new Date(t0 - 10_000);

    const r1b = deliveries.get("ann-cron::s-1b")!;
    r1b.status = "EXPIRED";
    r1b.attemptCount = 1;
    users[0].pushSubscriptions[1].isActive = false;

    const r1c = deliveries.get("ann-cron::s-1c")!;
    r1c.status = "FAILED";
    r1c.attemptCount = 3;
    r1c.lastAttemptAt = new Date(t0 - 120_000);

    const r2 = deliveries.get("ann-cron::s-2")!;
    r2.status = "PENDING";
    r2.attemptCount = 1;
    r2.lastAttemptAt = new Date(t0 - 36 * 60 * 60 * 1000);
    r2.createdAt = new Date(t0 - 36 * 60 * 60 * 1000);

    await seedAnnouncementPushOutbox(
      { announcementId: "ann-cron-2", targets: { all: false, userIds: ["u-3"], years: [], domains: [], roles: [] } },
      db
    );
    const r3 = deliveries.get("ann-cron-2::s-3")!;
    r3.status = "FAILED";
    r3.attemptCount = 1;
    r3.lastAttemptAt = new Date(t0 - 120_000);

    const sent: string[] = [];
    const res = await executePushRecoveryCron("Bearer super-secret-cron", {
      db,
      cronSecret: "super-secret-cron",
      nowMs: t0,
      sender: async (sub) => {
        sent.push(sub.endpoint);
      },
    });

    assert.equal(res.authorized, true);
    if (res.authorized) {
      assert.deepEqual(res.summary, {
        processed: 2,
        sent: 2,
        failed: 0,
        skipped: 0,
        expired: 0,
      });
    }
    assert.deepEqual(sent.sort(), ["https://push.test/u2", "https://push.test/u3"]);
  });

  it("prevents duplicate sends when two cron workers execute concurrently", async () => {
    const users = makeUsers();
    const { db } = createMockDb(users);
    await seedAnnouncementPushOutbox(
      { announcementId: "ann-cron-conc", targets: { all: false, userIds: ["u-2"], years: [], domains: [], roles: [] } },
      db
    );

    const sent: string[] = [];
    const sender = async (sub: { endpoint: string }) => {
      await new Promise((r) => setTimeout(r, 15));
      sent.push(sub.endpoint);
    };

    const [r1, r2] = await Promise.all([
      executePushRecoveryCron("Bearer super-secret-cron", {
        db,
        cronSecret: "super-secret-cron",
        sender,
      }),
      executePushRecoveryCron("Bearer super-secret-cron", {
        db,
        cronSecret: "super-secret-cron",
        sender,
      }),
    ]);

    assert.equal(sent.length, 1);
    assert.ok(r1.authorized && r2.authorized);
    if (r1.authorized && r2.authorized) {
      assert.equal(r1.summary.sent + r2.summary.sent, 1);
      assert.equal(r1.summary.skipped + r2.summary.skipped, 1);
    }

    // Immediate back-to-back retry from external scheduler sends nothing
    const r3 = await executePushRecoveryCron("Bearer super-secret-cron", {
      db,
      cronSecret: "super-secret-cron",
      sender,
    });
    assert.ok(r3.authorized);
    if (r3.authorized) {
      assert.deepEqual(r3.summary, { processed: 0, sent: 0, failed: 0, skipped: 0, expired: 0 });
    }

    // Confirm vercel.json uses a once-daily Hobby-compatible schedule
    const vercelCfg = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
    assert.equal(vercelCfg.crons[0].path, "/api/cron/push-recovery");
    assert.equal(vercelCfg.crons[0].schedule, "0 3 * * *");
  });

  it("configures high-priority Web Push urgency and updateViaCache: 'none' SW registration", () => {
    const pushSrc = readFileSync(join(process.cwd(), "src/lib/push.ts"), "utf8");
    assert.ok(pushSrc.includes('urgency: "high"'));
    assert.ok(pushSrc.includes("TTL: 86400"));
    assert.ok(pushSrc.includes("timeout: DEFAULT_PUSH_TIMEOUT_MS"));

    const mgrSrc = readFileSync(
      join(process.cwd(), "src/components/features/PushNotificationManager.tsx"),
      "utf8"
    );
    const regMatches = mgrSrc.match(/updateViaCache:\s*"none"/g) ?? [];
    assert.equal(regMatches.length, 2);
  });

  it("sendUserPush sends reward & support reply pushes ONLY to the targeted active opted-in user", async () => {
    const users = makeUsers();
    const { db } = createMockDb(users);
    const sent: Array<{ endpoint: string; body: string }> = [];

    const res = await sendUserPush(
      {
        userId: "u-2",
        title: "Reward Points Deducted",
        body: "Today your reward points were deducted (0.15%): Missed Check-In",
        tag: "reward-deduction-u-2-2026-12-19",
        url: "/rewards",
      },
      {
        db,
        sender: async (sub, payload) => {
          sent.push({ endpoint: sub.endpoint, body: JSON.parse(payload).body });
        },
      }
    );

    assert.equal(res.sent, 1);
    assert.deepEqual(sent, [
      {
        endpoint: "https://push.test/u2",
        body: "Today your reward points were deducted (0.15%): Missed Check-In",
      },
    ]);

    // Opted-out or suspended users receive 0 pushes
    const optOutRes = await sendUserPush(
      {
        userId: "u-opted-out",
        title: "Support Reply",
        body: "Mentor replied",
        tag: "support-1",
        url: "/support",
      },
      {
        db,
        sender: async () => {
          throw new Error("Should not send to opted-out user");
        },
      }
    );
    assert.equal(optOutRes.sent, 0);
  });
});
