import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useAgent, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { chatContextRpc } from "../shared/context";
import { CONTEXT_FOOTER_DISMISSED_KEY, chatContextLine, chatContextScreen, contextFooterShown, FOOTER_INSET } from "./chat-footer-text";
import { textStyles } from "./parts/rules";

// One line at the end of a chat, once its turn has finished, and only when the chat is missing part of what Contextualise
// meant to give it (chatContextGaps). A tap opens the project's knowledge, or lists the attached folders in place; ×
// hides it for this chat in every app.
export function ChatContextFooter({ agentId, theme, openScreen }: PluginChatFooterItemProps) {
  const read = useRpc(chatContextRpc);
  const paseo = usePaseo();
  const [open, setOpen] = useState(false);
  const [dismissedHere, setDismissedHere] = useState(false);
  const status = useAgent(agentId, (agent) => agent.status);
  const dismissed = useAgent(agentId, (agent) => agent.metadata?.[CONTEXT_FOOTER_DISMISSED_KEY] === true);
  // Saved once as the chat is created, so it is read once per chat.
  const context = useQuery({ queryKey: ["contextualise", "chat-context", agentId], queryFn: () => read({ agentId }), staleTime: Infinity, retry: false }).data;
  if (!context || !contextFooterShown({ status: status ?? null, dismissed: dismissedHere || dismissed === true })) return null;
  const line = chatContextLine(context);
  if (line === null) return null;
  const screen = chatContextScreen(context);
  const muted = theme.colors.foregroundMuted;
  const dismiss = () => {
    setDismissedHere(true);
    void paseo.agents
      .ref(agentId)
      .setMetadata({ [CONTEXT_FOOTER_DISMISSED_KEY]: true })
      .catch((error: unknown) => console.error(`[contextualise] could not save the dismissed footer for ${agentId}: ${error instanceof Error ? error.message : String(error)}`));
  };
  // In the same box as the other review cards at the end of a chat: thin border, a monochrome icon, "Context" then what
  // is missing, the chevron at the right end (it unfolds the folders the chat got, or opens project knowledge), and ×.
  return (
    <View style={FOOTER_INSET}>
      <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }} onPress={() => (screen ? openScreen(screen) : setOpen(!open))} accessibilityRole="button" accessibilityLabel={screen ? `${line}. Open project knowledge` : `${line}. ${open ? "Hide" : "Show"} the folders this chat got`} hitSlop={6}>
            <Icon name="Layers" size={15} color={muted} />
            <Text style={{ ...textStyles(theme.fontSize).note, flex: 1, minWidth: 0, color: muted }} numberOfLines={1}>
              <Text style={{ color: theme.colors.foreground }}>Context</Text>
              {line.replace(/^Context:/, " ·")}
            </Text>
            <Icon name={screen || !open ? "ChevronRight" : "ChevronDown"} size={15} color={muted} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Hide this context line for this chat" onPress={dismiss} hitSlop={6} style={{ borderRadius: 6 }}>
            <Icon name="X" size={15} color={muted} />
          </Pressable>
        </View>
        {open && !screen ? <Text style={{ ...textStyles(theme.fontSize).note, color: muted, paddingLeft: 23 }}>{context.folders.length > 0 ? `Given: ${context.folders.join(", ")}` : "No attached folders were given."}</Text> : null}
      </View>
    </View>
  );
}
