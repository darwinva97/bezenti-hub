import { T, useGT, useMessages } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  type ConnectionDiagnosis,
  connectionDiagnosisText,
  connectionRoutes,
  presentConnectionDiagnosis,
  routeHttpBaseUrl,
  type EnvironmentPresentation,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import Constants from "expo-constants";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { environmentCatalog } from "../../connection/catalog";
import { cn } from "../../lib/cn";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import * as Dialog from "../../components/ui/Dialog";
import { signInToHub } from "../../state/use-remote-environment-registry";

const HOP_MARK = { ok: "✓", failed: "✕", unchecked: "–" } as const;

/** Same model as the web Settings row; null while connected, off, or not failed. */
export function useConnectionDiagnosis(
  environmentId: EnvironmentId,
  presentation: EnvironmentPresentation | null,
) {
  const messages = useMessages();
  const state = AsyncResult.getOrElse(
    useAtomValue(environmentCatalog.stateAtom(environmentId)),
    () => AVAILABLE_CONNECTION_STATE,
  );
  if (presentation === null || !presentation.entry.enabled) return { diagnosis: null, state };
  const phase = presentation.connection.phase;
  if (phase === "connected" || phase === "unsupported") return { diagnosis: null, state };
  const diagnosis = presentConnectionDiagnosis(
    {
      hostLabel: presentation.entry.target.label,
      state,
      clientVersion: Constants.expoConfig?.version,
      serverVersion: presentation.serverConfig?.environment.serverVersion,
    },
    messages,
  );
  return { diagnosis, state };
}

function SignInAgainButton(props: { readonly presentation: EnvironmentPresentation }) {
  const [signingIn, setSigningIn] = useState(false);
  const route = connectionRoutes(props.presentation.entry)[0];
  const hubUrl = route === undefined ? null : routeHttpBaseUrl(route);
  if (hubUrl === null) return null;
  return (
    <Button
      label={signingIn ? "Signing in…" : "Sign in again"}
      icon="person.crop.circle"
      tone="primary"
      disabled={signingIn}
      onPress={() => {
        setSigningIn(true);
        void signInToHub(hubUrl, props.presentation.entry.target.environmentId).then((outcome) => {
          setSigningIn(false);
          if (outcome.error !== null) Dialog.alert("Could not sign in", outcome.error);
        });
      }}
    />
  );
}

export function ConnectionDiagnosisDetails(props: {
  readonly hostLabel: string;
  readonly diagnosis: ConnectionDiagnosis;
  readonly presentation: EnvironmentPresentation | null;
}) {
  const gt = useGT();
  const { diagnosis } = props;
  return (
    <View className="gap-3">
      {diagnosis.signInAgain && props.presentation !== null ? (
        <SignInAgainButton presentation={props.presentation} />
      ) : null}
      <View className="gap-0.5">
        {diagnosis.hops.map((hop) => (
          <Text
            key={hop.hop}
            className={cn(
              "text-sm",
              hop.result === "failed" ? "text-danger-foreground" : "text-foreground-muted",
            )}
          >
            {hop.result === "failed"
              ? gt("{mark}  {hop} · Failed", { mark: HOP_MARK[hop.result], hop: hop.label })
              : hop.result === "unchecked"
                ? gt("{mark}  {hop} · Not checked", { mark: HOP_MARK[hop.result], hop: hop.label })
                : `${HOP_MARK[hop.result]}  ${hop.label}`}
          </Text>
        ))}
      </View>
      <View className="gap-0.5">
        <Text className="text-sm font-t3-bold text-foreground">
          <T>What to try</T>
        </Text>
        {diagnosis.steps.map((step, index) => (
          <Text key={step} className="text-sm text-foreground-muted">
            {`${index + 1}. ${step}`}
          </Text>
        ))}
      </View>
      <Text selectable className="font-mono text-xs text-foreground-muted">
        {diagnosis.facts.map(([label, value]) => `${label}: ${value}`).join("\n")}
      </Text>
      <Button
        label={gt("Copy diagnostics")}
        icon="doc.on.doc"
        onPress={() => {
          copyTextWithHaptic(connectionDiagnosisText(props.hostLabel, diagnosis), {
            target: "connection-diagnostics",
          });
        }}
      />
    </View>
  );
}
