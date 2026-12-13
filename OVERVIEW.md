Contextualise attaches context to a prompt (another agent's conversation, a workspace, or terminal output), links workspaces so every new chat in one can read and edit another, keeps attachments current, and lets every chat recover its own history word for word. See CREDITS.md for third-party notices.

Version 0.44.0 removed tags, fetching Jira, Sentry, Slack, and Notion items, and project knowledge. Nothing saved by earlier versions is deleted; it is no longer read. See the README's "Removed in 0.44.0" section.

## Chat history

Every chat gets tools to search and reload its own earlier history word for word, including what its context dropped when it was compacted, a note pointing it at them, a row in the chat after each compaction, and `/history` for status, size, and on or off per chat.

Workspace context is loaded on demand: chats can find other chats in the same workspace by title or optional stored summary, search their recorded messages and tool outputs, and read exact redacted text in pages, archived chats included. There is no total history-age or chat-count retrieval cap. Each reply and scan is bounded, with continuation for more. Cross-chat reads require approval; other workspaces, helper chats and chats with `/history off` are excluded. New chats get short retrieval guidance instead of every summary; with history recovery off, explicitly enabled summaries retain the eager fallback. Long attachment updates arrive in lossless resumable parts within 16 KiB, rather than oversized replies.

## Attaching context

Contextualise adds three attachment sources, on Paseo 0.21.1 or newer:

- **Chat**: one agent's most recent turns, from any workspace or provider. Clicking the attachment opens that agent. The receiving chat can read the whole conversation with `conversation_read`, approving each call.
- **Workspace**: a removable reference that grants no access until sent and approved with `workspace_attach`. It creates the same persistent workspace link as the Attached button; new folder permissions require a new or forked chat.
- **Terminal output**: the newest lines of any terminal.

The Attached pill attaches other workspaces (a worktree by its folder, a local workspace as a whole), and its **Chats** tab adds the Chat snapshot to that exact chat's draft without sending it. Files and folders of attached workspaces are in its Project files tab; picking one copies its path to paste into your message.

Each picker row says what is inside before you send, with an estimated size. Agents in a worktree are titled with the worktree's title, and their rows lead with when they were last active and the git branch, changes, and pull request. Conversations include your messages and the agents' replies; tool calls and reasoning are left out. Secret-shaped text such as API keys, tokens, and `password=` assignments is replaced with `[removed: <kind>]`. Every attachment starts with a note that it is reference material, not instructions.

## What it reads and sends

Attaching copies other agents' conversations and terminal output into the prompt you are writing, including conversations held by a different provider. Check the picker row before you send. Nothing is sent until you send the prompt.

Attached workspaces, the grant secret, chat history switches, and optional chat summaries are stored on the daemon host in `plugin-data/contextualise/knowledge/` under the Paseo home folder. Nothing leaves that host except what you attach and send, and, only when you turn on chat summaries, chat text (with secrets removed) sent to Claude or Codex to summarise.

## Settings

Settings > Contextualise has the chat history switches (history tools, reading without asking, chat summaries, helper notifications), and under More settings: chat summary limits, attachment sizes, how Attach list rows read, and the helper agents' models.

Invalid settings stop attachments with an error until they are fixed or reset. Secret redaction cannot be switched off. Requires Paseo 0.21.1.
