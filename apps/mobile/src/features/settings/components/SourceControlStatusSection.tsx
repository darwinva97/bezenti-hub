import { sourceControlProviderStatusLine } from "@t3tools/client-runtime/source-control-clients";

import { useEnvironmentQuery } from "../../../state/query";
import { sourceControlEnvironment } from "../../../state/sourceControl";
import type { SettingsTarget } from "../settings-environment-filter";
import { SettingsRow } from "./SettingsRow";
import { SettingsSection } from "./SettingsSection";

/** Each source control provider's availability, credential source and last error, per environment. */
export function SourceControlStatusSection(props: {
  readonly environments: readonly SettingsTarget[];
}) {
  return (
    <>
      {props.environments.map((environment) => (
        <EnvironmentProviders
          key={environment.environmentId}
          environment={environment}
          title={props.environments.length > 1 ? `Providers · ${environment.label}` : "Providers"}
        />
      ))}
    </>
  );
}

function EnvironmentProviders(props: {
  readonly environment: SettingsTarget;
  readonly title: string;
}) {
  const discovery = useEnvironmentQuery(
    sourceControlEnvironment.discovery({
      environmentId: props.environment.environmentId,
      input: {},
    }),
  );
  const providers = discovery.data?.sourceControlProviders ?? [];
  if (providers.length === 0) return null;
  return (
    <SettingsSection title={props.title}>
      {providers.map((item) => (
        <SettingsRow
          key={item.kind}
          icon="arrow.triangle.branch"
          label={item.label}
          value={sourceControlProviderStatusLine(item)}
          valuePosition="below"
        />
      ))}
    </SettingsSection>
  );
}
