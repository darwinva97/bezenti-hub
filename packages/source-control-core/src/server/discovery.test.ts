import { describe, expect, it } from "vite-plus/test";
import { credentialSourceOf } from "./discovery.ts";

const reference = { provider: "vault", reference: "forge/token" } as never;

describe("credentialSourceOf", () => {
  it.each([
    ["a saved literal", { saved: "t", resolved: "t", status: "unknown" }, "settings"],
    [
      "a resolved secret reference",
      { saved: reference, resolved: "t", status: "unknown" },
      "secret-provider",
    ],
    [
      "an unreadable reference falls through to the environment",
      { saved: reference, resolved: reference, environmentVariable: true, status: "unknown" },
      "environment-variable",
    ],
    ["the CLI login", { status: "authenticated" }, "cli-login"],
    ["nothing", { status: "unauthenticated" }, "none"],
    ["an unverified CLI", { status: "unknown" }, undefined],
  ] as const)("reports %s", (_name, input, expected) => {
    expect(credentialSourceOf(input)).toBe(expected);
  });
});
