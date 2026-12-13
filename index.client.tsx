import type { PluginClientContext } from "@getpaseo/plugin/client";
import { readable } from "./client/errors";
import { LOGO } from "./client/icons";
import { SnapshotSettingsScreen } from "./client/settings-screen";
import { agentAttachmentSource, terminalAttachmentSource } from "./shared/contracts";
import { followLinkPills } from "./client/link-pills";
import { workspaceAttachmentSource } from "./shared/linked-projects";
import { HistoryNoteRow } from "./client/history-row";
import { ChatContextFooter } from "./client/chat-footer";
import { HISTORY_ROW_KIND, historyCommandRpc, historyNoteSchema, parseHistoryCommand } from "./shared/history";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addSettingsScreen({ id: "snapshot", title: "Contextualise", icon: LOGO, Component: SnapshotSettingsScreen }),
    // Paseo's Attach menu lists sources in this order.
    client.addAttachmentSource(agentAttachmentSource),
    client.addAttachmentSource(workspaceAttachmentSource),
    client.addAttachmentSource(terminalAttachmentSource),
    client.addTimelineRenderer({ kind: HISTORY_ROW_KIND, version: 1, schema: historyNoteSchema, Component: HistoryNoteRow }),
    followLinkPills(client),
    // The status shows as a row in the chat; Paseo shows a thrown error as a toast.
    client.addSlashCommand({
      name: "history",
      description: "This chat's history tools: status and size, or turn them on or off",
      argumentHint: "[status | on | off]",
      context: "agent",
      async onSubmit({ args, agent, rpc }) {
        await readable(() => rpc(historyCommandRpc, { agentId: agent.id, action: parseHistoryCommand(args) }));
      },
    }),
  ];
  // Apps before Paseo 0.20.3 have no chat footer.
  if (client.addChatFooterItem) removers.push(client.addChatFooterItem({ id: "context", Component: ChatContextFooter }));
  return () => {
    for (const remove of removers) remove();
  };
}
