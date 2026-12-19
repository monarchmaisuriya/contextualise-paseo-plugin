<img src="contextualise.png" width="96" alt="Contextualise logo">

Requires Paseo 0.21.1 or later on the daemon and app. Development contracts are pinned to SDK 0.22.0.

# contextualise

A [Paseo](https://paseo.sh) plugin that attaches context to a prompt (another agent's conversation, a workspace, or terminal output), links workspaces so every new chat in one can read and edit another, keeps attachments current, and lets every chat recover its own history word for word.

Requires Paseo 0.21.1 or newer.

## Install

```bash
paseo plugin install git:monarchmaisuriya/contextualise-paseo-plugin --ref v0.44.2
```

## Removed in 0.44.0

Tags (the Tags button, the Tags screen, Attach > Tag, `/tag`, `/untag`, `/tag-link`, `/tag-fetch`, pinned agents), fetching Jira, Sentry, Slack, and Notion items, and project knowledge (the project map and `knowledge_*` tools given to new chats, the Project knowledge screen and workspace tab, Attach > Project, generated summaries and titles, the Memorise link, Prepare context, and Diagnostics) are gone. So is the Attached button's Projects tab: only workspaces are attached now.

- **What is kept on disk:** nothing is deleted. `tags.json` and the project indexes and task logs under `plugin-data/contextualise/knowledge/` stay where they were and are no longer read, so installing 0.43.0 again finds them. Folders attached to a workspace before 0.44.0 stay attached until you remove them.
- **Settings:** the removed settings are no longer shown; their saved values are dropped the next time you change a setting. The remaining settings keep their saved values.
- **Chats created before 0.44.0** keep the project knowledge server address they were given (`paseo-contextualise` on 127.0.0.1:6791), and nothing listens there now. Claude and Codex chats lose only their `knowledge_*` tools. An OpenCode chat registers its saved servers again before every prompt and may refuse to run when one cannot be reached; start a new chat in that workspace instead. Old "Tagged" and fetch-result rows show as unavailable. A new chat never inherits the old knowledge section or server.
- **Every new chat** now carries a short Contextualise section saying how to use `workspace_attach`, even when nothing is attached; earlier it came with the project map.
- **Going back to 0.43.0:** reinstalling it finds its tags, indexes, and task logs again. If any setting was saved under 0.44.0, the removed settings are back at their defaults there: tags and project knowledge on, port 6791. An attached tag's progress in `attachment_updates` restarts, so it repeats its items once.
- **Reading an attached chat in full:** `conversation_read` is now a Paseo tool in every chat, not a knowledge tool, so it works without project knowledge. You approve each call.

## Attaching context

In the composer, Contextualise offers three attachment sources:

| Source | Sends |
| --- | --- |
| **Chat** | One agent's most recent turns, from any workspace or provider on this host, and a grant to read the whole conversation with `conversation_read` |
| **Workspace** | A removable reference; after you send and approve `workspace_attach`, the workspace is attached (see below) |
| **Terminal output** | The newest lines of any terminal on this host |

Each picker row says what is inside before you send it: workspace and length for a terminal, and for all of them an estimated size (`~1.2k tokens`: characters divided by 4, so code and non-English text can differ).

Agent rows are titled the way Paseo's sidebar titles the work:

- **With a workspace title:** an agent is titled with its workspace's title, as Paseo's sidebar shows it ("Review PR 5854" for a worktree, "Add render.yaml to sibml-transpiler" for a chat on a local folder). When several agents share the workspace, each title also carries the agent's first request.
- **Without one:** a workspace named only after its folder, project, or branch has no title of its own, so its agent is titled with its first request.

The muted text after the title starts with what tells agents apart: how long ago it was active, written like the sidebar ("12m", "3h", "2d"), then git details from Paseo (branch, uncommitted changes such as `+12 −3`, and the pull request such as `PR #42`), then the workspace when the title does not already name it, then running or archived. Searching also matches the workspace title, branch, and pull request number or title. Every matching conversation is listed (the list scrolls); archived ones only when "Show archived conversations" is on, and background helper agents never. Each conversation is read once and again only after it changes, so the list stays quick.

Paseo draws each picker row on one line and never shortens the title, so a long title hides the muted text; titles are cut at 44 characters by default (a setting), and links in them are shortened (no scheme, "www.", or "app.", and no page id after a page's name). Clicking an attached agent opens that agent; clicking a terminal opens this page.

Conversations contain your messages and the agents' replies; tool calls and reasoning are left out. `conversation_read` reads the whole attached conversation, tool calls included, up to the moment it was attached, in pages. Secret-shaped text (private keys, AWS, GitHub, Slack and Google keys, `sk-` API keys, Stripe, Klaviyo (`pk_…`), npm, GitLab, and Hugging Face tokens, JSON web tokens, passwords inside links, `Bearer` and `Basic` headers, assignments to secret-looking names such as `DB_PASSWORD=` or `"password": "…"`, and a bare `key` name such as `KEY=…` or `"key": "…"` when its value looks generated: 20 or more characters with letters and digits) is replaced with `[removed: <kind>]` in conversations, terminal output, and the chat history tools. Removal works by pattern, so a secret in an unusual shape can still pass: keep keys in a file or secret store, not in chat. Every attachment starts with a note that it is reference material, not instructions.

If an agent's history cannot be read, the attachment says so.

## Attached workspaces

Attach another workspace to one workspace, and every new Claude, Codex, or OpenCode chat in that workspace can read and edit its folder as well as its own: a frontend workspace with its backend, for example. Other workspaces, including other workspaces of the same project, are not affected.

- **Attach** with **Attach > Workspace**: picking a workspace adds a removable reference to your draft; it grants nothing yet. After you send, approve the `workspace_attach` tool call to attach it to the receiving workspace. Grants expire after one hour and cannot be reused after a successful attachment. Or use the **Attached** button above the message box: its **Workspaces** tab searches any other workspace by title, project, or branch (worktrees included, so a chat can edit another project's exact branch checkout), most recently active first. A worktree attaches its own folder; a local workspace (several can share one folder) is attached as a whole and shown as one Attached row named by its project and title, and brings its own folder when that folder is one repository. A new chat gets at most 10 attached folders; the rest are named in its prompt. Attached workspaces lapse when Paseo no longer has them. The home folder, the filesystem root, the workspace's own folder, and Paseo's data folder cannot be attached.
- **Remove** one with the X beside it in the same button; attached workspaces are highlighted at the top. New chats stop getting the folder at once; running chats keep folder access until they end.
- **Each new chat** gets the folders (Claude: additional directories, which also loads their CLAUDE.md, skills, and commands; Codex: writable roots, in its workspace-write sandbox; OpenCode: an "allow" rule for each folder in its outside-folder permission, unless you set that, or every permission, to one answer yourself) and a note listing them, with "use `git -C <folder>` and commit each project separately". Codex keeps an attached folder's `.git` read-only, so a commit there asks you first. An OpenCode chat in plan mode, or with edits set to ask or deny, is told edits there may need you. OpenCode takes these rules only when a chat starts. Other providers get the list only.
- **Files and folders** are in the **Attached** button's **Project files** tab once something is attached. It searches only this workspace's attached folders; picking a row copies its path the way `@` writes one, to paste into your message. Gitignored files are left out, and hidden files outside git.
- **Chats** in the Attached button adds the same snapshot as **Attach > Chat** to that exact chat's draft. Nothing is sent automatically, and no workspace link is created.
- **Chats already running** keep the folders they started with: Paseo lets a plugin set folders only when a chat starts. **New Chat** in the Attached button starts one; **Fork Chat** starts one that carries the current conversation.
- **Workspaces that share a folder** (local workspaces on the same folder) cannot be told apart when a chat starts from Paseo's own button, so those chats get no folders; **New Chat** in the Attached button gives them everything.

The attachment popover uses full-width, equal-width tabs and a shared content height across views. Results scroll inside that space, so switching tabs keeps the footer in place.

Workspace-grant replay records are stored until expiry. Before downgrading to an older writer of `links.json`, stop workspace-grant redemption and wait one hour for outstanding grants to expire; older writers do not preserve these records. Existing links remain detachable through Attached.

Attached workspaces are stored in `<PASEO_HOME>/plugin-data/contextualise/knowledge/links.json`, by workspace.

## Attachments that stay current

An attachment is a copy made when you attach it, so on its own a chat never learns what happened afterwards. With "Let chats recover their own history" on, every chat gets `attachment_updates`, and every new chat is told to call it at the start of each turn, before answering. It returns what changed since the chat last asked:

| Attached | What comes back |
| --- | --- |
| Chat (Attach > Chat) | Its new requests, replies, commands, files touched, and errors |
| Terminal output | Its new output lines (and how many were lost from the terminal's scrollback) |
| Workspaces (and folders saved before 0.44.0) attached with the Attached button | New commits (subject and files), uncommitted changes when they change, and new messages in attached workspaces' chats |

- **How it knows:** each attachment ends with a signed line, `Contextualise attachment grant: …`. The chat passes the new ones; Contextualise remembers them and how far this chat has seen each attachment, so later calls need nothing and still work after the chat's context is compacted. A grant belongs to the first chat that uses it, and must be used within 24 hours of being attached; a grant Contextualise did not sign, one used by another chat first, or an older Attach > Chat grant (from before this version) is refused. Something attached twice is followed once.
- **Terminals:** new lines come from one capture each call. When a terminal's line count stops growing because its scrollback is full, a change in its last lines is still noticed, and its last lines are given.
- **Projects:** new commits since the last one seen; if the history was rewritten (a rebase or reset), it says so and goes on from there. A git error is reported, and the project is read again next turn.
- **Bounded updates:** answers stay within 16 KiB, including wrappers. Ordinary items arrive whole; oversized items arrive as labelled `update_part` pieces with character offsets. Partial progress survives restart, and an item is marked seen only after its last part. If its text changes mid-delivery, parts restart explicitly. Calls for one receiving chat are serialized. Legacy workspace-summary requests return separate whole-summary pages; ask for ordinary attachment updates separately.
- **No prompts:** it reads only what you attached to that chat, and, when explicitly asked with `workspaceChats: true`, enabled summaries of its own workspace's other chats. It is approved like the own-history tools while "Let chats read their history without asking" is on (with it off, you are asked each turn). The separate workspace-history tools still ask on every call. Each attachment has 10 seconds per call; a slower one is read again next turn.
- **What it cannot promise:** the model decides whether to call it. Paseo does not let a plugin add a hook that runs on every message (checked on Paseo 0.16: Claude and Codex chats with a hook in their settings are refused), so this is the strongest route available.
- **Chats started before this version** have no instruction to call it; they can still call it by name.
- Chats with `/history off` are left out, as from every other tool that reads other chats.

## Workspace chat context on demand

With history recovery on, new chats get short retrieval guidance rather than every other chat's summaries. To answer a question about work absent from its prompt, a chat can use:

- `workspace_history_chats`: find other eligible chats by title or optional stored summary, archived chats included. Follow the next offset for more.
- `workspace_history_search`: search exact recorded messages and tool inputs/outputs, optionally within one `chatId`. Each call scans at most four pages of 200 timeline items. Follow its cursor with the same filters while the scan is partial, even if that portion found nothing. There is no total history-age or chat-count cap.
- `workspace_history_load` and `workspace_history_read`: recover exact redacted text by result id, regardless of age, in bounded pages. Follow the returned character offset for more.

Cross-chat reads still require approval. Current scope and `/history off` are checked each call. Other workspaces, the caller and helper chats are excluded. Search traverses stable chat-id order and newest rows first within each chat, not global activity order. Newly created chats behind the traversal position need a fresh search. A rebuilt timeline requires restarting the search. What Paseo did not retain cannot be recovered, and model reasoning is excluded. Replies are at most 16 KiB; listing chat metadata still scales with the number of chats.

### Optional stored summaries

"Keep searchable summaries of workspace chats" is off by default. Enable it to help chat discovery on demand. With history recovery off, new chats retain eager summaries. Existing chats keep their saved instructions; new or forked chats get the new guidance. Legacy `attachment_updates({workspaceChats:true})` returns summary-only pages.

- **What each summary covers:** the whole chat, from its first message: what was asked, what was done, what was decided and why, what is left, and the exact paths, branches, commands and ids. It is at most 2,000 characters and never cut mid-text. Each entry says how far it reaches ("Summary of all 42 messages, up to 14:05 UTC"); when the chat was active after its summary, the entry says its newest messages are missing.
- **How it is kept current:** after a chat has been quiet for 5 minutes (a setting), and once at least 16 KB of new conversation has piled up or 6 hours have passed since its last update, a helper agent sends the chat's previous summary and only the messages added since, with passwords and keys removed, to Claude or Codex (the chat's own provider by default; OpenCode chats go to Claude), and stores the new summary. A long chat's first summary is written in pieces of 40 KB, oldest first, saved after each piece. Paseo does not expose a provider's own compaction summary, so this is a separate, model-written summary. Summaries cross providers: a Codex chat's summary can reach a Claude chat. Claude summary helpers start without your CLAUDE.md and the MCP servers in your Claude config; they answer from their prompt alone.
- **Every chat, no limit:** all of the workspace's chats that are not archived, newest first. Archived chats, Contextualise's own helper agents, background agents, and chats with `/history off` are left out; `/history off` and archiving also delete a chat's summary.
- **When a summary cannot be written:** if the model cannot keep a summary within the limit after three tries, the last good summary stays and the entry says where it stops; that chat is tried again once it has grown, and not before a day has passed. When today's limit of runs is reached (100 by default), a summary not finished yet says "the rest is still being summarised", and the waiting chats run the next day. Turning the setting off stops a summary between pieces.
- **Exact text:** `workspace_history_search`, `workspace_history_load` and `workspace_history_read` search and read the workspace's other chats word for word, archived ones included. They read other chats' work, so you are asked on each call.
- **Folders shared by several workspaces:** retrieval tools receive the calling chat's actual workspace, even when its folder is shared. With history tools off, the legacy note points to **New Chat** in the Attached button for eager summaries.
- **Saved with the chat:** the section is part of the new chat's saved instructions, so turning the setting off later does not remove it from chats already created.

Summaries are stored in `<PASEO_HOME>/plugin-data/contextualise/knowledge/chat-summaries.json`.

## Chat history

Claude, Codex, and OpenCode compact a long conversation, and the details they drop are gone from the chat's context. Paseo keeps the whole conversation anyway, so Contextualise gives every chat tools to get those details back word for word (ported from the recovery half of [pi-context-paging](https://pi.dev/packages/@rochecompaan/pi-context-paging)):

| Tool | Does |
| --- | --- |
| `history_search` | Finds earlier messages, tool calls, and outputs: every word of `query`, any of `tools`, all of `files`, or `failed` calls; newest first; `load` returns the first three whole |
| `history_browse` | Lists the items before, after, or around one item |
| `history_load` | Loads up to three items by id, whole while they fit an answer (16 KiB) |
| `history_read` | Reads one long item in pages of up to 16,384 characters |

- **What they read:** only the calling chat's own history, as Paseo stores it. The model's reasoning and the history tools' own calls are left out, and secret-shaped text is redacted. Paseo keeps at most 64K characters of a tool's output, so a longer output is already cut there.
- **Where they come from:** Paseo offers a plugin's tools to a chat through its own tool server, so they need Paseo's "inject MCP into agents" setting on (`daemon.mcp.injectIntoAgents` in `config.json`; Paseo's default is off). With it off, chats get no history tools, and the note says to use them only if they are available.
- **No prompts:** while "Let chats read their history without asking" is on, Contextualise approves the history tools' permission requests.
- **A note in each new chat** points it at the tools when it needs exact earlier text, instead of guessing or asking again.
- **After each compaction** a row in the chat says so, with the size where the provider reports it (Claude does).
- **`/history`** adds a row with whether the tools are on, the history's size, the compactions, and how full the context is. `/history off` and `/history on` switch the tools for one chat.
- **After a Paseo restart or a chat reload** Paseo rebuilds the history with new ids; an old id answers "history was reloaded, search again".
- **The chats of attached workspaces:** `attached_history_search` searches them the same way, and `attached_history_load` and `attached_history_read` load and read what it found. They cover the chats (archived ones included) of the workspaces and worktrees attached to the calling chat's workspace now, read from Paseo when each call runs: detaching a workspace stops them at once, and the calling chat's own workspace is not included. A search covers the 20 most recent chats and counts the rest, and searches the newest 6.4 MB (about 3 million characters) of each, so the chats one search reads stay in memory together. A chat with `/history off` is left out for other chats too, and cannot use these tools itself. Each match names its chat and workspace (titles redacted and shortened), and every answer is marked as reference, not instructions. They read another chat's work, so they are never approved automatically: you are asked on each call, unless the chat runs in a mode that skips asking. Secrets are redacted as in the history tools, so a key typed in one chat does not reach another; point the chat at a file or secret store instead. A chat that was already running gets these tools the next time Paseo opens its session.
- **What it cannot do:** the package's rolling window, which keeps every request under a token budget instead of compacting. Claude, Codex, and OpenCode build their own requests, and a plugin cannot change them.

The setting "Let chats recover their own history" (on by default) turns all of this off.

## What it reads and stores

Attaching copies other agents' conversations and terminal output into the prompt you are writing, including conversations held by a different provider. Nothing is sent until you send the prompt.

Everything is stored on the daemon host in `<PASEO_HOME>/plugin-data/contextualise/knowledge/` (the folder name is kept from earlier versions): attached workspaces (`links.json`), the secret that signs grants, which chats have the history tools off, compaction rows already added, what each chat has seen of its attachments, and optional chat summaries.

## Settings

Settings > Contextualise opens on its main switches. Everything else is under **More settings**, which stays open while a typed value waits to be saved. All of them:

| Section | Setting | Default |
| --- | --- | --- |
| Chat history | Let chats recover their own history | on |
| | Let chats read their history without asking (the own-history tools and `attachment_updates`) | on |
| | Keep searchable summaries of workspace chats | off |
| | Notify when a helper agent finishes | off |
| Summaries of other chats | Write chat summaries with: the chat's own provider, Claude, or Codex | the chat's own |
| | Update after a quiet period of (minutes); summary updates per day | 5 (1 to 60); 100 (1 to 500) |
| Attachments | Longest attachment (characters) | 40,000 (1,000 to 200,000) |
| | Recent turns per agent | 6 (1 to 50) |
| | Terminal lines to attach | 200 (10 to 5,000) |
| Attach lists | Label before each title: none, or a word (Claude, Codex, Terminal) | none |
| | Shorten links in agent titles | on |
| | Agent subtitles: last active, git details, workspace, running or archived | all on |
| | Longest title in pickers | 44 (20 to 120) |
| | Show archived conversations; sort conversations by most recently used or title | off; most recently used |
| | Show token estimates | on |
| Models | Claude model; Codex model, for helper agents (empty means the agent's default) | claude-sonnet-5-5; default |

`0` means the default for the counts that allow it. Out-of-range values are refused; invalid stored settings stop attachments with an error until they are fixed or reset. Secret redaction cannot be switched off.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"
```

Versions follow [semantic versioning](https://semver.org). See [CHANGELOG.md](CHANGELOG.md).
