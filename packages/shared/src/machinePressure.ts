// Whether a machine is short of memory, disk or CPU, from the readings it reports to the Hub. Web
// notices and the agents' machine list share it so they agree. A missing or stale reading is
// unknown: never fine, never pressure.
import type { EnvironmentHostResources, HubEnvironmentSummary } from "@t3tools/contracts";

export type MachinePressureLevel = "none" | "high" | "critical";
export type MachinePressureKind = "memory" | "disk" | "cpu";

const GB = 1_000_000_000;

/** Share of memory in use from which a machine is short of it. */
export const MEMORY_HIGH_USED_SHARE = 0.9;
export const MEMORY_CRITICAL_USED_SHARE = 0.95;
/**
 * Free disk below the smaller of a share and a size: a small disk warns by share, a large one
 * only once few gigabytes are left.
 */
export const DISK_HIGH_FREE_SHARE = 0.15;
export const DISK_HIGH_FREE_BYTES = 20 * GB;
export const DISK_CRITICAL_FREE_SHARE = 0.05;
export const DISK_CRITICAL_FREE_BYTES = 5 * GB;
/** One-minute load average per core: more work waiting than the cores can run. */
export const CPU_HIGH_LOAD_PER_CORE = 1.5;
export const CPU_CRITICAL_LOAD_PER_CORE = 3;
/** Machines report every 10 seconds; a reading older than this says nothing about now. */
export const READING_STALE_AFTER_MS = 2 * 60_000;

export const MACHINE_PRESSURE_LABELS: Record<MachinePressureKind, string> = {
  memory: "Memory almost full",
  disk: "Disk almost full",
  cpu: "CPU overloaded",
};

export interface MachinePressureReason {
  readonly kind: MachinePressureKind;
  readonly level: "high" | "critical";
  /** «Memory almost full: 15.2 of 16.0 GB used». */
  readonly text: string;
}

export interface MachinePressure {
  /**
   * The worst reason's level; `none` only when every resource was read and none is short;
   * `unknown` when there is no fresh reading or a resource went unreported.
   */
  readonly level: MachinePressureLevel | "unknown";
  /** What is short, critical first. */
  readonly reasons: ReadonlyArray<MachinePressureReason>;
  /** Every reading in one line, for agents; null without a fresh reading. */
  readonly load: string | null;
}

const UNKNOWN: MachinePressure = { level: "unknown", reasons: [], load: null };

const gb = (bytes: number) => (bytes / GB).toFixed(1);

function grade(value: number, high: number, critical: number): MachinePressureLevel {
  if (value >= critical) return "critical";
  return value >= high ? "high" : "none";
}

/** The machine's pressure from its last reading, as of `nowMs`. */
export function machinePressure(
  resources: EnvironmentHostResources | null | undefined,
  nowMs: number,
): MachinePressure {
  if (resources == null) return UNKNOWN;
  const host = resources.hostResources;
  // Old or without a time: unknown. A reading from the machine's future is its clock running
  // ahead, not staleness.
  if (!(nowMs - host.sampledAt <= READING_STALE_AFTER_MS)) return UNKNOWN;

  const readings: Array<{
    readonly kind: MachinePressureKind;
    readonly level: MachinePressureLevel | "unknown";
    readonly detail: string | null;
  }> = [];

  if (host.totalMemoryBytes > 0) {
    const used = Math.max(0, host.totalMemoryBytes - host.availableMemoryBytes);
    readings.push({
      kind: "memory",
      level: grade(
        used / host.totalMemoryBytes,
        MEMORY_HIGH_USED_SHARE,
        MEMORY_CRITICAL_USED_SHARE,
      ),
      detail: `${gb(used)} of ${gb(host.totalMemoryBytes)} GB used`,
    });
  } else {
    readings.push({ kind: "memory", level: "unknown", detail: null });
  }

  const disk = resources.disk;
  if (disk !== null && disk.totalBytes > 0) {
    const free = disk.availableBytes;
    const below = (share: number, bytes: number) => free < Math.min(disk.totalBytes * share, bytes);
    readings.push({
      kind: "disk",
      level: below(DISK_CRITICAL_FREE_SHARE, DISK_CRITICAL_FREE_BYTES)
        ? "critical"
        : below(DISK_HIGH_FREE_SHARE, DISK_HIGH_FREE_BYTES)
          ? "high"
          : "none",
      detail: `${gb(free)} GB free of ${gb(disk.totalBytes)} GB`,
    });
  } else {
    readings.push({ kind: "disk", level: "unknown", detail: null });
  }

  const loadAverage = host.loadAverage ?? null;
  if (loadAverage !== null && host.cpuCount > 0) {
    readings.push({
      kind: "cpu",
      level: grade(loadAverage / host.cpuCount, CPU_HIGH_LOAD_PER_CORE, CPU_CRITICAL_LOAD_PER_CORE),
      detail: `load ${loadAverage.toFixed(1)} on ${host.cpuCount} cores`,
    });
  } else {
    readings.push({ kind: "cpu", level: "unknown", detail: null });
  }

  const reasons = (["critical", "high"] as const).flatMap((shown) =>
    readings
      .filter((reading) => reading.level === shown)
      .map((reading): MachinePressureReason => ({
        kind: reading.kind,
        level: shown,
        text: `${MACHINE_PRESSURE_LABELS[reading.kind]}: ${reading.detail}`,
      })),
  );
  const level =
    reasons[0]?.level ??
    (readings.every((reading) => reading.level === "none") ? "none" : "unknown");
  const load = readings
    .map((reading) =>
      reading.detail === null
        ? `${reading.kind} not reported`
        : `${reading.kind} ${reading.detail}${reading.level === "high" || reading.level === "critical" ? ` (${reading.level})` : ""}`,
    )
    .join(", ");
  return { level, reasons, load };
}

/**
 * A listed machine's pressure: the Hub machine always reads its own; any other only while it is
 * online, since a machine that is gone keeps its last reading.
 */
export function environmentPressure(
  environment: Pick<HubEnvironmentSummary, "kind" | "status" | "resources">,
  nowMs: number,
): MachinePressure {
  if (environment.kind !== "hub" && environment.status !== "online") return UNKNOWN;
  return machinePressure(environment.resources, nowMs);
}
