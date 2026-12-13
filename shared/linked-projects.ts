import { defineAttachmentSource, defineRpc, PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { z } from "zod";

// Attached workspaces: workspaces M links to one Paseo workspace. Every new Claude, Codex, or OpenCode
// chat in that workspace can read and edit their folders as well as its own. Other workspaces are not
// affected.

// Set by Contextualise on chats it creates, so the agent-create hook knows their workspace exactly
// (Paseo does not give the hook a workspace id).
export const LINK_WORKSPACE_ENV = "CONTEXTUALISE_LINK_WORKSPACE";

const workspaceInput = z.object({ workspaceId: z.string().min(1).max(200) });

export const WORKSPACE_ATTACH_TOOL = "workspace_attach";
export const WORKSPACE_GRANT_LABEL = `Attach grant (${WORKSPACE_ATTACH_TOOL}):`;
export const searchWorkspacesRpc = defineRpc({ name: "links.workspaces-search", input: z.object({ query: z.string().max(500) }), output: PluginAttachmentSearchPayloadSchema });
export const workspaceAttachmentSource = defineAttachmentSource({ id: "workspace", title: "Workspace", icon: "FolderGit2", pickerTitle: "Attach a workspace", searchPlaceholder: "Search workspaces by project, title, or branch", search: searchWorkspacesRpc });

export const linkedProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  repoKey: z.string().nullable(),
  addedAt: z.string(),
  // The attached workspace, when a workspace's folder was attached rather than a project's.
  workspaceId: z.string().optional(),
});
export type LinkedProject = z.infer<typeof linkedProjectSchema>;

export const workspaceLinksSchema = z.object({
  links: z.array(linkedProjectSchema),
  // Local workspaces attached as a whole, each by its project and title, with the folders it brings
  // (its own folder when that is one repository).
  attachedWorkspaces: z.array(z.object({ workspaceId: z.string(), name: z.string(), folders: z.array(z.string()) })),
  // The workspace's folder is shared with other workspaces, so chats started from Paseo's own "+"
  // cannot be told apart and get no links; "New linked chat" still does.
  sharedFolder: z.boolean(),
  // Every other Paseo workspace not attached yet, one row each: a worktree attaches its own folder (the
  // link lapses with it); a local workspace attaches as a whole, and `repositories` is what it brings
  // here (its own folder when that is one repository). Both lapse with their workspace.
  workspaces: z.array(z.object({ workspaceId: z.string(), name: z.string(), project: z.string(), path: z.string(), branch: z.string().nullable(), activeAt: z.string().nullable(), attaches: z.enum(["worktree", "workspace"]), repositories: z.array(z.string()) })),
});
export type WorkspaceLinksPayload = z.infer<typeof workspaceLinksSchema>;

export const workspaceLinksRpc = defineRpc({ name: "links.list", input: workspaceInput, output: workspaceLinksSchema });
// How many projects a workspace has attached, for the Attached button's label: it is read on agent
// updates, so it reads only the links, not the popover's rows.
export const workspaceLinkCountRpc = defineRpc({ name: "links.count", input: workspaceInput, output: z.object({ count: z.number().int() }) });
// A worktree by `attachedWorkspaceId` with its own folder as `path` (the link lapses with it), or a
// local workspace as a whole by `attachedWorkspaceId` alone. A path without a workspace is refused.
export const addLinkRpc = defineRpc({ name: "links.add", input: workspaceInput.extend({ path: z.string().min(1).max(1_000).optional(), attachedWorkspaceId: z.string().min(1).max(200).optional() }), output: workspaceLinksSchema });
// Removes a folder by `path`, or an attached local workspace by `attachedWorkspaceId`: give one.
export const removeLinkRpc = defineRpc({ name: "links.remove", input: workspaceInput.extend({ path: z.string().min(1).max(1_000).optional(), attachedWorkspaceId: z.string().min(1).max(200).optional() }), output: workspaceLinksSchema });

// A new chat in the workspace with its links, using the provider, model, and mode of `fromAgentId`.
// With `carryConversation`, its first message holds that chat's recent conversation, so a chat that
// started before a link was added can carry on with it.
export const newLinkedChatRpc = defineRpc({
  name: "links.new-chat",
  input: workspaceInput.extend({ fromAgentId: z.string().min(1).max(200), carryConversation: z.boolean() }),
  output: z.object({ agentId: z.string() }),
});

// The Attached button's Project files tab: files and folders of this workspace's attached projects,
// best first. `path` is absolute; the title is the path in the project.
export const workspaceFilesRpc = defineRpc({
  name: "links.workspace-files",
  input: workspaceInput.extend({ query: z.string().max(500) }),
  output: z.object({ files: z.array(z.object({ path: z.string(), kind: z.enum(["file", "folder"]), title: z.string(), project: z.string() })) }),
});

// A path written the way Paseo's `@` writes one into a message (app/src/utils/file-mention-autocomplete.ts).
export function mentionPath(path: string): string {
  return `"${path.replace(/"/g, '\\"')}"`;
}

// This plugin's chat tools that Paseo's tool policy blocked, by provider, as of each provider's last chat opened.
export const toolPolicyRpc = defineRpc({
  name: "tools.policy",
  input: z.object({}),
  output: z.object({ blocked: z.array(z.object({ provider: z.string(), tools: z.array(z.string()) })) }),
});
