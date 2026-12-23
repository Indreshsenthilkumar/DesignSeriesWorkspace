import assert from "node:assert/strict";
import test from "node:test";

import { CheckInServiceError, withScanRetry } from "../src/lib/checkin-service";

const clash = (code: string) => Object.assign(new Error("clash"), { code });

test("a scan that clashes with other scans is retried until it is saved", async () => {
  let runs = 0;
  const result = await withScanRetry(async () => {
    runs += 1;
    if (runs < 3) throw clash(runs === 1 ? "P2034" : "P2002");
    return "saved";
  });
  assert.equal(result, "saved");
  assert.equal(runs, 3);
});

test("a refused scan is reported straight away, without retrying", async () => {
  let runs = 0;
  await assert.rejects(
    withScanRetry(async () => {
      runs += 1;
      throw new CheckInServiceError(409, "Already checked in");
    }),
    /Already checked in/
  );
  assert.equal(runs, 1);
});

test("a scan that keeps clashing fails in the end", async () => {
  let runs = 0;
  await assert.rejects(withScanRetry(async () => { runs += 1; throw clash("P2034"); }), /clash/);
  assert.equal(runs, 6);
});
