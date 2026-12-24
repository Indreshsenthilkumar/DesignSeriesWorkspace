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
    rotatedAt: new Date(NOW - 5_000) as Date | string | null,
    autoRotateSec: 0,
  };

  it("matches an active session within the strict 20-second window", async () => {
    const active = { ...base, id: "active", token: "111111" };
    assert.equal((await findSessionForCode([active], "111111", TODAY, NOW, secretFor))?.id, "active");
    assert.equal(await findSessionForCode([active], "999999", TODAY, NOW, secretFor), null);
  });

  it("rejects any session older than 20 seconds (no static fallback)", async () => {
    const expired = { ...base, id: "expired", token: "111111", rotatedAt: new Date(NOW - 20_001) };
    assert.equal(await findSessionForCode([expired], "111111", TODAY, NOW, secretFor), null);

    const noTimestamp = { ...base, id: "static", token: "111111", rotatedAt: null };
    assert.equal(await findSessionForCode([noTimestamp], "111111", TODAY, NOW, secretFor), null);
  });

  it("rejects previousToken immediately once replaced", async () => {
    const replaced = { ...base, id: "rep", token: "333333", previousToken: "111111" };
    assert.equal(await findSessionForCode([replaced], "111111", TODAY, NOW, secretFor), null);
    assert.equal((await findSessionForCode([replaced], "333333", TODAY, NOW, secretFor))?.id, "rep");
  });

  it("prefers today's session over an older one with the same code", async () => {
    const yesterday = { ...base, id: "old", token: "111111", date: "2026-12-14" };
    const todayS = { ...base, id: "new", token: "111111" };
    assert.equal((await findSessionForCode([yesterday, todayS], "111111", TODAY, NOW, secretFor))?.id, "new");
    assert.equal((await findSessionForCode([yesterday], "111111", TODAY, NOW, secretFor))?.id, "old");
  });
});
