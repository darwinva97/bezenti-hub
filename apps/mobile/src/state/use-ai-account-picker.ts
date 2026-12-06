import type { AiAccountPickerResult, EnvironmentId, SpaceId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useState } from "react";

import { aiGatewayEnvironment } from "./aiGateway";
import { useAtomCommand } from "./use-atom-command";

// Several views of one Thread ask the same question at once: they share the read in flight.
const reads = new Map<string, Promise<AiAccountPickerResult | null>>();

function readOnce(
  key: string,
  read: () => Promise<AiAccountPickerResult | null>,
): Promise<AiAccountPickerResult | null> {
  const pending = reads.get(key);
  if (pending !== undefined) return pending;
  const next = read().finally(() => {
    if (reads.get(key) === next) reads.delete(key);
  });
  reads.set(key, next);
  return next;
}

/**
 * The AI accounts the User may pick for a Thread in its Space (with their models), from the Hub,
 * as web's `useAiAccountPicker`. Null while unknown or unreadable, and off a Hub (`environmentId`
 * null): providers then show as reported, and the Hub still decides and refuses on its own.
 */
export function useAiAccountPicker(input: {
  readonly environmentId: EnvironmentId | null;
  readonly spaceId: SpaceId | null | undefined;
  /** Where the Thread runs: a Sandbox or dedicated machine always runs on AI accounts. */
  readonly threadEnvironmentId?: EnvironmentId | null | undefined;
}): AiAccountPickerResult | null {
  const pick = useAtomCommand(aiGatewayEnvironment.pickerAccounts, {
    label: "read your AI accounts",
    reportFailure: false,
  });
  const [answer, setAnswer] = useState<{
    readonly key: string;
    readonly result: AiAccountPickerResult;
  } | null>(null);
  const { environmentId, spaceId, threadEnvironmentId } = input;
  const key = `${environmentId ?? ""}|${spaceId ?? ""}|${threadEnvironmentId ?? ""}`;
  const load = useEffectEvent(
    (target: EnvironmentId, space: SpaceId, machine: EnvironmentId | null | undefined) =>
      readOnce(key, async () => {
        const result = await pick({
          environmentId: target,
          input: { spaceId: space, ...(machine == null ? {} : { environmentId: machine }) },
        });
        return result._tag === "Success" ? result.value : null;
      }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads from the Hub, once per Space and machine, which AI accounts the Thread may use.
  useEffect(() => {
    if (environmentId === null || spaceId == null) return;
    let cancelled = false;
    void load(environmentId, spaceId, threadEnvironmentId).then((result) => {
      if (!cancelled && result !== null) setAnswer({ key, result });
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, spaceId, threadEnvironmentId, key]);
  return answer !== null && answer.key === key ? answer.result : null;
}
