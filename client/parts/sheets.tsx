import { Loading } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { Styles } from "../kit";
import { Button } from "./controls";
import { emptyActions } from "./rules";

export type ViewState = { state: "loading" } | { state: "empty"; text: string; actions?: readonly { label: string; icon?: string; onPress(): void }[] } | { state: "error"; text: string };

export function StateView({ styles, ...view }: ViewState & { styles: Styles }) {
  if (view.state === "loading") return <Loading />;
  if (view.state === "error")
    return (
      <View style={{ borderWidth: 1, borderColor: styles.colors.border, borderRadius: 8, padding: 12 }} accessibilityRole="alert">
        <Text style={styles.danger}>{view.text}</Text>
      </View>
    );
  const actions = emptyActions(view.actions);
  return (
    <View style={{ alignItems: "center", gap: 24, paddingVertical: 24 }}>
      <Text style={[styles.muted, { textAlign: "center" }]}>{view.text}</Text>
      {actions.length > 0 ? (
        <View style={styles.row}>
          {actions.map((action) => (
            <Button key={action.label} label={action.label} icon={action.icon} onPress={action.onPress} styles={styles} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
