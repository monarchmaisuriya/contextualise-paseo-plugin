import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { pageInset, textStyles } from "./parts/rules";

export type Theme = PluginScreenProps["theme"];

// Text styles by kind (rules.ts TEXT), never by size: a screen says what a line is, and its size,
// weight, and line height follow. `muted` is body text with nothing to act on (an empty state).
export function useStyles(theme: Theme, compact: boolean) {
  return useMemo(() => {
    const text = textStyles(theme.fontSize);
    return {
      compact,
      page: { ...text.page, color: theme.colors.foreground },
      title: { ...text.title, color: theme.colors.foreground },
      heading: { ...text.heading, color: theme.colors.foreground },
      // A heading's count, quieter than the heading it follows.
      count: { ...text.body, color: theme.colors.foregroundMuted },
      body: { ...text.body, color: theme.colors.foreground },
      muted: { ...text.body, color: theme.colors.foregroundMuted },
      prose: { ...text.prose, color: theme.colors.foreground },
      note: { ...text.note, color: theme.colors.foregroundMuted },
      danger: { ...text.note, color: theme.colors.statusDanger },
      screen: { flex: 1, backgroundColor: theme.colors.surface0 },
      content: { padding: pageInset(compact), gap: 8, width: "100%" as const },
      // Something to look at again, not an error: a stale source, an unfinished task.
      link: { ...text.body, color: theme.colors.accent },
      row: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
      wrap: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 6 },
      grow: { flex: 1, minWidth: 0 },
      input: { flex: 1, minWidth: 120, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6, fontSize: text.body.fontSize, color: theme.colors.foreground, backgroundColor: theme.colors.surface1 },
      button: { height: 32, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center" as const, backgroundColor: theme.colors.accent },
      buttonText: { ...text.body, color: theme.colors.accentForeground },
      ghost: { height: 32, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center" as const },
      ghostText: { ...text.body, color: theme.colors.foreground },
      iconButton: { width: 32, height: 32, borderRadius: 8, alignItems: "center" as const, justifyContent: "center" as const },
      inline: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 },
      // Icon colors: icons take a color value, not a text style.
      colors: theme.colors,
    };
  }, [theme, compact]);
}
export type Styles = ReturnType<typeof useStyles>;

export { Button, IconButton, SearchField, Segmented } from "./parts/controls";
export { ListRow, type ListRowProps } from "./parts/list";
export { StateView, type ViewState } from "./parts/sheets";
