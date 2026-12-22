import { View } from "react-native";

import { selectSpace } from "../../state/spaces";
import { useCreateOrganization, useSpaceChoices } from "../../state/use-space-choices";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import { activeSpaceMenu, activeSpacePick } from "./home-list-filter-menu";

/** The active Space of each connected Hub, by name; tapping one switches Space there. */
export function ActiveSpaceBar(props: {
  /** List padding the bar bleeds through so it starts where row content does. */
  readonly gutter: number;
}) {
  const choices = useSpaceChoices();
  const createOrganizationIn = useCreateOrganization();
  if (choices.length === 0) return null;
  return (
    <View
      className="flex-row flex-wrap gap-2"
      style={{ marginHorizontal: -props.gutter, paddingHorizontal: 20, paddingVertical: 6 }}
    >
      {choices.map((choice) => {
        const menu = activeSpaceMenu(choice, choices.length);
        return (
          <ListFilterMenu
            key={choice.environmentId}
            label={menu.label}
            accessibilityLabel={menu.accessibilityLabel}
            actions={[...menu.actions]}
            onSelect={(id) => {
              const pick = activeSpacePick(choice, id);
              if (pick?.type === "space") selectSpace(choice.environmentId, pick.spaceId);
              else if (pick?.type === "create") createOrganizationIn(choice.environmentId);
            }}
          />
        );
      })}
    </View>
  );
}
