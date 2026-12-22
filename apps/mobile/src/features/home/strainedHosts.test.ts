import { CALM_HOST_PRESSURE, EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { strainedHosts } from "./strainedHosts";

const hub = EnvironmentId.make("hub");
const warned = (view: { readonly isOwner?: boolean } | null, phase = "connected") =>
  strainedHosts({
    configs: new Map([
      [
        hub,
        {
          environment: { label: "Hub", capabilities: { threadForceStop: true } },
          hostPressure: { ...CALM_HOST_PRESSURE, cpu: "severe" as const },
        },
      ],
    ]),
    presentations: new Map([[hub, { connection: { phase } }]]),
    selections: new Map([[hub, { view }]]),
    dismissals: [],
    now: 0,
  }).map((host) => [host.label, host.kinds, host.canForceStop]);

it("warns only the Owner about the Hub machine", () => {
  expect(warned({ isOwner: true })).toEqual([["Hub", ["cpu"], true]]);
  expect(warned({ isOwner: false })).toEqual([]);
  expect(warned({})).toEqual([]);
  expect(warned(null)).toEqual([]);
});

it("does not warn from a disconnected machine's last sample", () => {
  expect(warned({ isOwner: true }, "reconnecting")).toEqual([]);
});
