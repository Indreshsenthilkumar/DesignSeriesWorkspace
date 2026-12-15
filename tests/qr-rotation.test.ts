import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  rotatingCodeAt,
  rotatingCodeForWindow,
  rotationWindow,
  secondsUntilNextRotation,
} from "../src/lib/qr-rotation";
import { QR_GRACE_WINDOW_MS, findSessionForCode } from "../src/lib/qr-session-match";

// Independent reference implementation using node:crypto, to prove the WebCrypto
// version (which runs in the admin's browser) yields byte-identical codes.
function referenceCode(secretHex: string, window: number): string {
  const sig = createHmac("sha256", Buffer.from(secretHex, "hex")).update(`w:${window}`).digest();
  const o = sig[sig.length - 1] & 0x0f;
  const bin = ((sig[o] & 0x7f) << 24) | (sig[o + 1] << 16) | (sig[o + 2] << 8) | sig[o + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

const SECRET = createHmac("sha256", "test-secret-of-at-least-32-characters!!")
  .update("checkin-qr:session123:482915")
  .digest("hex");

describe("Rotating check-in QR codes", () => {
  it("matches the node:crypto reference for many windows and always yields 6 digits", async () => {
    for (let w = 170_000_000; w < 170_000_200; w++) {
      const code = await rotatingCodeForWindow(SECRET, w);
      assert.match(code, /^\d{6}$/);
      assert.equal(code, referenceCode(SECRET, w));
    }
  });

  it("keeps the same code within a window and changes it across windows", async () => {
    const period = 10;
    const start = 1_765_000_000_000; // aligned to a 10s boundary
    const a = await rotatingCodeAt(SECRET, period, start);
    const b = await rotatingCodeAt(SECRET, period, start + 9_999);
    const c = await rotatingCodeAt(SECRET, period, start + 10_000);
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(rotationWindow(period, start) + 1, rotationWindow(period, start + 10_000));
  });

  it("produces different codes for different session secrets", async () => {
    const other = createHmac("sha256", "test-secret-of-at-least-32-characters!!")
      .update("checkin-qr:session124:482915")
      .digest("hex");
    const w = rotationWindow(30, 1_765_000_000_000);
    assert.notEqual(await rotatingCodeForWindow(SECRET, w), await rotatingCodeForWindow(other, w));
  });

  it("counts down to the next rotation", () => {
    assert.equal(secondsUntilNextRotation(10, 1_765_000_000_000), 10);
    assert.equal(secondsUntilNextRotation(10, 1_765_000_000_001), 10);
    assert.equal(secondsUntilNextRotation(10, 1_765_000_009_500), 1);
    assert.equal(secondsUntilNextRotation(30, 1_765_000_035_000), 15); // 1_765_000_020_000 is 30s-aligned
  });
});

describe("QR scan session matching", () => {
  const NOW = 1_765_000_020_000; // 30s-aligned
  const TODAY = "2026-12-15";
  const secretFor = () => SECRET;
  const base = {
    date: TODAY,
    type: "CHECK_IN",
    previousToken: null as string | null,
    rotatedAt: null as Date | string | null,
  };
  const staticSession = { ...base, id: "static", token: "111111", autoRotateSec: 0 };
  const rotating = { ...base, id: "rot", token: "222222", autoRotateSec: 10 };

  it("matches a static session by its token", async () => {
    assert.equal((await findSessionForCode([staticSession], "111111", TODAY, NOW, secretFor))?.id, "static");
    assert.equal(await findSessionForCode([staticSession], "999999", TODAY, NOW, secretFor), null);
  });

  it("honours a static session's previous token only within the grace window", async () => {
    const s = { ...staticSession, token: "333333", previousToken: "111111", rotatedAt: new Date(NOW - 5_000) };
    assert.equal((await findSessionForCode([s], "111111", TODAY, NOW, secretFor))?.id, "static");
    const old = { ...s, rotatedAt: new Date(NOW - QR_GRACE_WINDOW_MS - 1).toISOString() };
    assert.equal(await findSessionForCode([old], "111111", TODAY, NOW, secretFor), null);
  });

  it("accepts the live, previous and next rotating codes but not older ones", async () => {
    const w = rotationWindow(10, NOW);
    for (const delta of [0, -1, 1]) {
      const code = await rotatingCodeForWindow(SECRET, w + delta);
      assert.equal((await findSessionForCode([rotating], code, TODAY, NOW, secretFor))?.id, "rot", `delta ${delta}`);
    }
    const stale = await rotatingCodeForWindow(SECRET, w - 3);
    assert.equal(await findSessionForCode([rotating], stale, TODAY, NOW, secretFor), null);
  });

  it("rejects a rotating session's base token when no legacy console is rotating it", async () => {
    assert.equal(await findSessionForCode([rotating], "222222", TODAY, NOW, secretFor), null);
    const quiet = { ...rotating, rotatedAt: new Date(NOW - 60_000) };
    assert.equal(await findSessionForCode([quiet], "222222", TODAY, NOW, secretFor), null);
  });

  it("keeps a legacy (pre-release) console working while it is actively rotating", async () => {
    const legacy = { ...rotating, previousToken: "444444", rotatedAt: new Date(NOW - 4_000).toISOString() };
    assert.equal((await findSessionForCode([legacy], "222222", TODAY, NOW, secretFor))?.id, "rot");
    assert.equal((await findSessionForCode([legacy], "444444", TODAY, NOW, secretFor))?.id, "rot");
  });

  it("prefers today's session over an older one with the same code", async () => {
    const yesterday = { ...staticSession, id: "old", date: "2026-12-14" };
    const todayS = { ...staticSession, id: "new" };
    assert.equal((await findSessionForCode([yesterday, todayS], "111111", TODAY, NOW, secretFor))?.id, "new");
    // An older-day match is still returned so the route can say "wrong date".
    assert.equal((await findSessionForCode([yesterday], "111111", TODAY, NOW, secretFor))?.id, "old");
  });
});
