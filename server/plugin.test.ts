import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { snapshotSettingsSchema } from "../shared/contracts";
import { contributeAttachments } from "./plugin";

let home: string;
let rpcs: Map<string, unknown>;
let hooks: string[];
let stop: () => Promise<void>;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "contextualise-plugin-"));
  rpcs = new Map();
  hooks = [];
  const values = snapshotSettingsSchema.parse({ historyTools: false });
  const server = {
    registerSettings: () => ({ read: async () => ({ status: "ready", revision: "r", values }), subscribe: () => () => {} }),
    handle: (contract: { name: string }, handler: unknown) => rpcs.set(contract.name, handler),
    addHook: (name: string) => hooks.push(name),
    dataDir: join(home, "plugin-data", "contextualise"),
  };
  stop = contributeAttachments(server as never);
});
afterEach(async () => {
  await stop();
  rmSync(home, { recursive: true, force: true });
});

it("answers only the attachment, workspace, and chat history calls: no tag, fetch, pin, or knowledge call", () => {
  expect([...rpcs.keys()].sort()).toEqual([
    "agents.search",
    "context.chat",
    "history.command",
    "links.add",
    "links.count",
    "links.list",
    "links.new-chat",
    "links.remove",
    "links.workspace-files",
    "links.workspaces-search",
    "terminals.search",
    "tools.policy",
  ]);
  expect([...new Set(hooks)].sort()).toEqual(["agent.archive.after", "agent.create.before", "agent.open.before", "agent.permission.before", "agent.turn.after", "agent.turn.before"]);
});
