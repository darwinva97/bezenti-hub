import {
  EnvironmentAuthInvalidError,
  EnvironmentId,
  ORCHESTRATION_PROTOCOL_VERSION,
  type ExecutionEnvironmentDescriptor,
} from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import { orchestrationProtocolCompatibilityError } from "./compatibility.ts";
import { presentConnectionDiagnosis } from "./diagnosis.ts";
import { mapRemoteEnvironmentError } from "./errors.ts";
import {
  AVAILABLE_CONNECTION_STATE,
  ConnectionBlockedError,
  type ConnectionAttemptError,
  type SupervisorConnectionState,
} from "./model.ts";
import { RemoteEnvironmentAuthFetchError } from "../rpc/http.ts";

const backoff = (lastFailure: ConnectionAttemptError): SupervisorConnectionState => ({
  ...AVAILABLE_CONNECTION_STATE,
  desired: true,
  network: "online",
  phase: "backoff",
  attempt: 3,
  lastFailure,
  retryAt: Date.UTC(2026, 9, 19, 12, 0, 30),
});

const unreachable = () =>
  mapRemoteEnvironmentError(
    new RemoteEnvironmentAuthFetchError({ message: "Failed to fetch", cause: new TypeError() }),
  );

const diagnose = (state: SupervisorConnectionState) =>
  presentConnectionDiagnosis({ hostLabel: "Mac mini", state });

const results = (state: SupervisorConnectionState) =>
  diagnose(state)?.hops.map((hop) => `${hop.hop}:${hop.result}`);

describe("presentConnectionDiagnosis", () => {
  it("names a host that runs an older T3 Code, without offering to update it", () => {
    const descriptor = (orchestrationProtocolVersion: number): ExecutionEnvironmentDescriptor => ({
      environmentId: EnvironmentId.make("environment-remote"),
      label: "Mac mini",
      platform: { os: "darwin", arch: "arm64" },
      serverVersion: "9.0.0",
      orchestrationProtocolVersion,
      capabilities: { repositoryIdentity: true },
    });
    const older = orchestrationProtocolCompatibilityError(
      descriptor(ORCHESTRATION_PROTOCOL_VERSION - 1),
    );
    const newer = orchestrationProtocolCompatibilityError(
      descriptor(ORCHESTRATION_PROTOCOL_VERSION + 1),
    );
    if (older === null || newer === null) throw new Error("expected both to be blocked");
    expect(diagnose(backoff(older))?.headline).toBe("Mac mini runs an older T3 Code");
    expect(diagnose(backoff(newer))?.headline).not.toBe("Mac mini runs an older T3 Code");
  });

  it("names T3 Code on the host when it does not answer", () => {
    const state = backoff(unreachable());
    expect(diagnose(state)?.headline).toBe("T3 Code on Mac mini did not answer");
    expect(results(state)).toEqual(["device:ok", "server:failed"]);
    expect(diagnose(state)?.retryAttempt).toBe(3);
    expect(
      diagnose({ ...state, phase: "connecting", attempt: 4, retryAt: null })?.retryAttempt,
    ).toBe(4);
    expect(diagnose({ ...state, phase: "offline", retryAt: null })?.retryAttempt).toBeNull();
  });

  it.each([
    {
      reason: "authentication" as const,
      headline: "T3 Code on Mac mini did not accept this device",
      firstStep: "Sign in to Mac mini again. Its sign-in for this device has ended.",
    },
    {
      reason: "permission" as const,
      headline: "Your account has no access to T3 Code on Mac mini",
      firstStep: "Ask an admin of Mac mini for access, then sign in again.",
    },
  ])("offers to sign in again when the host rejects the $reason", (row) => {
    const diagnosis = diagnose(
      backoff(new ConnectionBlockedError({ reason: row.reason, detail: "", hop: "server" })),
    );
    expect(diagnosis?.headline).toBe(row.headline);
    expect(diagnosis?.steps[0]).toBe(row.firstStep);
    expect(diagnosis?.signInAgain).toBe(true);
    expect(diagnose(backoff(unreachable()))?.signInAgain).toBe(false);
  });

  it("reports this device as offline before any other hop", () => {
    const state = { ...backoff(unreachable()), network: "offline" as const };
    expect(diagnose(state)?.headline).toBe("This device is offline");
    expect(results(state)?.[0]).toBe("device:failed");
  });

  it("tells a host that refused this device's login to sign in again, not to start T3 Code", () => {
    const failure = mapRemoteEnvironmentError(
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        traceId: "trace-1",
      }),
    );
    const steps = diagnose(backoff(failure))?.steps.join(" ");
    expect(steps).not.toContain("Make sure T3 Code is running");
    expect(steps).toMatch(/pair|sign in/i);
  });

  it.each([
    {
      failure: { reason: "invalid_credential", credentialFailureReason: "session_expired" },
      cause: "session_expired",
      headline: "This device's session on Mac mini expired",
      step: "Sign in to Mac mini again",
    },
    {
      failure: { reason: "invalid_credential", credentialFailureReason: "session_revoked" },
      cause: "session_revoked",
      headline: "This device's access to Mac mini was revoked",
      step: "Sign in to Mac mini again",
    },
    {
      failure: { reason: "missing_credential" },
      cause: "missing_credential",
      headline: "T3 Code on Mac mini did not receive this device's sign-in",
      step: "Authorization header",
    },
  ] as const)("explains a $cause refusal and offers to sign in again", (row) => {
    const diagnosis = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            traceId: "trace-refused",
            ...row.failure,
          }),
        ),
      ),
    );
    expect(diagnosis?.headline).toBe(row.headline);
    expect(diagnosis?.steps.join(" ")).toContain(row.step);
    expect(diagnosis?.facts).toContainEqual(["Cause", row.cause]);
    expect(diagnosis?.signInAgain).toBe(true);
  });

  it("does not report hops as working when the failure names none", () => {
    const failure = new ConnectionBlockedError({
      reason: "authentication",
      detail: "The environment credential is invalid.",
    });
    expect(results(backoff(failure))).not.toContainEqual(expect.stringMatching(/:ok$/));
  });
});
