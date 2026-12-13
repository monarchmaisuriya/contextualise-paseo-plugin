import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Styles } from "../kit";
import { actionColor, metaPlacement, rowBackground, rowFrame } from "./rules";

export interface ListRowProps {
  title: string;
  meta?: string;
  icon?: string;
  // Drawn in place of `icon`: Paseo's own icon for a project the row names.
  leading?: ReactNode;
  // One control beside the row, outside its pressable area so it presses on its own.
  trailing?: ReactNode;
  onPress?(): void;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
  styles: Styles;
}

export function ListRow({ title, meta, icon, leading, trailing, onPress, selected = false, disabled = false, danger = false, accessibilityLabel, styles }: ListRowProps) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const below = metaPlacement(styles.compact) === "below";
  const titleColor = actionColor(styles.colors, { danger });
  const titleText = (
    <Text style={[styles.body, { color: titleColor }, below ? null : styles.grow]} numberOfLines={1}>
      {title}
    </Text>
  );
  const metaText = meta ? (
    <Text style={[styles.note, below ? null : { flexShrink: 1, maxWidth: "40%", textAlign: "right" }]} numberOfLines={1}>
      {meta}
    </Text>
  ) : null;
  const body = (
    <>
      {leading ?? (icon ? <Icon name={icon} size={16} color={danger ? titleColor : styles.colors.foregroundMuted} /> : null)}
      {below ? (
        <View style={styles.grow}>
          {titleText}
          {metaText}
        </View>
      ) : (
        <>
          {titleText}
          {metaText}
        </>
      )}
    </>
  );
  return (
    <View style={[rowFrame(styles.compact), styles.row, { paddingVertical: 0, backgroundColor: rowBackground(styles.colors, { hovered, pressed, selected }) }, disabled ? { opacity: 0.4 } : null]}>
      {onPress ? (
        <Pressable
          style={[styles.row, styles.grow, { alignSelf: "stretch", paddingVertical: 8 }]}
          onPress={onPress}
          disabled={disabled}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityState={{ selected, disabled }}
        >
          {body}
        </Pressable>
      ) : (
        <View style={[styles.row, styles.grow, { paddingVertical: 8 }]} accessibilityLabel={accessibilityLabel}>
          {body}
        </View>
      )}
      {trailing}
    </View>
  );
}
