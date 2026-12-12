import { expect, test } from "vitest";
import { toolPolicyLines } from "./tool-policy-note";

test("names each provider's blocked tools on one line, and shows nothing when none are blocked", () => {
  expect(toolPolicyLines([])).toEqual([]);
  expect(toolPolicyLines([{ provider: "claude", tools: [] }])).toEqual([]);
  expect(toolPolicyLines([{ provider: "claude", tools: ["history_read"] }, { provider: "codex", tools: ["history_load", "workspace_attach"] }])).toEqual([
    "Blocked by tool policy for claude: history_read",
    "Blocked by tool policy for codex: history_load, workspace_attach",
  ]);
});
