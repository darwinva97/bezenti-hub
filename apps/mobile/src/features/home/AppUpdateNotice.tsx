import { Linking, Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useAppUpdate } from "../../state/app-update";

/** Says in the thread list that the Hub runs a newer release than this app, until closed. */
export function AppUpdateNotice() {
  const update = useAppUpdate();
  if (update === null || update.dismissed) return null;
  const downloadUrl = update.downloadUrl;
  return (
    <View className="mx-1 mb-2 gap-2 rounded-2xl bg-grouped-card px-4 py-3">
      <View className="flex-row items-start gap-2">
        <Text className="flex-1 text-sm text-foreground">
          A newer app is available. Your Hub runs version {update.hubVersion}.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={update.dismiss}
        >
          <SymbolView name="xmark" size={13} tintColorClassName="accent-icon-muted" />
        </Pressable>
      </View>
      {downloadUrl === null ? null : (
        <Button
          size="compact"
          icon="arrow.down.circle"
          label="Download"
          onPress={() => void Linking.openURL(downloadUrl).catch(() => undefined)}
        />
      )}
    </View>
  );
}
