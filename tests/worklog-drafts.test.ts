import assert from "node:assert/strict";
import test from "node:test";

import { findUnsentDraftDates } from "../src/lib/worklog-drafts";

function storageOf(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
}
const written = JSON.stringify({ s1: "Built the login page" });

test("reports written drafts that never reached the server, newest first", () => {
  const storage = storageOf({
    "kup-worklog-draft-2026-12-21": written,
    "kup-worklog-draft-2026-12-22": written,
    "kup-worklog-draft-2026-12-20": written,
    "another-key": written,
  });
  assert.deepEqual(findUnsentDraftDates(storage, new Set(["2026-12-20"]), "2026-12-23"), [
    "2026-12-22",
    "2026-12-21",
  ]);
});

test("ignores blank, corrupt, old and future drafts", () => {
  const storage = storageOf({
    "kup-worklog-draft-2026-12-23": JSON.stringify({ s1: "  ", s2: "" }),
    "kup-worklog-draft-2026-12-22": "{broken",
    "kup-worklog-draft-2026-12-01": written,
    "kup-worklog-draft-2026-12-24": written,
  });
  assert.deepEqual(findUnsentDraftDates(storage, new Set(), "2026-12-23"), []);
});
