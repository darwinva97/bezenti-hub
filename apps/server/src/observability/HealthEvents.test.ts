import { assert, it } from "@effect/vitest";

import { pausesIn, stallLogPathOf } from "./HealthEvents.ts";

it("reads the pauses and stalls of the window from the monitor's log, newest first", () => {
  const log = [
    JSON.stringify({ time: "2026-01-01T00:00:00.000Z", kind: "pause", pausedMs: 9000 }),
    JSON.stringify({ time: "2026-01-02T10:00:00.000Z", kind: "pause", pausedMs: 25_300.4 }),
    "not json",
    JSON.stringify({
      time: "2026-01-02T11:00:00.000Z",
      delayMaxMs: 5100,
      utilization: 0.9,
      cpuUserMs: 1200.4,
      cpuSystemMs: 300,
      rssMb: 812,
      majorPageFaults: 0,
      windowMs: 30_012,
      throttledMs: 4000,
    }),
    JSON.stringify({ time: "2026-01-02T12:00:00.000Z" }),
    "",
  ].join("\n");
  assert.deepEqual(pausesIn(log, "2026-01-02T00:00:00.000Z"), [
    {
      at: "2026-01-02T11:00:00.000Z",
      kind: "stall",
      ms: 5100,
      cpuMs: 1500,
      windowMs: 30_012,
      throttledMs: 4000,
      rssMb: 812,
      majorPageFaults: 0,
    },
    { at: "2026-01-02T10:00:00.000Z", kind: "pause", ms: 25_300 },
  ]);
  assert.deepEqual(pausesIn("", "2026-01-02T00:00:00.000Z"), []);
});

it("finds the monitor's log next to the trace file", () => {
  assert.equal(
    stallLogPathOf("/data/logs/server.trace.ndjson"),
    "/data/logs/event-loop-stalls.ndjson",
  );
});
