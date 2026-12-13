import { type PluginSurfaceProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { type SnapshotSettings, snapshotSettings } from "../shared/contracts";
import { toolPolicyRpc } from "../shared/linked-projects";
import { textStyles } from "./parts/rules";
import { keepsOpen, saveRowKey, withDraft, withoutError } from "./settings-drafts";
import { toolPolicyLines } from "./tool-policy-note";

type NumberKey = "workspaceSummaryQuietMinutes" | "workspaceSummaryMaxPerDay" | "pickerTitleMaxChars" | "snapshotMaxChars" | "turnsPerAgent" | "terminalLines";
type TextKey = "claudeFetchModel" | "codexFetchModel";
type DraftKey = NumberKey | TextKey;
type SwitchKey = "shortenLinks" | "agentShowWorkspace" | "agentShowStatus" | "agentShowActivity" | "agentShowGit" | "includeArchivedAgents" | "showTokenEstimates";
// A typed setting: shown as a draft until Save.
type Field<Key extends DraftKey = DraftKey> = { key: Key; label: string; hint: string; placeholder?: string };

const ATTACHMENT_NUMBERS: ReadonlyArray<Field<NumberKey>> = [
  { key: "snapshotMaxChars", label: "Longest attachment (characters)", hint: "How much text one attachment can add to your message (default 40,000, about 25 pages)." },
  { key: "turnsPerAgent", label: "Messages to include from each conversation", hint: "How many of an agent's latest back-and-forths go into an attachment (default 6)." },
  { key: "terminalLines", label: "Terminal lines to include", hint: "The newest lines of the terminal are attached (default 200)." },
];
const PICKER_SWITCHES: ReadonlyArray<{ key: SwitchKey; label: string; hint: string }> = [
  { key: "shortenLinks", label: "Shorten links in titles", hint: "Shows github.com/…/pull/12 instead of the whole address, so more of the title fits." },
  { key: "agentShowWorkspace", label: "Show the workspace", hint: "Shown in grey after the title, unless the title already names it." },
  { key: "agentShowStatus", label: "Show running or archived", hint: "Shown in grey after the title." },
  { key: "agentShowActivity", label: "Show when it was last used", hint: "Shown first in grey, for example: 5 min ago." },
  { key: "agentShowGit", label: "Show branch and pull request", hint: "Shown in grey after the time: the branch, unsaved changes (+12 −3), and the pull request (PR #42), when known." },
  { key: "includeArchivedAgents", label: "Show archived conversations", hint: "When on, archived conversations are listed after the others." },
  { key: "showTokenEstimates", label: "Show the size of each attachment", hint: "A rough guide to how much each one adds to your message, for example ~1.2k tokens at the end of the row." },
];
const PREFIX_OPTIONS = [
  { label: "None", value: "none" as const },
  { label: "A word (Claude, Codex, Terminal)", value: "word" as const },
];
const AGENT_SORT_OPTIONS = [
  { label: "Most recently used", value: "recent" as const },
  { label: "Title", value: "title" as const },
];
const TITLE_LENGTH_FIELD: Field<NumberKey> = { key: "pickerTitleMaxChars", label: "Longest title in lists (characters)", hint: "Longer titles end in … so the grey details beside them stay visible (default 44)." };
const WORKSPACE_SUMMARY_NUMBERS: ReadonlyArray<Field<NumberKey>> = [
  { key: "workspaceSummaryQuietMinutes", label: "Update a chat's summary after this many quiet minutes", hint: "A new message restarts the wait (default 5). A chat with a summary is updated once 16 KB is new or 6 hours have passed; each update sends only what was added since." },
  { key: "workspaceSummaryMaxPerDay", label: "Most summary updates per day", hint: "Each model run counts once; a long chat's first summary takes one run per 40 KB (default 100)." },
];
const SUMMARY_PROVIDER_OPTIONS = [
  { label: "Same as the conversation (OpenCode conversations use Claude)", value: "same" as const },
  { label: "Always Claude", value: "claude" as const },
  { label: "Always Codex", value: "codex" as const },
];
const MODEL_FIELDS: readonly Field[] = [
  { key: "claudeFetchModel", label: "Claude model", hint: "Model id as Paseo lists it; empty uses Claude's default.", placeholder: "claude-sonnet-5-5" },
  { key: "codexFetchModel", label: "Codex model", hint: "Model id as Paseo lists it; empty uses Codex's default." },
];
const LIST_FIELDS = [TITLE_LENGTH_FIELD];
const keysOf = (fields: readonly Field[]): DraftKey[] => fields.map(({ key }) => key);
// Every typed field lives under More settings, so any draft or problem keeps it open.
const MORE_KEYS: readonly DraftKey[] = [...keysOf(WORKSPACE_SUMMARY_NUMBERS), ...keysOf(ATTACHMENT_NUMBERS), ...keysOf(LIST_FIELDS), ...keysOf(MODEL_FIELDS)];
const NUMBER_LABELS = new Map([...WORKSPACE_SUMMARY_NUMBERS, ...ATTACHMENT_NUMBERS, ...LIST_FIELDS].map(({ key, label }) => [key, label]));

function draftValue(values: SnapshotSettings, key: DraftKey): string {
  return String(values[key]);
}

export function SnapshotSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(snapshotSettings);
  const toolPolicy = useRpc(toolPolicyRpc);
  const policy = useQuery({ queryKey: ["contextualise", "tool-policy"], queryFn: () => toolPolicy({}) });
  const blockedLines = policy.data ? toolPolicyLines(policy.data.blocked) : [];
  const [drafts, setDrafts] = useState<Partial<Record<DraftKey, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<DraftKey, string>>>({});
  const [lastEdited, setLastEdited] = useState<DraftKey | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted, padding: 16 }}>Loading settings</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="Contextualise">
        <SettingsCard>
          <SettingsAction
            label="These settings could not be read"
            hint="Attachments and chat history stop working until this is fixed. Reset restores every setting to its default."
            error={settings.error}
            actionLabel="Reset to defaults"
            disabled={settings.saving}
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const values = settings.values;
  const persist = (next: SnapshotSettings) => void settings.save(next, settings.revision);

  // Typed fields are saved together; each one that does not parse gets its own message.
  const saveDrafts = () => {
    const next: Record<string, unknown> = { ...values };
    const problems: Partial<Record<DraftKey, string>> = {};
    for (const [key, raw] of Object.entries(drafts) as Array<[DraftKey, string]>) {
      const text = raw.trim();
      if (key === "claudeFetchModel" || key === "codexFetchModel") next[key] = text;
      else if (!/^\d+$/.test(text)) problems[key] = `Enter a whole number for "${NUMBER_LABELS.get(key)}" (got "${text}").`;
      else next[key] = Number(text);
    }
    const parsed = snapshotSettings.schema.safeParse(next);
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as DraftKey;
        problems[key] ??= `${issue.path.length > 1 ? `${issue.path.slice(1).join(".")}: ` : ""}${issue.message}`;
      }
    setErrors(problems);
    if (Object.keys(problems).length > 0 || !parsed.success) return;
    void settings.save(parsed.data, settings.revision).then((saved) => {
      if (saved) setDrafts({});
    });
  };
  const edit = (key: DraftKey, text: string) => {
    setDrafts((current) => withDraft(current, key, text, draftValue(values, key)));
    setErrors((current) => withoutError(current, key));
    setLastEdited(key);
  };
  const draftInput = ({ key, label, hint, placeholder }: Field) => (
    // Keyed by revision so a save shows the stored value (0 becomes the default), not the typed text.
    <SettingsInput
      key={`${key}:${settings.revision}`}
      label={label}
      hint={hint}
      placeholder={placeholder}
      initialValue={drafts[key] ?? draftValue(values, key)}
      error={errors[key] ?? null}
      disabled={settings.saving}
      onChangeText={(text) => edit(key, text)}
    />
  );
  // One Save, in the card of the field typed in last (or another waiting one); it saves every typed
  // field on the page, and names a problem in any of them, so nothing waits or fails out of sight.
  const unsaved = Object.keys(drafts).length;
  const saveKey = saveRowKey(lastEdited, drafts);
  const problems = Object.values(errors).join(" ");
  const saveRowFor = (keys: readonly DraftKey[]) =>
    saveKey !== null && keys.includes(saveKey) ? (
      <SettingsAction label={unsaved === 1 ? "1 unsaved change" : `${unsaved} unsaved changes`} actionLabel="Save" disabled={settings.saving} error={problems || settings.saveError} onPress={saveDrafts} />
    ) : null;
  const moreShown = moreOpen || keepsOpen(MORE_KEYS, drafts, errors);

  return (
    <>
      <SettingsSection title="Chat history">
        <SettingsCard>
          <SettingsSwitch
            label="Let chats recover their own history"
            hint="Gives every chat tools to search and reload its earlier messages and outputs word for word, including what was dropped when its context was compacted, and adds a row to the chat after each compaction."
            value={values.historyTools}
            disabled={settings.saving}
            onValueChange={(value) => persist({ ...values, historyTools: value })}
          />
          <SettingsSwitch
            label="Let chats read their history without asking"
            hint="Reading a chat's own history and what changed in its attachments only reads what is already yours; when off, you approve each read."
            value={values.knowledgeAutoApproveTools}
            disabled={settings.saving || !values.historyTools}
            onValueChange={(value) => persist({ ...values, knowledgeAutoApproveTools: value })}
          />
          <SettingsSwitch
            label="Keep searchable summaries of workspace chats"
            hint="Off by default. A helper sends chat text to Claude or Codex with passwords and keys removed to keep short summaries. Chats find and read them when needed instead of loading them all at startup. With history recovery off, new chats still get the summaries. Uses some of your plan."
            value={values.workspaceSummaries}
            disabled={settings.saving}
            onValueChange={(value) => persist({ ...values, workspaceSummaries: value })}
          />
          <SettingsSwitch
            label="Notify when a helper agent finishes"
            hint="Off by default. Contextualise's helper agents (chat summaries) finish quietly; on, each one raises Paseo's Agent finished notification."
            value={values.notifyBackgroundWork}
            disabled={settings.saving}
            onValueChange={(value) => persist({ ...values, notifyBackgroundWork: value })}
          />
        </SettingsCard>
        {/* Paseo's tool policy, set per provider in Paseo's settings, keeps these tools from chats. */}
        {blockedLines.map((line) => (
          <Text key={line} style={{ ...textStyles(theme.fontSize).note, color: theme.colors.foregroundMuted, paddingHorizontal: 4 }}>
            {line}
          </Text>
        ))}
      </SettingsSection>
      {/* The Attached popover stays a list and a search box; how attaching works is said here. */}
      <SettingsSection title="Attached workspaces">
        <SettingsCard>
          <SettingsRow label="What attaching does" hint="Every new Claude, Codex, or OpenCode chat in that workspace can read and edit the attached workspace's folder as well as its own. Other workspaces, even of the same project, are not affected." />
          <SettingsRow label="How to attach" hint="Pick a workspace in Attach > Workspace, or use the Attached button above the message box: its Workspaces tab attaches another workspace: a worktree's own folder (such as another project's checkout on a branch), or a local workspace as a whole, which brings its folder when that folder is one repository." />
          <SettingsRow label="Chats already running" hint="They keep the folders they started with. Use New Chat in the Attached button, or Fork Chat (a new chat that carries this conversation), to edit an attached workspace." />
          <SettingsRow label="Workspaces that share a folder" hint="Chats started from Paseo's own new-chat button there cannot be told apart, so they get no attached workspaces. Use New Chat in the Attached button instead." />
        </SettingsCard>
      </SettingsSection>
      {/* Rarely changed, so closed until asked for; the groups below are its contents. */}
      <SettingsSection
        title="More settings"
        trailing={
          <Pressable onPress={() => setMoreOpen(!moreShown)} hitSlop={10} accessibilityRole="button" accessibilityState={{ expanded: moreShown }} accessibilityLabel={moreShown ? "Hide more settings" : "Show more settings"}>
            <Text style={{ ...textStyles(theme.fontSize).body, color: theme.colors.accent }}>{moreShown ? "Hide" : "Show"}</Text>
          </Pressable>
        }
      >
        {null}
      </SettingsSection>
      {moreShown ? (
        <>
          <SettingsSection title="Summaries of other chats">
            <SettingsCard>
              <SettingsSelect
                label="Write chat summaries with"
                hint="Uses the models chosen under Models."
                value={values.workspaceSummaryProvider}
                options={SUMMARY_PROVIDER_OPTIONS}
                disabled={settings.saving || !values.workspaceSummaries}
                onValueChange={(value) => persist({ ...values, workspaceSummaryProvider: value })}
              />
              {WORKSPACE_SUMMARY_NUMBERS.map(draftInput)}
              {saveRowFor(keysOf(WORKSPACE_SUMMARY_NUMBERS))}
            </SettingsCard>
          </SettingsSection>
          <SettingsSection title="Attachments">
            <SettingsCard>
              {ATTACHMENT_NUMBERS.map(draftInput)}
              {saveRowFor(keysOf(ATTACHMENT_NUMBERS))}
            </SettingsCard>
          </SettingsSection>
          <SettingsSection title="Attach lists">
            <SettingsCard>
              <SettingsSelect
                label="Label before each title"
                hint="A word before each title in the Attach lists, such as Claude or Terminal."
                value={values.pickerPrefix}
                options={PREFIX_OPTIONS}
                disabled={settings.saving}
                onValueChange={(value) => persist({ ...values, pickerPrefix: value })}
              />
              <SettingsSelect label="Sort conversations by" value={values.agentSort} options={AGENT_SORT_OPTIONS} disabled={settings.saving} onValueChange={(value) => persist({ ...values, agentSort: value })} />
              {PICKER_SWITCHES.map(({ key, label, hint }) => (
                <SettingsSwitch key={key} label={label} hint={hint} value={values[key]} disabled={settings.saving} onValueChange={(value) => persist({ ...values, [key]: value })} />
              ))}
              {LIST_FIELDS.map(draftInput)}
              {saveRowFor(keysOf(LIST_FIELDS))}
            </SettingsCard>
          </SettingsSection>
          <SettingsSection title="Models">
            <SettingsCard>
              {MODEL_FIELDS.map(draftInput)}
              {saveRowFor(keysOf(MODEL_FIELDS))}
              <SettingsAction label="Reset everything" hint="Puts every Contextualise setting back to its default." actionLabel="Reset" disabled={settings.saving} onPress={() => void settings.reset()} />
            </SettingsCard>
          </SettingsSection>
        </>
      ) : null}
    </>
  );
}
