import { defineAttachmentSource, defineRpc, defineSettings, PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { z } from "zod";

// Where a terminal attachment's pill leads when clicked: the section that explains it.
export const DOCS_URL = "https://github.com/monarchmaisuriya/contextualise#readme";

const searchInput = z.object({ query: z.string() });

export const searchAgentsRpc = defineRpc({ name: "agents.search", input: searchInput, output: PluginAttachmentSearchPayloadSchema });
export const searchTerminalsRpc = defineRpc({ name: "terminals.search", input: searchInput, output: PluginAttachmentSearchPayloadSchema });

export const agentAttachmentSource = defineAttachmentSource({
  id: "agent",
  title: "Chat",
  icon: "MessagesSquare",
  pickerTitle: "Attach another chat",
  searchPlaceholder: "Search chats by title, provider, or workspace",
  search: searchAgentsRpc,
});

export const terminalAttachmentSource = defineAttachmentSource({
  id: "terminal",
  title: "Terminal output",
  // A terminal prompt, but not SquareTerminal: Shell Yeah's "Command output" uses that, and the two
  // would look alike in Attach. A Lucide export of the installed Paseo 0.14.0 app (app-dist web bundle).
  icon: "Terminal",
  pickerTitle: "Attach terminal output",
  searchPlaceholder: "Search terminals by name or workspace",
  search: searchTerminalsRpc,
});

export const SNAPSHOT_MAX_CHARS_DEFAULT = 40_000;
export const TURNS_PER_AGENT_DEFAULT = 6;
export const TERMINAL_LINES_DEFAULT = 200;

// 0 means "use the default", never "unlimited"; anything else outside the range is invalid, and
// Paseo reports invalid stored settings instead of replacing them.
function boundedCount(min: number, max: number, fallback: number) {
  return z.preprocess((value) => (value === 0 ? undefined : value), z.number().int().min(min).max(max).default(fallback));
}

// Keys earlier versions saved and this one no longer reads (tags, fetching, project knowledge) are
// dropped when the settings are read, and their saved values stay in the file until the next save.
// The keys kept here keep their names, so saved values carry over and an earlier version can still
// read the file. Each value has a default, so a file saved here also reads in an earlier version.
export const snapshotSettingsSchema = z.object({
  // Attachments
  snapshotMaxChars: boundedCount(1_000, 200_000, SNAPSHOT_MAX_CHARS_DEFAULT),
  turnsPerAgent: boundedCount(1, 50, TURNS_PER_AGENT_DEFAULT),
  terminalLines: boundedCount(10, 5_000, TERMINAL_LINES_DEFAULT),
  // Pickers. A row reads "<prefix> <title>": nothing (rows start with the title) or the provider or
  // source word. Paseo draws plugin picker rows as text only, so there is no icon option.
  pickerPrefix: z.enum(["none", "word"]).default("none"),
  shortenLinks: z.boolean().default(true),
  agentShowWorkspace: z.boolean().default(true),
  agentShowStatus: z.boolean().default(true),
  agentShowActivity: z.boolean().default(true),
  agentShowGit: z.boolean().default(true),
  // Paseo never shrinks a picker title, so a long one hides the muted details beside it.
  pickerTitleMaxChars: boundedCount(20, 120, 44),
  includeArchivedAgents: z.boolean().default(false),
  agentSort: z.enum(["recent", "title"]).default("recent"),
  showTokenEstimates: z.boolean().default(true),
  // The models helper agents use; empty means the provider's own default model.
  claudeFetchModel: z.string().trim().max(100).default("claude-sonnet-5-5"),
  codexFetchModel: z.string().trim().max(100).default(""),
  // Approves the history tools and attachment_updates without asking.
  knowledgeAutoApproveTools: z.boolean().default(true),
  // The history tools in every chat, the note pointing a chat at them, and a row after each compaction.
  historyTools: z.boolean().default(true),
  // Optional model-written summaries for workspace chat discovery; eager only without history tools.
  // Off until turned on: it sends chats, with secrets removed, to a model.
  workspaceSummaries: z.boolean().default(false),
  workspaceSummaryQuietMinutes: boundedCount(1, 60, 5),
  workspaceSummaryMaxPerDay: boundedCount(1, 500, 100),
  workspaceSummaryProvider: z.enum(["same", "claude", "codex"]).default("same"),
  // Paseo's "Agent finished" notification for Contextualise's helper agents (chat summaries). Off:
  // they are created as background agents, which Paseo never notifies about.
  notifyBackgroundWork: z.boolean().default(false),
});
export type SnapshotSettings = z.infer<typeof snapshotSettingsSchema>;

export const snapshotSettings = defineSettings({
  id: "snapshot",
  scope: "host",
  version: 1,
  schema: snapshotSettingsSchema,
});
