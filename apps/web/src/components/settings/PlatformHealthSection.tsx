import type { ServerHealthResult } from "@t3tools/contracts";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const END_REASONS: Record<string, string> = {
  "peer-closed": "closed on the way",
  "heartbeat-timeout": "the machine stopped answering",
  "protocol-error": "the machine sent something the Hub could not read",
  replaced: "the machine connected again",
};

const times = (count: number) => (count === 1 ? "once" : `${count} times`);
const when = (at: string) => new Date(at).toLocaleString();
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function machineText(machine: ServerHealthResult["machines"][number]) {
  const reasons = machine.reasons
    .map(({ reason, count }) => `${END_REASONS[reason] ?? reason} (${count})`)
    .join(", ");
  return `Its connection ended ${times(machine.ended)}: ${reasons}. Last: ${when(machine.lastEndedAt)}.`;
}

function accountText(account: ServerHealthResult["accounts"][number]) {
  const statuses = account.statuses
    .map(
      ({ status, count }) => `${status === "429" ? "out of quota" : `HTTP ${status}`} (${count})`,
    )
    .join(", ");
  return `Failed ${times(account.failed)}: ${statuses}. Last: ${when(account.lastFailedAt)}.`;
}

/**
 * What the server was doing while it did not answer: working, held back by its container's CPU
 * limit, or waiting. The figures cover the sample around the stall, about 30 s.
 */
function pauseText(pause: ServerHealthResult["pauses"][number]) {
  const parts = [when(pause.at)];
  if (pause.cpuMs !== undefined) {
    const window = pause.windowMs === undefined ? "" : ` in ${seconds(pause.windowMs)}`;
    const used = `${seconds(pause.cpuMs)} of CPU${window}`;
    if (pause.throttledMs !== undefined && pause.throttledMs * 2 >= pause.ms) {
      parts.push(`Its CPU limit held it back for ${seconds(pause.throttledMs)}; it used ${used}`);
    } else if (pause.cpuMs * 2 >= pause.ms) {
      parts.push(`It was working: it used ${used}`);
    } else {
      parts.push(`It was waiting, not working: it used ${used}`);
    }
  } else if (pause.throttledMs !== undefined && pause.throttledMs > 0) {
    parts.push(`Its CPU limit held it back for ${seconds(pause.throttledMs)}`);
  }
  if (pause.rssMb !== undefined) parts.push(`${pause.rssMb} MB of memory`);
  if (pause.majorPageFaults !== undefined && pause.majorPageFaults > 0) {
    parts.push(`read its memory back from disk ${times(pause.majorPageFaults)}`);
  }
  return `${parts.join(". ")}.`;
}

/** The Owner's Health page: what went wrong in the last day, so nobody has to read logs. */
export function PlatformHealthSection() {
  const environmentId = usePrimaryEnvironmentId();
  const { data, error, isPending, refresh } = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.health({ environmentId, input: {} }),
  );
  const reload = (
    <Button size="sm" variant="outline" disabled={isPending} onClick={() => refresh()}>
      Refresh
    </Button>
  );
  if (data === undefined || data === null) {
    return (
      <SettingsPageContainer>
        <SettingsSection title="Health" headerAction={reload}>
          <SettingsRow
            title={error ? "Could not read the Hub's health." : "Reading the Hub's health…"}
          />
        </SettingsSection>
      </SettingsPageContainer>
    );
  }
  const window = `the last ${data.windowHours} hours`;
  return (
    <SettingsPageContainer>
      <SettingsSection title="Machines" headerAction={reload}>
        {data.machines.length === 0 ? (
          <SettingsRow title={`No machine lost its connection to the Hub in ${window}.`} />
        ) : (
          data.machines.map((machine) => (
            <SettingsRow
              key={machine.environmentId}
              title={machine.name ?? machine.environmentId}
              description={machineText(machine)}
            />
          ))
        )}
      </SettingsSection>
      <SettingsSection title="This Hub">
        {data.pauses.length === 0 ? (
          <SettingsRow title="The Hub's server ran without pauses lately." />
        ) : (
          data.pauses.map((pause) => (
            <SettingsRow
              key={`${pause.at}:${pause.kind}`}
              title={
                pause.kind === "pause"
                  ? `Did not run for ${seconds(pause.ms)}`
                  : `Was too busy to answer for ${seconds(pause.ms)}`
              }
              description={pauseText(pause)}
            />
          ))
        )}
      </SettingsSection>
      <SettingsSection title="AI accounts">
        {data.accounts.length === 0 ? (
          <SettingsRow title={`No AI account failed in ${window}.`} />
        ) : (
          data.accounts.map((account) => (
            <SettingsRow
              key={account.accountId}
              title={account.name ?? account.accountId}
              description={accountText(account)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
