import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { chatContextRpc } from "../shared/context";
import { chatContextLine, chatContextScreen } from "./chat-footer-text";
import { TEXT } from "./parts/rules";

// One line at the end of a chat saying what Contextualise gave it when it was created. A tap opens
// the project's knowledge, or lists the attached folders in place. Nothing for a chat given nothing.
export function ChatContextFooter({ agentId, theme, openScreen }: PluginChatFooterItemProps) {
  const read = useRpc(chatContextRpc);
  const [open, setOpen] = useState(false);
  // Saved once as the chat is created, so it is read once per chat.
  const context = useQuery({ queryKey: ["contextualise", "chat-context", agentId], queryFn: () => read({ agentId }), staleTime: Infinity, retry: false }).data;
  if (!context) return null;
  const screen = chatContextScreen(context);
  const line = chatContextLine(context);
  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 4, gap: 2 }}>
      <Pressable onPress={() => (screen ? openScreen(screen) : setOpen(!open))} accessibilityRole="button" accessibilityLabel={screen ? `${line}. Open project knowledge` : `${line}. ${open ? "Hide" : "Show"} the folders`} hitSlop={6}>
        <Text style={{ ...TEXT.note, color: theme.colors.foregroundMuted }}>{line}</Text>
      </Pressable>
      {open && !screen ? <Text style={{ ...TEXT.note, color: theme.colors.foregroundMuted }}>{context.folders.join(", ")}</Text> : null}
    </View>
  );
}
