import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useAgent, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { chatContextRpc } from "../shared/context";
import { CONTEXT_FOOTER_DISMISSED_KEY, chatContextLine, chatContextScreen, contextFooterShown } from "./chat-footer-text";
import { TEXT } from "./parts/rules";

// One line at the end of a chat, once its turn has finished, saying what Contextualise gave it when it
// was created. Drawn like Paseo's own step rows (icon, muted text, the same left inset, space above), so
// it never runs into the row before it. A tap opens the project's knowledge, or lists the attached
// folders in place; × hides it for this chat in every app.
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
  const screen = chatContextScreen(context);
  const line = chatContextLine(context);
  const muted = theme.colors.foregroundMuted;
  const dismiss = () => {
    setDismissedHere(true);
    void paseo.agents
      .ref(agentId)
      .setMetadata({ [CONTEXT_FOOTER_DISMISSED_KEY]: true })
      .catch((error: unknown) => console.error(`[contextualise] could not save the dismissed footer for ${agentId}: ${error instanceof Error ? error.message : String(error)}`));
  };
  return (
    <View style={{ marginTop: 12, paddingLeft: 12, paddingRight: 4, gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 }}>
        <Icon name="Layers" size={16} color={muted} />
        <Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => (screen ? openScreen(screen) : setOpen(!open))} accessibilityRole="button" accessibilityLabel={screen ? `${line}. Open project knowledge` : `${line}. ${open ? "Hide" : "Show"} the folders`} hitSlop={6}>
          <Text style={{ ...TEXT.body, color: muted }} numberOfLines={1}>
            {line}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Hide this context line for this chat" onPress={dismiss} hitSlop={6} style={{ padding: 4, borderRadius: 6 }}>
          <Icon name="X" size={14} color={muted} />
        </Pressable>
      </View>
      {open && !screen ? <Text style={{ ...TEXT.note, color: muted, paddingLeft: 26 }}>{context.folders.join(", ")}</Text> : null}
    </View>
  );
}
