import { useGT } from "gt-react-native";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";

import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { useRemoteConnections } from "../../state/use-remote-environment-registry";
import { LocalEnvironmentList } from "./LocalEnvironmentList";
import { PullRequestRoutingSettings } from "./PullRequestRoutingSettings";
import { HubMachinesSection } from "../environments/HubMachinesSection";
import { KeptSavedConnectionsNotice } from "../environments/KeptSavedConnectionsNotice";

export function ConnectionsRouteScreen() {
  const gt = useGT();
  const {
    connectedEnvironments,
    onReconnectEnvironment,
    onRemoveEnvironmentPress,
    onSetEnvironmentEnabled,
    onUpdateEnvironment,
  } = useRemoteConnections();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [expandedId, setExpandedId] = useState<EnvironmentId | null>(null);
  const [draftUrls, setDraftUrls] = useState<Readonly<Partial<Record<EnvironmentId, string>>>>({});
  const handleToggle = (environmentId: EnvironmentId) => {
    setExpandedId((prev) => (prev === environmentId ? null : environmentId));
  };
  const handleDraftUrlChange = (environmentId: EnvironmentId, nextUrl: string | undefined) => {
    setDraftUrls((prev) => {
      if (nextUrl === undefined) {
        if (!(environmentId in prev)) return prev;
        const next = { ...prev };
        delete next[environmentId];
        return next;
      }
      return prev[environmentId] === nextUrl ? prev : { ...prev, [environmentId]: nextUrl };
    });
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <AppBar
        title={gt`Environments`}
        onClose={() => navigation.goBack()}
        closeAccessibilityLabel={gt`Close environments`}
        // This app connects to one Hub: adding one is offered only while none is saved.
        actions={
          connectedEnvironments.length === 0
            ? [
                {
                  accessibilityLabel: gt`Add a Hub`,
                  icon: "plus",
                  onPress: () => navigation.navigate("ConnectionsNew"),
                },
              ]
            : []
        }
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 20,
          paddingTop: 16,
        }}
      >
        <KeptSavedConnectionsNotice />
        <LocalEnvironmentList
          environments={connectedEnvironments}
          expandedId={expandedId}
          draftUrls={draftUrls}
          onDraftUrlChange={handleDraftUrlChange}
          onToggle={handleToggle}
          onReconnect={onReconnectEnvironment}
          onRemove={onRemoveEnvironmentPress}
          onSetEnabled={onSetEnvironmentEnabled}
          onUpdate={onUpdateEnvironment}
        />
        <HubMachinesSection />
        <PullRequestRoutingSettings />
      </ScrollView>
    </View>
  );
}
