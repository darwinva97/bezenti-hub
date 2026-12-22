import { assert, describe, it } from "@effect/vitest";

import { type EventLoopReadings, makeLagTracker, pauseMs } from "./EventLoopMonitor.ts";

const stalled: EventLoopReadings = {
  delayMaxMs: 4_950,
  activeMs: 6_200,
  utilization: 0.176,
  usage: {
    userCPUTime: 310_400,
    systemCPUTime: 95_600,
    majorPageFault: 8_412,
    minorPageFault: 20_031,
    involuntaryContextSwitches: 57,
  },
  rssBytes: 1536 * 1024 * 1024,
  heapUsedBytes: 512 * 1024 * 1024,
  elapsedMs: 30_000,
  loadAverage: 219.43,
  cpuCount: 18,
};

describe("makeLagTracker", () => {
  it("reports a stall that starts right after an on-demand sample", () => {
    const lag = makeLagTracker(1_000, 0);
    for (let now = 1_000; now <= 20_000; now += 1_000) lag.tick(now);
    // A connecting client samples, then the loop blocks until the scheduled sample runs.
    assert.strictEqual(lag.take(20_000), 0);
    assert.strictEqual(lag.take(35_200), 14_200);
    lag.tick(35_210);
    assert.strictEqual(lag.take(36_000), 0);
  });

  it("tells a gap the process was not run from a stall and from a quiet interval", () => {
    assert.strictEqual(pauseMs({ ...stalled, delayMaxMs: 25_600, activeMs: 400 }), 25_600);
    assert.isUndefined(pauseMs(stalled));
    assert.isUndefined(pauseMs({ ...stalled, delayMaxMs: 200, activeMs: 50 }));
  });
});
