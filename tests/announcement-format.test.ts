import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { stripAnnouncementFormatting } from "../src/lib/announcement-format";

const root = process.cwd();

test("stripAnnouncementFormatting strips bold and color markers cleanly", () => {
  const input =
    "Hello **[color=#D93025]Urgent Notice[/color]** please check [color=#1A73E8]My Skills[/color] today.";
  assert.equal(
    stripAnnouncementFormatting(input),
    "Hello Urgent Notice please check My Skills today."
  );
});

test("Admin and student announcements sort newest-first and remove pin option", () => {
  const adminPage = fs.readFileSync(
    path.join(root, "src/app/(portal)/console/announcements/page.tsx"),
    "utf8"
  );
  assert.equal(adminPage.includes('orderBy: [{ createdAt: "desc" }]'), true);
  assert.equal(adminPage.includes('label="Pinned"'), false);

  const queries = fs.readFileSync(path.join(root, "src/lib/queries.ts"), "utf8");
  assert.equal(queries.includes('orderBy: [{ createdAt: "desc" }]'), true);

  const consoleUi = fs.readFileSync(
    path.join(root, "src/app/(portal)/console/announcements/AnnouncementConsole.tsx"),
    "utf8"
  );
  assert.equal(consoleUi.includes('id="a-pinned"'), false);
  assert.equal(consoleUi.includes("line-clamp-3"), true);
  assert.equal(consoleUi.includes("Show more"), true);
  assert.equal(consoleUi.includes("AnnouncementRichEditor"), true);
  assert.equal(consoleUi.includes("FollowUpDialog"), true);

  const richEditor = fs.readFileSync(
    path.join(root, "src/components/features/AnnouncementRichEditor.tsx"),
    "utf8"
  );
  assert.equal(richEditor.includes("ANNOUNCEMENT_TEXT_COLORS"), true);
  assert.equal(richEditor.includes("contentEditable"), true);

  const followUpApi = fs.readFileSync(
    path.join(root, "src/app/api/notifications/follow-up/route.ts"),
    "utf8"
  );
  assert.equal(followUpApi.includes("notificationRead.deleteMany"), true);
  assert.equal(followUpApi.includes("doesUserMatchTargets"), true);
});
