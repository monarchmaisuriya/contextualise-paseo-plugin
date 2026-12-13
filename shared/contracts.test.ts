import { expect, test } from "vitest";
import { errorText } from "../client/errors";
import { snapshotSettingsSchema } from "./contracts";

test("settings: 0 means the default, out-of-range values are invalid", () => {
  expect(snapshotSettingsSchema.parse({ terminalLines: 0 })).toMatchObject({ snapshotMaxChars: 40_000, turnsPerAgent: 6, terminalLines: 200 });
  // A setting removed in 0.16.0 is dropped from stored values instead of making them invalid.
  expect(snapshotSettingsSchema.parse({ resultsPerSearch: 20 })).not.toHaveProperty("resultsPerSearch");
  expect(snapshotSettingsSchema.parse({})).toMatchObject({ pickerPrefix: "none", shortenLinks: true, agentShowWorkspace: true, agentShowStatus: true, agentShowActivity: true, includeArchivedAgents: false, historyTools: true, knowledgeAutoApproveTools: true });
  expect(snapshotSettingsSchema.safeParse({ pickerPrefix: "icon" }).success).toBe(false);
  expect(snapshotSettingsSchema.safeParse({ terminalLines: 9 }).success).toBe(false);
  expect(snapshotSettingsSchema.safeParse({ snapshotMaxChars: -1 }).success).toBe(false);
});

test("settings saved by 0.43 still read, keeping the values that remain and dropping tag, fetch, and knowledge ones", () => {
  const saved = {
    tagsEnabled: false, showPill: false, pillLabel: "count", fetchProvider: "codex", customRoutes: [{ vendor: "jira", provider: "codex", server: "x", tools: ["y"] }],
    knowledgeEnabled: false, knowledgePort: 7000, knowledgeMapParts: ["brief"], knowledgeGenerate: true, memoriseSuggestions: false,
    historyTools: false, knowledgeAutoApproveTools: false, claudeFetchModel: "claude-x", workspaceSummaries: true, turnsPerAgent: 9,
  };
  const read = snapshotSettingsSchema.parse(saved);
  expect(read).toMatchObject({ historyTools: false, knowledgeAutoApproveTools: false, claudeFetchModel: "claude-x", workspaceSummaries: true, turnsPerAgent: 9 });
  for (const gone of ["tagsEnabled", "showPill", "pillLabel", "fetchProvider", "customRoutes", "knowledgeEnabled", "knowledgePort", "knowledgeMapParts", "knowledgeGenerate", "memoriseSuggestions"]) expect(read).not.toHaveProperty(gone);
});

test("error toasts show the plugin's message without transport noise", () => {
  expect(errorText(new Error("Request failed: Contextualise settings are invalid (x). requestType=plugin.rpc.invoke.request code=handler_error"))).toBe("Contextualise settings are invalid (x).");
  expect(errorText(new Error('Request failed: [{"code":"custom","message":"Give a workspace to attach","path":["path"]}] requestType=plugin.rpc.invoke.request code=handler_error'))).toBe("Give a workspace to attach");
  expect(errorText("plain")).toBe("plain");
  expect(errorText(new Error("Request failed: Saved, but the confirmation row could not be added: Request failed: Unknown agent 'a1' requestType=agent.timeline.append.request code=handler_error requestType=plugin.rpc.invoke.request code=handler_error"))).toBe(
    "Saved, but the confirmation row could not be added: Unknown agent 'a1'",
  );
});
