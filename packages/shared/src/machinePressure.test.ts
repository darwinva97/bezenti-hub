import type { EnvironmentHostResources } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { environmentPressure, machinePressure, READING_STALE_AFTER_MS } from "./machinePressure.ts";

const GB = 1_000_000_000;
const NOW = 1_800_000_000_000;

/** A calm 16 GB, 8-core machine with a 500 GB disk, sampled now; override what a case needs. */
const reading = (
  overrides: {
    readonly availableMemoryBytes?: number;
    readonly totalMemoryBytes?: number;
    readonly loadAverage?: number | null;
    readonly cpuCount?: number;
    readonly sampledAt?: number;
    readonly disk?: EnvironmentHostResources["disk"];
    readonly omitLoad?: boolean;
  } = {},
): EnvironmentHostResources => ({
  hostResources: {
    sampledAt: overrides.sampledAt ?? NOW,
    cpuUtilization: 0.4,
    cpuCount: overrides.cpuCount ?? 8,
    availableMemoryBytes: overrides.availableMemoryBytes ?? 8 * GB,
    totalMemoryBytes: overrides.totalMemoryBytes ?? 16 * GB,
    ...(overrides.omitLoad === true
      ? {}
      : { loadAverage: overrides.loadAverage === undefined ? 2 : overrides.loadAverage }),
  },
  disk:
    overrides.disk === undefined
      ? { totalBytes: 500 * GB, availableBytes: 200 * GB }
      : overrides.disk,
});

describe("machinePressure", () => {
  it("grades each resource against its thresholds, critical reasons first", () => {
    const cases: ReadonlyArray<
      readonly [name: string, EnvironmentHostResources, level: string, kinds: ReadonlyArray<string>]
    > = [
      ["calm", reading(), "none", []],
      ["memory at 90% used", reading({ availableMemoryBytes: 1.6 * GB }), "high", ["memory"]],
      ["memory at 95% used", reading({ availableMemoryBytes: 0.8 * GB }), "critical", ["memory"]],
      // 500 GB disk: the 20 GB / 5 GB sizes are smaller than the shares.
      [
        "large disk under 20 GB free",
        reading({ disk: { totalBytes: 500 * GB, availableBytes: 19 * GB } }),
        "high",
        ["disk"],
      ],
      [
        "large disk under 5 GB free",
        reading({ disk: { totalBytes: 500 * GB, availableBytes: 4 * GB } }),
        "critical",
        ["disk"],
      ],
      // 40 GB disk: the 15% / 5% shares are smaller than the sizes.
      [
        "small disk with 10 GB free is fine",
        reading({ disk: { totalBytes: 40 * GB, availableBytes: 10 * GB } }),
        "none",
        [],
      ],
      [
        "small disk under 15% free",
        reading({ disk: { totalBytes: 40 * GB, availableBytes: 5 * GB } }),
        "high",
        ["disk"],
      ],
      ["load 1.5 per core", reading({ loadAverage: 12 }), "high", ["cpu"]],
      ["load 3 per core", reading({ loadAverage: 24 }), "critical", ["cpu"]],
      [
        "high disk and critical memory",
        reading({
          availableMemoryBytes: 0.5 * GB,
          disk: { totalBytes: 500 * GB, availableBytes: 10 * GB },
        }),
        "critical",
        ["memory", "disk"],
      ],
      [
        "high memory and critical CPU",
        reading({ availableMemoryBytes: 1.2 * GB, loadAverage: 30 }),
        "critical",
        ["cpu", "memory"],
      ],
    ];
    for (const [name, resources, level, kinds] of cases) {
      const pressure = machinePressure(resources, NOW);
      expect({ name, level: pressure.level }).toEqual({ name, level });
      expect({ name, kinds: pressure.reasons.map((reason) => reason.kind) }).toEqual({
        name,
        kinds,
      });
    }
  });

  it("says what is short with figures", () => {
    const pressure = machinePressure(
      reading({ availableMemoryBytes: 0.8 * GB, loadAverage: 13 }),
      NOW,
    );
    expect(pressure.reasons.map((reason) => reason.text)).toEqual([
      "Memory almost full: 15.2 of 16.0 GB used",
      "CPU overloaded: load 13.0 on 8 cores",
    ]);
    expect(pressure.load).toBe(
      "memory 15.2 of 16.0 GB used (critical), disk 200.0 GB free of 500.0 GB, cpu load 13.0 on 8 cores (high)",
    );
  });

  it("is unknown without a fresh reading, never fine or short", () => {
    expect(machinePressure(null, NOW)).toEqual({ level: "unknown", reasons: [], load: null });
    // A stale reading of a full machine is not a warning either.
    const stale = reading({
      availableMemoryBytes: 0.1 * GB,
      sampledAt: NOW - READING_STALE_AFTER_MS - 1,
    });
    expect(machinePressure(stale, NOW).level).toBe("unknown");
    // A clock running ahead is not staleness.
    expect(machinePressure(reading({ sampledAt: NOW + 60_000 }), NOW).level).toBe("none");
  });

  it("is unknown when a resource is unreported and nothing else is short", () => {
    for (const resources of [
      reading({ disk: null }),
      reading({ loadAverage: null }),
      reading({ omitLoad: true }),
      reading({ totalMemoryBytes: 0, availableMemoryBytes: 0 }),
    ]) {
      expect(machinePressure(resources, NOW).level).toBe("unknown");
    }
    const noLoad = machinePressure(
      reading({ omitLoad: true, availableMemoryBytes: 0.5 * GB }),
      NOW,
    );
    expect(noLoad.level).toBe("critical");
    expect(noLoad.load).toContain("cpu not reported");
  });
});

describe("environmentPressure", () => {
  const full = reading({ availableMemoryBytes: 0.5 * GB });

  it("ignores the last reading of a machine that is not online, except the Hub machine", () => {
    expect(
      environmentPressure({ kind: "external", status: "offline", resources: full }, NOW).level,
    ).toBe("unknown");
    expect(
      environmentPressure({ kind: "sandbox", status: "stopped", resources: full }, NOW).level,
    ).toBe("unknown");
    expect(
      environmentPressure({ kind: "external", status: "online", resources: full }, NOW).level,
    ).toBe("critical");
    expect(
      environmentPressure({ kind: "hub", status: "offline", resources: full }, NOW).level,
    ).toBe("critical");
  });
});
