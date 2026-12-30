import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotSettingsSchema, type SnapshotSettings } from "../shared/contracts";
import { WorkspaceLinks } from "./links";
import { SECTION_END, SECTION_START } from "./prompt-section";
import { contributeWorkspaces, type WorkspaceContribution } from "./workspace-plugin";
import { callScoped } from "./test-scoped-paseo";

type Handler = (...args: never[]) => unknown;
const REQUEST_HOOKS = new Set(["workspace.create.before", "agent.create.before", "agent.open.before"]);

describe("contributeWorkspaces", () => {
  let home: string;
  let top: string;
  let values: SnapshotSettings;
  let settingsProblem: Error | null;
  let contribution: WorkspaceContribution;
  let plugins: Record<string, unknown>;
  const before = new Map<string, Handler>();
  const rpcs = new Map<string, Handler>();
  const on = new Map<string, Handler[]>();
  // What the permission hook decided, by request id. Paseo 0.23 has not listed the request while the hook
  // runs, so answering it any other way is not possible.
  const decided = new Map<string, unknown>();
  const respondToPermission = async () => {
    throw new Error("the request is not pending yet");
  };
  const workspaceEntries: { id: string; workspaceDirectory: string; background?: boolean; projectId?: string; name?: string; projectDisplayName?: string; workspaceKind?: string; gitRuntime?: { currentBranch: string } }[] = [];
  const projectEntries: { projectId: string; projectDisplayName: string; projectCustomName?: string | null; projectRootPath: string }[] = [];
  const agentEntries: { agent: Record<string, unknown> }[] = [];
  let agentsDown = false;
  let workspaceLists = 0;
  const timeline = [
    { item: { type: "user_message", text: "Document the queue" }, timestamp: "2026-10-29T10:00:00.000Z" },
    { item: { type: "tool_call", name: "edit", status: "completed", detail: { type: "edit", filePath: "README.md" } }, timestamp: "2026-10-29T10:01:00.000Z" },
  ];
  const paseo = {
    config: { get: async () => ({ requestId: "r", config: { plugins } }) },
    // Like Paseo, background workspaces are listed only when asked for.
    projects: { list: async () => ({ requestId: "r", projects: projectEntries }) },
    workspaces: {
      list: async (options?: { includeBackground?: boolean }) => {
        workspaceLists += 1;
        return { entries: workspaceEntries.filter((entry) => options?.includeBackground || !entry.background), pageInfo: { hasMore: false, nextCursor: null } };
      },
      // Like Paseo, one workspace by id, background ones too; null when it has none.
      ref: (id: string) => ({ refresh: async () => workspaceEntries.find((entry) => entry.id === id) ?? null }),
    },
    agents: {
      list: async () => {
        if (agentsDown) throw new Error("daemon busy");
        return { entries: agentEntries, pageInfo: { hasMore: false, nextCursor: null } };
      },
      ref: () => ({ respondToPermission, timeline: { refetch: async () => ({ entries: timeline, hasOlder: false, startCursor: null }) } }),
    },
  };
  const create = (cwd: string, config: Record<string, unknown> = {}) =>
    (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ config: { systemPrompt?: string; mcpServers: Record<string, unknown> } }>)({ request: { config: { provider: "claude", cwd, ...config } } }, { paseo });
  const call = async (name: string, input: unknown) => {
    const scoped = callScoped(paseo);
    try {
      return await (rpcs.get(name) as (input: unknown, context: unknown) => Promise<unknown>)(input, { paseo: scoped.api });
    } finally {
      scoped.end();
    }
  };
  const emit = async (name: string, event: unknown) => {
    for (const handler of on.get(name) ?? []) {
      const decision = await (handler as (event: unknown, context: unknown) => Promise<unknown>)(event, { paseo });
      if (decision !== undefined) decided.set((event as { request: { id: string } }).request.id, decision);
    }
  };

  it("tells new chats to request approval for workspace attachments", async () => {
    const made = await create(top);
    expect(made.config.systemPrompt).toContain("workspace_attach with approval");
    expect(made.config.systemPrompt).toContain("not this already-running process");
  });

  it("offers removable workspace references and applies only approved grants to the tool's receiver", async () => {
    const api = realpathSync(mkdtempSync(join(tmpdir(), "workspace-source-")));
    workspaceEntries.push({ id: "source-workspace", workspaceDirectory: api, workspaceKind: "local", name: "Backend work", projectDisplayName: "Backend" });
    const payload = await call("links.workspaces-search", { query: "Backend" }) as { items: { id: string; text: string }[] };
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].id).toBe("source-workspace|workspace");
    const file = join(home, "plugin-data", "contextualise", "knowledge", "links.json");
    expect(existsSync(file)).toBe(false);
    const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> }[] }>)({ request: { cwd: top, tools: [] } }, { paseo });
    const tool = opened.tools.find((tool) => tool.name === "workspace_attach")!;
    const grant = payload.items[0].text.split("\n")[0].split(": ")[1];
    expect((await tool.execute({ grant: "forged" }, { agent: { workspaceId: "w-top" }, paseo })).isError).toBe(true);
    const wrongKind = (await contribution.conversationGrant("a2"))!.split("\n")[0].split("with grant: ")[1];
    expect((await tool.execute({ grant: wrongKind }, { agent: { workspaceId: "w-top" }, paseo })).isError).toBe(true);
    expect((await tool.execute({ grant }, { agent: { workspaceId: null }, paseo })).isError).toBe(true);
    const source = workspaceEntries.find((entry) => entry.id === "source-workspace")!;
    source.workspaceDirectory = top;
    expect((await tool.execute({ grant }, { agent: { workspaceId: "w-top" }, paseo })).isError).toBe(true);
    source.workspaceDirectory = api;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 3_600_001);
      expect((await tool.execute({ grant }, { agent: { workspaceId: "w-top" }, paseo })).isError).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    expect(existsSync(file)).toBe(false);
    const applied = await tool.execute({ grant }, { agent: { workspaceId: "w-top" }, paseo });
    expect(applied.text).toContain("New Chat");
    expect(JSON.parse(readFileSync(file, "utf8")).attachedWorkspaces["w-top"][0].workspaceId).toBe("source-workspace");
    expect((await tool.execute({ grant }, { agent: { workspaceId: "source-workspace" }, paseo })).isError).toBe(true);
  });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "contextualise-plugin-home-"));
    top = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-plugin-repo-")));
    execFileSync("git", ["init", "-q", top]);
    for (const [path, text] of [
      ["ARCHITECTURE.md", "# Overview\nOne daemon.\n"],
      ["README.md", "# Api\n"],
    ]) {
      mkdirSync(dirname(join(top, path)), { recursive: true });
      writeFileSync(join(top, path), text);
    }
    execFileSync("git", ["-C", top, "add", "-A"]);
    // Chat history is covered by its own tests; off here, so prompts compare exactly.
    values = snapshotSettingsSchema.parse({ historyTools: false });
    plugins = { contextualise: { source: "directory", path: process.cwd(), enabled: true } };
    settingsProblem = null;
    before.clear();
    rpcs.clear();
    on.clear();
    decided.clear();
    // Paseo knows the test repository as a project with one workspace.
    workspaceEntries.length = 0;
    workspaceEntries.push({ id: "w-top", workspaceDirectory: top, projectId: "p-top" });
    projectEntries.length = 0;
    projectEntries.push({ projectId: "p-top", projectDisplayName: basename(top), projectRootPath: top });
    const server = {
      // Request hooks (their result replaces the request) apart from event hooks, which only observe.
      addHook: (name: string, handler: Handler) => (REQUEST_HOOKS.has(name) ? before.set(name, handler) : on.set(name, [...(on.get(name) ?? []), handler])),
      handle: (contract: { name: string }, handler: Handler) => rpcs.set(contract.name, handler),
      paseo,
      dataDir: join(home, "plugin-data", "contextualise"),
    };
    contribution = contributeWorkspaces(server as never, {
      settings: async () => {
        if (settingsProblem) throw settingsProblem;
        return values;
      },
    });
  });
  afterEach(async () => {
    await contribution.stop();
    rmSync(home, { recursive: true, force: true });
    rmSync(top, { recursive: true, force: true });
  });

  it("saves what a new chat was given on the chat, keeping other plugins' metadata, and answers it for the chat's footer", async () => {
    // A chat Contextualise gave nothing to carries no context.
    const plain = await (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ metadata?: Record<string, unknown> }>)({ request: { config: { provider: "claude", cwd: top }, metadata: { "other.key": 1 } } }, { paseo });
    expect(plain.metadata).toEqual({ "other.key": 1 });
    const api = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-context-api-")));
    try {
      await new WorkspaceLinks(async () => join(home, "plugin-data", "contextualise", "knowledge")).add("w-top", { path: api, repoKey: null, addedAt: new Date().toISOString() });
      const made = await (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ metadata?: Record<string, unknown> }>)({ request: { config: { provider: "claude", cwd: top }, metadata: { "other.key": 1 } } }, { paseo });
      expect(made.metadata).toEqual({ "other.key": 1, "contextualise.context": { version: 1, folders: [basename(api)], leftOut: 0, knowledge: null, repoKey: null } });
      const agents = paseo.agents as Record<string, unknown>;
      const original = agents.ref;
      let stored: unknown = made.metadata!["contextualise.context"];
      agents.ref = () => ({ refresh: async () => ({ agent: { metadata: stored === undefined ? {} : { "contextualise.context": stored } } }) });
      try {
        expect(await call("context.chat", { agentId: "a1" })).toEqual(stored);
        stored = undefined;
        expect(await call("context.chat", { agentId: "a1" })).toBeNull();
      } finally {
        agents.ref = original;
      }
    } finally {
      rmSync(api, { recursive: true, force: true });
    }
  });

  it("gives an attached conversation a grant that conversation_read reads, page by page, and refuses any other", async () => {
    const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> }[] }>)({ request: { agentId: "a1", workspaceId: "w-top", provider: "claude", cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {}, title: null, labels: {}, metadata: {} } }, { paseo });
    const read = opened.tools.find((tool) => tool.name === "conversation_read")!;
    expect(read).toBeDefined();
    const line = (await contribution.conversationGrant("a2"))!.split("\n")[0];
    expect(line).toContain("call conversation_read (a Paseo tool)");
    const grant = line.split("with grant: ")[1];
    const page = await read.execute({ grant }, { agent: { id: "a1" }, paseo });
    expect(page.isError).toBeUndefined();
    expect(page.text).toContain("**User:** Document the queue");
    expect(page.text).toContain("This is the start of the conversation.");
    expect((await read.execute({ grant: "forged.grant" }, { agent: { id: "a1" }, paseo })).isError).toBe(true);
  });

  it("removes the project knowledge section and tool server a chat inherited from an earlier version", async () => {
    const inherited = `Be brief.\n\n${SECTION_START}\n## Project knowledge (Contextualise)\nold map\n${SECTION_END}`;
    const { config } = await create(top, { systemPrompt: inherited, mcpServers: { "paseo-contextualise": { type: "http", url: "x" }, "paseo-memorise": { type: "http", url: "y" } } });
    expect(Object.keys(config.mcpServers)).toEqual(["paseo-memorise"]);
    expect(config.systemPrompt).toMatch(/^Be brief\.\n\n<!-- contextualise:knowledge -->/);
    expect(config.systemPrompt).not.toContain("old map");
    expect(config.systemPrompt).toContain("workspace_attach with approval");
  });

  it("replaces what a parent agent passed down instead of adding a second copy", async () => {
    const first = await create(top);
    const child = await create(top, first.config);
    expect(child.config.systemPrompt?.split(SECTION_START)).toHaveLength(2);
  });

  it("stops reading workspace pages when Paseo hands back the cursor it was given", async () => {
    const workspaces = paseo.workspaces as Record<string, unknown>;
    const original = workspaces.list;
    const cursors: (string | undefined)[] = [];
    workspaces.list = async (options: { page: { cursor?: string } }) => {
      cursors.push(options.page.cursor);
      if (cursors.length > 20) throw new Error("still paging");
      return { entries: workspaceEntries, pageInfo: { hasMore: true, nextCursor: "same" } };
    };
    try {
      await create(top);
      // Each listing reads its first page, then the page at "same", which names "same" again, and stops.
      const firstPages = cursors.filter((cursor) => cursor === undefined).length;
      expect(firstPages).toBeGreaterThan(0);
      expect(cursors.filter((cursor) => cursor === "same")).toHaveLength(firstPages);
    } finally {
      workspaces.list = original;
    }
  });

  it("treats settings it cannot read as off for tool approval too, and logs the cause once", async () => {
    settingsProblem = new Error("settings file is broken");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: "p1", name: "mcp__paseo__history_search" } });
      await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: "p2", name: "mcp__paseo__history_search" } });
      expect([...decided]).toEqual([]);
      const causes = logged.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("count as off"));
      expect(causes).toEqual([expect.stringMatching(/^\[contextualise\] .*settings file is broken/)]);
    } finally {
      logged.mockRestore();
    }
  });

  describe("summaries of the workspace's other chats", () => {
    const createWith = (config: Record<string, unknown>, env?: Record<string, string>) =>
      (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ config: { systemPrompt?: string } }>)({ request: { config: { provider: "claude", cwd: top, ...config }, ...(env ? { env } : {}) } }, { paseo });
    const summary = (goal: string, updatedAt: string) => ({ summary: { goal, done: [], decisions: [], open: [], facts: [] }, anchor: { units: 2, tail: "x" }, messages: 2, coveredTo: "2026-11-11T09:00:00.000Z", updatedAt, complete: true });
    beforeEach(() => {
      values = { ...values, workspaceSummaries: true };
      const root = join(home, "plugin-data", "contextualise");
      workspaceEntries.push({ id: "w-bg", workspaceDirectory: join(home, "bg"), background: true });
      agentEntries.push(
        { agent: { id: "a-old", workspaceId: "w-top", cwd: top, provider: "claude", title: "Old work", updatedAt: "2026-11-11T08:00:00.000Z", status: "idle" } },
        { agent: { id: "a-new", workspaceId: "w-top", cwd: top, provider: "codex", title: "New work", updatedAt: "2026-11-11T11:00:00.000Z", status: "running" } },
        { agent: { id: "a-archived", workspaceId: "w-top", cwd: top, provider: "claude", title: "Archived", updatedAt: "2026-11-11T11:30:00.000Z", archivedAt: "2026-11-11T11:31:00.000Z" } },
        { agent: { id: "a-internal", workspaceId: "w-top", cwd: top, provider: "claude", title: "Helper", updatedAt: "2026-11-11T11:30:00.000Z", internal: true } },
        { agent: { id: "a-worker", workspaceId: "w-top", cwd: join(root, "workers", "x"), provider: "claude", title: "contextualise: summarise chat a-old", updatedAt: "2026-11-11T11:30:00.000Z" } },
        { agent: { id: "a-bg", workspaceId: "w-bg", cwd: join(home, "bg"), provider: "claude", title: "Background", updatedAt: "2026-11-11T11:30:00.000Z" } },
        { agent: { id: "a-elsewhere", workspaceId: "w-other", cwd: "/elsewhere", provider: "claude", title: "Other workspace", updatedAt: "2026-11-11T11:30:00.000Z" } },
      );
      mkdirSync(join(root, "knowledge"), { recursive: true });
      writeFileSync(join(root, "knowledge", "chat-summaries.json"), JSON.stringify({ version: 1, chats: { "a-old": summary("Ship the import", "2026-11-11T09:05:00.000Z"), "a-new": summary("Write the docs", "2026-11-11T10:00:00.000Z") } }));
    });
    afterEach(() => {
      agentEntries.splice(0);
    });

    it("gives a new chat every other chat of its workspace, newest first, with its summary, and none of the others", async () => {
      const prompt = (await createWith({ systemPrompt: "Be brief." })).config.systemPrompt!;
      expect(prompt).toContain("## Other chats in this workspace (Contextualise)");
      expect(prompt.indexOf('"New work"')).toBeLessThan(prompt.indexOf('"Old work"'));
      expect(prompt).toContain("Goal: Ship the import");
      // Active after its summary was written: the entry says its newest messages are missing.
      expect(prompt).toContain("Summary of its first 2 messages, up to 2026-11-11 09:00 UTC; the chat was active after that");
      for (const left of ["Archived", "Helper", "summarise chat", "Background", "Other workspace"]) expect(prompt).not.toContain(left);
    });

    it("leaves out a chat whose history M turned off, and adds nothing while the setting is off", async () => {
      const stored = () => Object.keys(JSON.parse(readFileSync(join(home, "plugin-data", "contextualise", "knowledge", "chat-summaries.json"), "utf8")).chats);
      await call("history.command", { agentId: "a-old", action: "off" });
      expect(stored()).toEqual(["a-new"]);
      await emit("agent.archive.after", { agent: { id: "a-new" }, archivedAt: "2026-11-11T12:00:00.000Z" });
      expect(stored()).toEqual([]);
      const prompt = (await createWith({})).config.systemPrompt!;
      expect(prompt).toContain('"New work"');
      expect(prompt).not.toContain('"Old work"');
      values = { ...values, workspaceSummaries: false };
      expect((await createWith({})).config.systemPrompt ?? "").not.toContain("Other chats in this workspace");
    });

    it("still creates the chat when Paseo cannot list chats, saying why, and keeps one section in a fork", async () => {
      agentsDown = true;
      try {
        expect((await createWith({})).config.systemPrompt).toContain("Contextualise could not list this workspace's other chats: daemon busy");
      } finally {
        agentsDown = false;
      }
      const first = (await createWith({ systemPrompt: "Be brief." })).config.systemPrompt!;
      const fork = (await createWith({ systemPrompt: first })).config.systemPrompt!;
      expect(fork.split("## Other chats in this workspace").length).toBe(2);
    });

    it("lets a chat search its workspace's other chats word for word, never approving it, and never its own or a worker's", async () => {
      type Tool = { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> };
      values = { ...values, historyTools: true };
      const agents = paseo.agents as Record<string, unknown>;
      const original = agents.ref;
      agents.ref = (agentId: string) => ({
        respondToPermission,
        timeline: { refetch: async () => ({ epoch: "e1", reset: false, entries: [{ item: { type: "user_message", text: `the list import in ${agentId}` }, timestamp: "2026-11-11T09:00:00.000Z", seqStart: 1 }], hasOlder: false, hasNewer: false, startCursor: null, endCursor: null, error: null }) },
      });
      try {
        const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: Tool[] }>)({ request: { agentId: "a-new", workspaceId: "w-top", provider: "claude", cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {} } }, { paseo });
        expect(opened.tools.map((entry) => entry.name).filter((name) => name.startsWith("workspace_history_"))).toEqual(["workspace_history_chats", "workspace_history_search", "workspace_history_load", "workspace_history_read"]);
        const found = (await opened.tools.find((entry) => entry.name === "workspace_history_search")!.execute({ query: "list import" }, { agent: { id: "a-new", workspaceId: "w-top" }, paseo })).text;
        expect(found).toContain("Quoted from M's other chats in this workspace.");
        // Archived chats are searched; the caller, workers, helpers and other workspaces are not.
        expect(found).toContain("the list import in a-old");
        expect(found).toContain("the list import in a-archived");
        for (const left of ["a-new", "a-worker", "a-internal", "a-bg", "a-elsewhere"]) expect(found).not.toContain(`the list import in ${left}`);
        decided.clear();
        await emit("agent.permission.before", { agent: { id: "a-new", cwd: top }, request: { id: "p-ws", name: "mcp__paseo__workspace_history_search" } });
        expect([...decided]).toEqual([]);
      } finally {
        agents.ref = original;
      }
    });

    it("creates the chat within the listing deadline when Paseo is slow, saying why", async () => {
      const agents = paseo.agents as Record<string, unknown>;
      const original = agents.list;
      agents.list = () => new Promise(() => undefined);
      try {
        const started = Date.now();
        expect((await createWith({})).config.systemPrompt).toContain("Contextualise could not list this workspace's other chats: Paseo took longer than 5 seconds to list them.");
        expect(Date.now() - started).toBeLessThan(8_000);
      } finally {
        agents.list = original;
      }
    }, 10_000);

    it("says so when it cannot tell the chat's workspace because the lookup failed", async () => {
      const workspaces = paseo.workspaces as Record<string, unknown>;
      const original = workspaces.list;
      workspaces.list = async () => {
        throw new Error("daemon restarting");
      };
      try {
        expect((await createWith({})).config.systemPrompt).toContain("Contextualise could not list this workspace's other chats: daemon restarting");
      } finally {
        workspaces.list = original;
      }
    });

    it("gives a chat in a shared folder the summaries on its first attachment_updates call, for its own workspace only", async () => {
      type Tool = { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> };
      values = { ...values, historyTools: true };
      workspaceEntries.push({ id: "w-twin", workspaceDirectory: top });
      const note = (await createWith({})).config.systemPrompt!;
      expect(note).toContain("workspace_history_chats");
      expect(note).not.toContain('"New work"');
      const agents = paseo.agents as Record<string, unknown>;
      const original = agents.ref;
      agents.ref = () => ({ respondToPermission, refresh: async () => {}, current: () => ({ createdAt: "2026-11-11T11:50:00.000Z" }), timeline: { refetch: async () => ({ epoch: "e1", reset: false, entries: [], hasOlder: false, hasNewer: false, startCursor: null, endCursor: null, error: null }) } });
      try {
        const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: Tool[] }>)({ request: { agentId: "a-new", workspaceId: "w-top", provider: "claude", cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {} } }, { paseo });
        const updates = opened.tools.find((entry) => entry.name === "attachment_updates")!;
        // The caller is a-new: it is left out; the other chat of its workspace is given with its summary.
        const grant = (await contribution.attachmentGrant({ kind: "chat-updates", agentId: "a-old", upTo: "2026-11-11T11:00:00.000Z" }))!.split(" ").at(-1)!;
        const given = (await updates.execute({ workspaceChats: true, grants: [grant] }, { agent: { id: "a-new", workspaceId: "w-top" }, paseo })).text;
        const delivery = JSON.parse(readFileSync(join(home, "plugin-data", "contextualise", "knowledge", "attachment-seen.json"), "utf8")).chats["a-new"];
        expect(delivery.grants).toEqual([grant]);
        expect(delivery.seen).toEqual({});
        expect(given).toContain("## Other chats in this workspace (Contextualise)");
        expect(given).toContain('"Old work"');
        expect(given).toContain("Goal: Ship the import");
        expect(given).not.toContain('"New work"');
        for (const left of ["Archived", "Helper", "summarise chat", "Background", "Other workspace"]) expect(given).not.toContain(left);
        expect(given).not.toContain("<!-- contextualise:workspace-chats -->");
        expect(given).toContain("attachment_updates");
        // Asked again: each chat is given once.
        expect((await updates.execute({ workspaceChats: true }, { agent: { id: "a-new", workspaceId: "w-top" }, paseo })).text).toContain("were already given to this chat");
        // No workspace in Paseo's context: nothing to give.
        expect((await updates.execute({ workspaceChats: true }, { agent: { id: "a-new", workspaceId: null }, paseo })).text).toContain("Paseo has no workspace for this chat");
        // Without the flag, only the updates.
        expect((await updates.execute({}, { agent: { id: "a-new", workspaceId: "w-top" }, paseo })).text).not.toContain("Other chats in this workspace");
        // With the summaries off, it says so.
        values = { ...values, workspaceSummaries: false };
        expect((await updates.execute({ workspaceChats: true }, { agent: { id: "a-new", workspaceId: "w-top" }, paseo })).text).toContain("Summaries of the workspace's other chats are off");
      } finally {
        agents.ref = original;
      }
    });

    it("says why in a folder several workspaces share, and gives the summaries to a chat started with New Chat there", async () => {
      workspaceEntries.push({ id: "w-twin", workspaceDirectory: top });
      const shared = (await createWith({})).config.systemPrompt!;
      expect(shared).toContain("This chat's folder is shared by several Paseo workspaces");
      expect(shared).not.toContain('"New work"');
      const marked = (await createWith({}, { CONTEXTUALISE_LINK_WORKSPACE: "w-top" })).config.systemPrompt!;
      expect(marked).toContain('"New work"');
    });
  });

  describe("chat history", () => {
    type Tool = { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> };
    const appended: { agentId: string; row: { id: string; kind: string; data: { title: string; lines: string[] } } }[] = [];
    let items: Record<string, unknown>[];
    let epoch: string;
    let originalRef: unknown;
    // A chat's projected timeline, paged like Paseo's refetch.
    const page = ({ direction, cursor, limit }: { direction: string; cursor?: { seq: number; epoch: string }; limit: number }) => {
      const rows = items.map((item, index) => ({ item, timestamp: "2026-11-08T05:00:00.000Z", seqStart: index + 1 }));
      const stale = cursor !== undefined && cursor.epoch !== epoch;
      const selected = direction === "after" && !stale ? rows.filter((row) => row.seqStart > cursor!.seq).slice(0, limit) : direction === "before" && !stale ? rows.filter((row) => row.seqStart < cursor!.seq).slice(-limit) : rows.slice(-limit);
      const first = selected[0]?.seqStart ?? 0;
      const last = selected.at(-1)?.seqStart ?? 0;
      return { epoch, reset: stale, entries: selected, hasOlder: first > 1, hasNewer: last < rows.length, startCursor: selected.length ? { epoch, seq: first } : null, endCursor: selected.length ? { epoch, seq: last } : null, error: null };
    };
    beforeEach(() => {
      values = { ...values, historyTools: true };
      items = [{ type: "user_message", text: "Run the tests" }, { type: "tool_call", name: "Bash", status: "failed", error: "exit 1", detail: { type: "shell", command: "npm test", output: "ECONNRESET at api.ts:12", exitCode: 1 } }, { type: "compaction", status: "completed", trigger: "auto", preTokens: 150_000 }, { type: "user_message", text: "Now fix it" }];
      epoch = "e1";
      appended.length = 0;
      const agents = paseo.agents as Record<string, unknown>;
      originalRef = agents.ref;
      agents.ref = (agentId: string) => ({ respondToPermission, refresh: async () => {}, lastUsage: { contextWindowUsedTokens: 50_000, contextWindowMaxTokens: 200_000 }, timeline: { refetch: async (options: Parameters<typeof page>[0]) => page(options), append: async (row: (typeof appended)[number]["row"]) => void appended.push({ agentId, row }) } });
    });
    afterEach(() => {
      (paseo.agents as Record<string, unknown>).ref = originalRef;
    });
    const toolsOf = async () => (await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: Tool[] }>)({ request: { agentId: "a1", workspaceId: "w1", provider: "claude", cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {} } }, { paseo })).tools;
    const tool = async (name: string) => (await toolsOf()).find((entry) => entry.name === name)!;
    const asChat = { agent: { id: "a1", workspaceId: "w1" }, paseo };

    it("gives every chat the four history tools, reading its own history word for word, and none while the setting is off", async () => {
      expect((await toolsOf()).map((entry) => entry.name).filter((name) => name.startsWith("history_"))).toEqual(["history_search", "history_browse", "history_load", "history_read"]);
      const found = await (await tool("history_search")).execute({ query: "econnreset", load: true }, asChat);
      expect(found.text).toContain("2@e1 · tool Bash, failed");
      expect(found.text).toContain("ECONNRESET at api.ts:12");
      expect((await (await tool("history_load")).execute({ ids: ["1@e1"] }, asChat)).text).toContain("You: Run the tests");
      expect((await (await tool("history_search")).execute({}, { agent: { id: null }, paseo })).isError).toBe(true);
      values = { ...values, historyTools: false };
      expect((await toolsOf()).some((entry) => entry.name.startsWith("history_"))).toBe(false);
    });

    it("gives fixed workspace retrieval guidance without eager summaries or inventory reads", async () => {
      values = { ...values, workspaceSummaries: true };
      agentsDown = true;
      const made = await create(top);
      agentsDown = false;
      expect(made.config.systemPrompt).toContain("workspace_history_chats");
      expect(made.config.systemPrompt).not.toContain("could not list this workspace's other chats");
      expect(made.config.systemPrompt).not.toContain("No summary yet");
    });

    const openWith = async (provider: string, capabilities?: { tools: boolean; disabledTools: string[]; appendSystemPrompt: boolean; mcpServers: boolean }) => (await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: Tool[] }>)({ request: { agentId: "a1", workspaceId: "w1", provider, cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {}, ...(capabilities ? { capabilities } : {}) } }, { paseo })).tools.map((entry) => entry.name);
    const able = { tools: true, disabledTools: [] as string[], appendSystemPrompt: true, mcpServers: true };

    it("adds no tools where Paseo cannot deliver them, and leaves out the ones its tool policy blocks", async () => {
      const all = await openWith("claude");
      expect(all).toContain("history_search");
      expect(all).toContain("conversation_read");
      expect(all).not.toContain("project_attach");
      expect(await openWith("claude", able)).toEqual(all);
      expect(await openWith("claude", { ...able, tools: false })).toEqual([]);
      const blocked = await openWith("claude", { ...able, disabledTools: ["history_search", "conversation_read", "some_other_tool"] });
      expect(blocked).toEqual(all.filter((name) => name !== "history_search" && name !== "conversation_read"));
    });

    it("remembers, per provider, which of its tools the tool policy blocked at the last open", async () => {
      const policy = async () => (await call("tools.policy", {})) as { blocked: { provider: string; tools: string[] }[] };
      expect((await policy()).blocked).toEqual([]);
      await openWith("codex", { ...able, disabledTools: ["workspace_attach", "history_load", "not_ours"] });
      await openWith("claude", { ...able, disabledTools: ["history_read"] });
      expect((await policy()).blocked).toEqual([{ provider: "claude", tools: ["history_read"] }, { provider: "codex", tools: ["history_load", "workspace_attach"] }]);
      await openWith("codex", able);
      await openWith("claude");
      expect((await policy()).blocked).toEqual([{ provider: "claude", tools: ["history_read"] }]);
    });

    it("leaves this plugin's worker tools and instructions untouched", async () => {
      const cwd = join(home, "plugin-data", "contextualise", "workers");
      const made = await create(cwd, { systemPrompt: "Worker task only" });
      expect(made.config.systemPrompt).toBe("Worker task only");
      const inherited = { name: "vendor_read" };
      const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: unknown[] }>)({ request: { agentId: "worker", cwd, tools: [inherited] } }, { paseo });
      expect(opened.tools).toEqual([inherited]);
    });

    it("tells a new chat about the tools, and leaves its tool policy alone (Paseo refuses preapproving its own server)", async () => {
      const made = (await (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ config: { systemPrompt?: string; toolPolicy?: { preapproved: { server: string; tool: string }[] } } }>)({ request: { config: { provider: "claude", cwd: top, systemPrompt: "Be brief." } } }, { paseo })).config;
      expect(made.systemPrompt).toContain("Be brief.");
      expect(made.systemPrompt).toContain("If the `history_search` tool is available");
      expect(made.toolPolicy).toBeUndefined();
      // A fork carries its parent's prompt: the note is replaced, not repeated.
      const again = (await (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ config: { systemPrompt?: string } }>)({ request: { config: { provider: "claude", cwd: top, systemPrompt: made.systemPrompt } } }, { paseo })).config;
      expect(again.systemPrompt?.split("## Chat history (Contextualise)").length).toBe(2);
    });

    it("allows a history tool asked for through Paseo's tool server", async () => {
      decided.clear();
      await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: "h1", name: "mcp__paseo__history_search" } });
      await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: "h2", name: "mcp__paseo__spawn_agent" } });
      expect([...decided]).toEqual([["h1", { type: "allow" }]]);
    });

    it("never approves conversation_read, workspace_attach, or the tools that read other chats", async () => {
      decided.clear();
      for (const tool of ["conversation_read", "workspace_attach", "attached_history_search", "workspace_history_search"]) {
        await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: tool, name: `mcp__paseo__${tool}` } });
        await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: `${tool}-mcp`, name: tool, mcp: { server: "paseo", tool } } });
      }
      expect([...decided]).toEqual([]);
    });

    it("denies every tool a summary helper asks for, so none waits for M", async () => {
      decided.clear();
      const helper = join(home, "plugin-data", "contextualise", "workers");
      await emit("agent.permission.before", { agent: { id: "w1", cwd: helper }, request: { id: "t1", name: "mcp__my-jira__get_issue" } });
      await emit("agent.permission.before", { agent: { id: "w1", cwd: join(helper, "sub") }, request: { id: "t2", name: "mcp__paseo__history_search" } });
      expect([...decided]).toEqual([
        ["t1", { type: "deny", message: expect.any(String) }],
        ["t2", { type: "deny", message: expect.any(String) }],
      ]);
    });

    it("adds one row for each compaction, however many turns end", async () => {
      await emit("agent.turn.after", { agent: { id: "a1", provider: "claude", cwd: top, title: null }, outcome: { kind: "completed" } });
      expect(appended.map(({ row }) => row.id)).toEqual(["compaction-e1-3"]);
      expect(appended[0].row.data.title).toBe("Context compacted automatically (about 150,000 tokens before)");
      await emit("agent.turn.after", { agent: { id: "a1", provider: "claude", cwd: top, title: null }, outcome: { kind: "completed" } });
      // After a restart Paseo rebuilds the timeline with new ids, and the compaction is still noted.
      epoch = "e2";
      await emit("agent.turn.after", { agent: { id: "a1", provider: "claude", cwd: top, title: null }, outcome: { kind: "completed" } });
      expect(appended).toHaveLength(1);
      // A chat with its history tools off gets no rows.
      await call("history.command", { agentId: "a2", action: "off" });
      await emit("agent.turn.after", { agent: { id: "a2", provider: "claude", cwd: top, title: null }, outcome: { kind: "completed" } });
      expect(appended.filter(({ agentId, row }) => agentId === "a2" && row.id.startsWith("compaction-"))).toEqual([]);
    });

    it("tells a chat what changed in an attached chat since it was attached, every turn, without asking M", async () => {
      const grantLine = (await contribution.conversationGrant("a2"))!;
      expect(grantLine).toContain("Contextualise attachment grant: ");
      const grant = grantLine.split("Contextualise attachment grant: ")[1].trim();
      // The attached chat gains a message after it was attached.
      const later = new Date(Date.now() + 60_000).toISOString();
      const agents = paseo.agents as Record<string, unknown>;
      agents.ref = (agentId: string) => ({
        respondToPermission,
        refresh: async () => {},
        current: () => ({ createdAt: "2026-11-08T00:00:00.000Z" }),
        timeline: { refetch: async () => ({ epoch: "e1", reset: false, entries: agentId === "a2" ? [{ item: { type: "user_message", text: "before the attachment" }, timestamp: "2026-11-08T05:00:00.000Z", seqStart: 1 }, { item: { type: "assistant_message", text: "Found the cause in api.ts" }, timestamp: later, seqStart: 2 }] : [], hasOlder: false, hasNewer: false, startCursor: null, endCursor: null, error: null }) },
      });
      const updates = await tool("attachment_updates");
      const first = (await updates.execute({ grants: [grant] }, asChat)).text;
      expect(first).toContain("agent: Found the cause in api.ts");
      expect(first).not.toContain("before the attachment");
      // Remembered: the next turn needs no grant, and has nothing new.
      expect((await updates.execute({}, asChat)).text).toContain("Nothing new in this chat's 1 attachment");
      const [payload, signature] = grant.split(".");
      const tampered = Buffer.from(signature, "base64url");
      tampered[0] ^= 1;
      expect((await updates.execute({ grants: [`${payload}.${tampered.toString("base64url")}`] }, asChat)).text).toContain("1 grant refused");
      // Attached a second time: still followed once.
      const again = (await contribution.conversationGrant("a2"))!.split("Contextualise attachment grant: ")[1].trim();
      expect(again).not.toBe(grant);
      expect((await updates.execute({ grants: [again] }, asChat)).text).toContain("Nothing new in this chat's 1 attachment");
      // A conversation_read grant (older attachments carry only that) is not a feed of the chat's future.
      const readLine = (await contribution.conversationGrant("a2"))!.split("\n").find((line) => line.includes("with grant: "));
      expect(readLine).toBeDefined();
      expect((await updates.execute({ grants: [readLine!.split("with grant: ")[1].trim()] }, asChat)).text).toContain("1 grant refused: not written by Contextualise, or changed.");
      // Approved without M, like the history tools.
      decided.clear();
      await emit("agent.permission.before", { agent: { id: "a1", cwd: top }, request: { id: "u1", name: "mcp__paseo__attachment_updates" } });
      expect([...decided]).toEqual([["u1", { type: "allow" }]]);
      // New chats are told to call it every turn.
      const made = (await (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<{ config: { systemPrompt?: string } }>)({ request: { config: { provider: "claude", cwd: top } } }, { paseo })).config;
      expect(made.systemPrompt).toContain("at the start of every turn, before answering, call it");
    });

    it("reports status with /history, and turns the tools off and on for one chat", async () => {
      expect(await call("history.command", { agentId: "a1", action: "status" })).toEqual({ title: "Reading this chat's history", lines: [] });
      await vi.waitFor(() => expect(appended.at(-1)?.row.data.title).toBe("Chat history tools: on"));
      const status = appended.at(-1)!.row;
      expect(status.kind).toBe("history-note");
      expect(status.data.lines.join("\n")).toContain("Compactions: 1");
      expect(status.data.lines.join("\n")).toContain("Context now: 50,000 of 200,000 tokens (25%)");
      await call("history.command", { agentId: "a1", action: "off" });
      expect((await (await tool("history_search")).execute({ query: "tests" }, asChat)).text).toContain("off for this chat");
      await call("history.command", { agentId: "a1", action: "on" });
      expect((await (await tool("history_search")).execute({ query: "tests" }, asChat)).text).toContain("You: Run the tests");
    });
  });

  describe("linked projects", () => {
    let api: string;
    let web2: string;
    type Created = { config: { systemPrompt?: string; providerOptions?: Record<string, unknown> }; env?: Record<string, string> };
    const createIn = (cwd: string, config: Record<string, unknown> = {}, env?: Record<string, string>) =>
      (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<Created>)({ request: { config: { provider: "claude", cwd, ...config }, ...(env ? { env } : {}) } }, { paseo });
    beforeEach(() => {
      api = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-linked-api-")));
      web2 = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-linked-web2-")));
      workspaceEntries.length = 0;
      workspaceEntries.push({ id: "w1", workspaceDirectory: top, projectId: "p-web" }, { id: "w2", workspaceDirectory: web2, projectId: "p-web2" });
      projectEntries.length = 0;
    });
    afterEach(() => {
      rmSync(api, { recursive: true, force: true });
      rmSync(web2, { recursive: true, force: true });
    });
    // A folder link as earlier versions saved it (the Projects tab and Attach > Project are gone, but
    // links already saved keep working until removed).
    const linkFolder = (workspaceId: string, path: string) => new WorkspaceLinks(async () => join(home, "plugin-data", "contextualise", "knowledge")).add(workspaceId, { path, repoKey: null, addedAt: new Date().toISOString() });

    it("gives every new Claude or Codex chat in the linked workspace the folder, and no chat in another workspace", async () => {
      await linkFolder("w1", api);
      const claude = await createIn(top);
      expect(claude.config.providerOptions).toEqual({ additionalDirectories: [api] });
      expect(claude.env).toEqual({ CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: "1" });
      expect(claude.config.systemPrompt).toContain(`## Attached projects (Contextualise)`);
      expect(claude.config.systemPrompt).toContain(`: ${api}`);
      expect((await createIn(top, { provider: "codex" })).config.providerOptions).toEqual({ sandbox_workspace_write: { writable_roots: [api] } });
      const other = await createIn(web2);
      expect(other.config.providerOptions).toBeUndefined();
      expect(other.config.systemPrompt ?? "").not.toContain("## Attached projects");
    });

    it("looks a workspace up by its id, without listing every workspace", async () => {
      workspaceEntries.push({ id: "wbg", workspaceDirectory: api, projectId: "p-api", background: true });
      workspaceLists = 0;
      expect(await call("links.workspace-files", { workspaceId: "w1", query: "" })).toEqual({ files: [] });
      expect(workspaceLists).toBe(0);
      await expect(call("links.workspace-files", { workspaceId: "w-gone", query: "" })).rejects.toThrow("Paseo has no workspace w-gone");
      // A New Chat marker naming a background workspace at another folder is not trusted.
      expect((await createIn(top, {}, { CONTEXTUALISE_LINK_WORKSPACE: "wbg" })).config.providerOptions).toBeUndefined();
    });

    it("uses the authoritative create workspace even when a shared-folder marker names another workspace", async () => {
      workspaceEntries.push({ id: "w3", workspaceDirectory: top, projectId: "p-web" });
      await linkFolder("w1", api);
      await linkFolder("w3", web2);
      const createFor = (workspaceId: string | null) =>
        (before.get("agent.create.before") as (input: unknown, context: unknown) => Promise<Created>)({ request: { workspaceId, config: { provider: "claude", cwd: top }, env: { CONTEXTUALISE_LINK_WORKSPACE: "w1" } } }, { paseo });
      expect((await createFor("w3")).config.providerOptions).toEqual({ additionalDirectories: [web2] });
      expect((await createFor(null)).config.providerOptions).toBeUndefined();
    });

    it("gives a provider other than Claude, Codex, or OpenCode no folder options, and says why", async () => {
      await linkFolder("w1", api);
      const created = await createIn(top, { provider: "pi" });
      expect(created.config.providerOptions).toBeUndefined();
      expect(created.config.systemPrompt).toContain("only to Claude, Codex, and OpenCode chats, not pi");
    });

    it("lets a new OpenCode chat edit the attached folder, and tells a plan-mode one it may not", async () => {
      await linkFolder("w1", api);
      const created = await createIn(top, { provider: "opencode", modeId: "build" });
      expect(created.config.providerOptions).toEqual({ permission: { external_directory: { [`${api}/*`]: "allow" } } });
      expect(created.config.systemPrompt).toContain("You can read and edit them as well as your own folder");
      expect(created.env?.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).toBeUndefined();
      const planning = await createIn(top, { provider: "opencode", modeId: "plan" });
      expect(planning.config.systemPrompt).toContain("may ask M before or stop edits there");
    });

    it("adds no folder when several workspaces share the chat's folder, background ones included, unless Contextualise created the chat", async () => {
      workspaceEntries.push({ id: "w3", workspaceDirectory: top, background: true });
      await linkFolder("w1", api);
      const shared = await createIn(top);
      expect(shared.config.providerOptions).toBeUndefined();
      expect(shared.config.systemPrompt).toContain("shared by several Paseo workspaces");
      expect((await createIn(top, {}, { CONTEXTUALISE_LINK_WORKSPACE: "w1" })).config.providerOptions).toEqual({ additionalDirectories: [api] });
      // A marker naming a workspace in another folder is not trusted.
      expect((await createIn(top, {}, { CONTEXTUALISE_LINK_WORKSPACE: "w2" })).config.providerOptions).toBeUndefined();
    });

    it("stops giving a folder once it is removed, or once it is replaced by a symlink", async () => {
      await linkFolder("w1", api);
      await call("links.remove", { workspaceId: "w1", path: api });
      expect((await createIn(top)).config.providerOptions).toBeUndefined();
      await linkFolder("w1", api);
      const moved = `${api}-moved`;
      renameSync(api, moved);
      symlinkSync(web2, api);
      expect((await createIn(top)).config.providerOptions).toBeUndefined();
      rmSync(api);
      renameSync(moved, api);
    });

    it("keeps an existing folder option and adds the link once", async () => {
      await linkFolder("w1", api);
      expect((await createIn(top, { providerOptions: { additionalDirectories: ["/elsewhere", api] } })).config.providerOptions).toEqual({ additionalDirectories: ["/elsewhere", api] });
    });

    it("starts a linked chat in the workspace like the one it was asked from, marked so the hook knows its workspace", async () => {
      const created: unknown[] = [];
      const api = paseo as unknown as Record<string, Record<string, unknown>>;
      const ref = api.agents.ref;
      const workspaceRef = api.workspaces.ref;
      api.agents.ref = () => ({ refresh: async () => null, current: () => ({ id: "a1", provider: "claude", model: "opus", currentModeId: "default", thinkingOptionId: null, title: "Fix login" }), timeline: { refetch: async () => ({ entries: timeline, hasOlder: false, startCursor: null }) } });
      api.workspaces.ref = (workspaceId: string) => ({ agents: { create: async (options: unknown) => (created.push({ workspaceId, ...(options as object) }), { id: "a2" }) } });
      try {
        expect(await call("links.new-chat", { workspaceId: "w1", fromAgentId: "a1", carryConversation: false })).toEqual({ agentId: "a2" });
        expect(created[0]).toEqual({ workspaceId: "w1", config: { provider: "claude/opus", modeId: "default" }, env: { CONTEXTUALISE_LINK_WORKSPACE: "w1" } });
        await call("links.new-chat", { workspaceId: "w1", fromAgentId: "a1", carryConversation: true });
        expect((created[1] as { prompt: string }).prompt).toMatch(/^Carry on from the chat "Fix login"[\s\S]*Document the queue/);
      } finally {
        api.agents.ref = ref;
        api.workspaces.ref = workspaceRef;
      }
    });

    it("offers other workspaces' own folders, worktrees inside Paseo's home included, and attaches one until Paseo no longer has it", async () => {
      mkdirSync(join(home, "worktrees", "22x8cau0", "lavish-otter"), { recursive: true });
      const worktree = realpathSync(join(home, "worktrees", "22x8cau0", "lavish-otter"));
      workspaceEntries.push(
        { id: "wt", workspaceDirectory: worktree, projectId: "p-api", name: "lavish-otter", projectDisplayName: "api", workspaceKind: "worktree", gitRuntime: { currentBranch: "fix/pr-948" } },
        { id: "wbg", workspaceDirectory: api, projectId: "p-api", name: "worker", projectDisplayName: "api", background: true },
      );
      const listed = async () => (await call("links.list", { workspaceId: "w1" })) as { links: { path: string; name: string; workspaceId?: string }[]; workspaces: { workspaceId: string; name: string; branch: string | null; path: string }[] };
      // Not this workspace, not a background one; the worktree with its branch.
      expect((await listed()).workspaces.map((entry) => entry.workspaceId).sort()).toEqual(["w2", "wt"]);
      expect((await listed()).workspaces.find((entry) => entry.workspaceId === "wt")).toEqual({ workspaceId: "wt", name: "lavish-otter", project: "api", path: worktree, branch: "fix/pr-948", activeAt: null, attaches: "worktree", repositories: [] });
      // The path must be that workspace's own folder.
      await expect(call("links.add", { workspaceId: "w1", path: web2, attachedWorkspaceId: "wt" })).rejects.toThrow("is not the folder of workspace wt");
      await call("links.add", { workspaceId: "w1", path: worktree, attachedWorkspaceId: "wt" });
      expect((await listed()).links).toMatchObject([{ path: worktree, name: "api / lavish-otter", workspaceId: "wt" }]);
      expect((await listed()).workspaces.map((entry) => entry.workspaceId)).not.toContain("wt");
      expect((await createIn(top)).config.providerOptions).toEqual({ additionalDirectories: [worktree] });
      // Archived: its folder may belong to another worktree later, so the link lapses.
      workspaceEntries.splice(workspaceEntries.findIndex((entry) => entry.id === "wt"), 1);
      expect((await listed()).links).toEqual([]);
      expect((await createIn(top)).config.providerOptions).toBeUndefined();
    });

    describe("Project files tab", () => {
      type File = { path: string; kind: string; title: string; project: string };
      const tab = async (workspaceId: string, query: string) => ((await call("links.workspace-files", { workspaceId, query })) as { files: File[] }).files;
      beforeEach(() => {
        mkdirSync(join(api, "src"));
        writeFileSync(join(api, "src", "queue.ts"), "export {}");
      });

      it("lists only this workspace's attached files in the Project files tab", async () => {
        await linkFolder("w2", api);
        expect(await tab("w2", "queue")).toEqual([{ path: join(api, "src", "queue.ts"), kind: "file", title: "src/queue.ts", project: basename(api) }]);
        expect(await tab("w1", "queue")).toEqual([]);
        await call("links.remove", { workspaceId: "w2", path: api });
        expect(await tab("w2", "queue")).toEqual([]);
      });

      it("refuses the Project files tab for a workspace Paseo does not have", async () => {
        await expect(call("links.workspace-files", { workspaceId: "gone", query: "" })).rejects.toThrow("Paseo has no workspace gone");
      });

      it("leaves out an attached workspace's folder once Paseo no longer has that workspace, and names it after the workspace until then", async () => {
        workspaceEntries.push({ id: "wt", workspaceDirectory: api, projectId: "p-api", name: "lavish-otter", projectDisplayName: "api", workspaceKind: "worktree" });
        await call("links.add", { workspaceId: "w1", path: api, attachedWorkspaceId: "wt" });
        expect((await tab("w1", "queue")).map((row) => row.project)).toEqual(["api / lavish-otter"]);
        workspaceEntries.splice(workspaceEntries.findIndex((entry) => entry.id === "wt"), 1);
        expect(await tab("w1", "queue")).toEqual([]);
      });
    });

    describe("Workspaces tab rows for local workspaces", () => {
      type Row = { workspaceId: string; name: string; path: string; attaches: string; repositories: string[] };
      const rowsFor = async (workspaceId: string) => ((await call("links.list", { workspaceId })) as { workspaces: Row[] }).workspaces;
      let develop: string;
      beforeEach(() => {
        // A folder of repositories, like ~/Develop, opened as one local workspace.
        develop = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-linked-develop-")));
        execFileSync("git", ["init", "-q", join(develop, "sibml")]);
        mkdirSync(join(develop, "notes"));
        writeFileSync(join(develop, "sibml", "render.yaml"), "services: []");
        writeFileSync(join(develop, "notes", "todo.md"), "x");
        projectEntries.push({ projectId: "p-develop", projectDisplayName: "Develop", projectRootPath: develop });
        workspaceEntries.push({ id: "wd", workspaceDirectory: develop, projectId: "p-develop", name: "Add render.yaml to sibml", projectDisplayName: "Develop", workspaceKind: "local" });
      });
      afterEach(() => {
        rmSync(develop, { recursive: true, force: true });
        agentEntries.splice(0);
      });

      type Listed = { links: { path: string }[]; attachedWorkspaces: { workspaceId: string; name: string; folders: string[] }[] };
      const listed = async () => (await call("links.list", { workspaceId: "w1" })) as Listed;
      beforeEach(() => {
        agentEntries.push({ agent: { id: "a-render", workspaceId: "wd", cwd: develop, provider: "claude", title: "Add render.yaml" } });
        execFileSync("git", ["init", "-q", join(develop, "dash")]);
        writeFileSync(join(develop, "dash", "app.ts"), "export {}");
      });

      it("offers a local workspace once, bringing nothing when its folder is not one repository", async () => {
        expect((await rowsFor("w1")).filter((row) => row.workspaceId === "wd")).toEqual([expect.objectContaining({ path: develop, attaches: "workspace", repositories: [], name: "Add render.yaml to sibml" })]);
      });

      it("lets a chat search the chats of its workspace's attached workspaces, never approving it, until the workspace is detached", async () => {
        type Tool = { name: string; execute(input: unknown, context: unknown): Promise<{ text: string; isError?: boolean }> };
        values = { ...values, historyTools: true };
        // A worktree attached as its workspace counts too; its chat ran more recently.
        mkdirSync(join(home, "worktrees", "22x8cau0", "lavish-otter"), { recursive: true });
        const worktree = realpathSync(join(home, "worktrees", "22x8cau0", "lavish-otter"));
        workspaceEntries.push({ id: "wt", workspaceDirectory: worktree, projectId: "p-api", name: "lavish-otter", projectDisplayName: "api", workspaceKind: "worktree" });
        agentEntries.push({ agent: { id: "a-fix", workspaceId: "wt", cwd: worktree, provider: "codex", title: "Fix the list import", updatedAt: "2026-11-08T07:00:00.000Z" } });
        agentEntries[0].agent.updatedAt = "2026-11-08T06:00:00.000Z";
        const agents = paseo.agents as Record<string, unknown>;
        const original = agents.ref;
        // Each attached chat holds one message, older in the chat that ran more recently; others have none.
        const said: Record<string, { text: string; at: string }> = { "a-render": { text: "Import into list 42", at: "2026-11-08T05:00:00.000Z" }, "a-fix": { text: "The list import failed", at: "2026-11-08T04:00:00.000Z" } };
        agents.ref = (agentId: string) => ({
          respondToPermission,
          timeline: { refetch: async () => ({ epoch: "e1", reset: false, entries: said[agentId] ? [{ item: { type: "user_message", text: said[agentId].text }, timestamp: said[agentId].at, seqStart: 1 }] : [], hasOlder: false, hasNewer: false, startCursor: null, endCursor: null, error: null }) },
        });
        try {
          const opened = await (before.get("agent.open.before") as (input: unknown, context: unknown) => Promise<{ tools: Tool[] }>)({ request: { agentId: "a-own", workspaceId: "w1", provider: "claude", cwd: top, reason: "create", purpose: "interactive", env: {}, tools: [], mcpServers: {} } }, { paseo });
          expect(opened.tools.map((entry) => entry.name).filter((name) => name.startsWith("attached_history_"))).toEqual(["attached_history_search", "attached_history_load", "attached_history_read"]);
          const search = opened.tools.find((entry) => entry.name === "attached_history_search")!;
          const asChat = { agent: { id: "a-own", workspaceId: "w1" }, paseo };
          expect((await search.execute({ query: "list" }, asChat)).text).toContain("No chats to search");
          await call("links.add", { workspaceId: "w1", attachedWorkspaceId: "wd" });
          expect((await search.execute({ query: "list" }, asChat)).text).toContain('- a-render:1@e1 · you · in "Add render.yaml" (Develop / Add render.yaml to sibml) · ');
          await call("links.add", { workspaceId: "w1", path: worktree, attachedWorkspaceId: "wt" });
          const both = (await search.execute({ query: "list", limit: 1 }, asChat)).text;
          expect(both).toContain("Searched 2 chats in api / lavish-otter, Develop / Add render.yaml to sibml.");
          expect(both).toContain('- a-render:1@e1 · you · in "Add render.yaml"');
          // At most the newest chats are searched: newest first by the chat's last activity.
          const { MAX_ATTACHED_CHATS } = await import("./attached-history");
          for (let index = 0; index < MAX_ATTACHED_CHATS; index += 1) agentEntries.push({ agent: { id: `a-old${index}`, workspaceId: "wd", cwd: develop, provider: "claude", title: `Old ${index}`, updatedAt: "2026-11-01T00:00:00.000Z" } });
          const capped = (await search.execute({ query: "list" }, asChat)).text;
          expect(capped).toContain(`${MAX_ATTACHED_CHATS} chats`);
          expect(capped).toContain("The list import failed");
          expect(capped).toContain("Import into list 42");
          agentEntries.splice(-MAX_ATTACHED_CHATS);
          await call("links.remove", { workspaceId: "w1", path: worktree });
          // The chat itself is never searched as an attached chat, even inside an attached workspace.
          expect((await search.execute({ query: "list" }, { agent: { id: "a-render", workspaceId: "w1" }, paseo })).text).toContain("No chats to search");
          // Unlike the history tools, it is left to M on every call.
          decided.clear();
          await emit("agent.permission.before", { agent: { id: "a-own", cwd: top }, request: { id: "p-attached", name: "mcp__paseo__attached_history_search" } });
          await emit("agent.permission.before", { agent: { id: "a-own", cwd: top }, request: { id: "p-load", name: "mcp__paseo__attached_history_load" } });
          await emit("agent.permission.before", { agent: { id: "a-own", cwd: top }, request: { id: "p-codex", name: "CodexMcpElicitation", metadata: { serverName: "paseo" }, description: 'Allow the paseo MCP server to run tool "attached_history_search"?' } });
          expect([...decided]).toEqual([]);
          await call("links.remove", { workspaceId: "w1", attachedWorkspaceId: "wd" });
          expect((await search.execute({ query: "list" }, asChat)).text).toContain("No chats to search");
        } finally {
          agents.ref = original;
        }
      });

      it("gives a chat at most 10 attached folders and names the rest, and gives none once the workspace lapses", async () => {
        // Saved by an earlier version, which brought every repository an attached workspace's chats changed.
        const names = Array.from({ length: 11 }, (_, index) => `repo${String(index).padStart(2, "0")}`);
        for (const name of names) execFileSync("git", ["init", "-q", join(develop, name)]);
        const file = join(home, "plugin-data", "contextualise", "knowledge", "links.json");
        mkdirSync(dirname(file), { recursive: true });
        const folders = names.map((name) => ({ path: join(develop, name), repoKey: null }));
        writeFileSync(file, JSON.stringify({ version: 1, workspaces: {}, attachedWorkspaces: { w1: [{ workspaceId: "wd", addedAt: "x", folders, foldersAt: "x" }] }, usedGrants: [] }));
        const chat = await createIn(top);
        expect((chat.config.providerOptions as { additionalDirectories: string[] }).additionalDirectories).toEqual(names.slice(0, 10).map((name) => join(develop, name)));
        expect(chat.config.systemPrompt).toContain(`Not added, because a chat gets at most 10 attached folders: ${join(develop, "repo10")}.`);
        // The chat's footer says the same: what it got, and how many were left out.
        expect((chat as { metadata?: Record<string, unknown> }).metadata?.["contextualise.context"]).toMatchObject({ version: 1, folders: names.slice(0, 10), leftOut: 1 });
        workspaceEntries.splice(workspaceEntries.findIndex((entry) => entry.id === "wd"), 1);
        expect((await createIn(top)).config.providerOptions).toBeUndefined();
      });

      it("attaches a local workspace as a whole, bringing its own folder when that is one repository", async () => {
        execFileSync("git", ["init", "-q", api]);
        workspaceEntries.push({ id: "wa", workspaceDirectory: api, projectId: "p-api", name: "Api work", projectDisplayName: "api", workspaceKind: "local" });
        expect((await rowsFor("w1")).find((row) => row.workspaceId === "wa")).toMatchObject({ attaches: "workspace", repositories: [api] });
        await call("links.add", { workspaceId: "w1", attachedWorkspaceId: "wa" });
        expect((await listed()).attachedWorkspaces).toEqual([{ workspaceId: "wa", name: "api / Api work", folders: [api] }]);
        expect((await createIn(top)).config.providerOptions).toEqual({ additionalDirectories: [api] });
        // A folder of repositories brings nothing of its own.
        await call("links.add", { workspaceId: "w1", attachedWorkspaceId: "wd" });
        expect((await listed()).attachedWorkspaces.find((entry) => entry.workspaceId === "wd")?.folders).toEqual([]);
      });

      it("drops attachments to workspaces Paseo no longer has before attaching more, so they never fill the limit", async () => {
        await call("links.add", { workspaceId: "w1", attachedWorkspaceId: "wd" });
        workspaceEntries.splice(workspaceEntries.findIndex((entry) => entry.id === "wd"), 1);
        const folders = Array.from({ length: 4 }, (_, index) => join(develop, `extra${index}`));
        for (const folder of folders) mkdirSync(folder);
        for (const folder of folders) await linkFolder("w1", folder);
        const worktree = join(home, "worktrees", "22x8cau0", "lavish-otter");
        mkdirSync(worktree, { recursive: true });
        workspaceEntries.push({ id: "wt", workspaceDirectory: realpathSync(worktree), projectId: "p-api", name: "lavish-otter", projectDisplayName: "api", workspaceKind: "worktree" });
        await call("links.add", { workspaceId: "w1", path: realpathSync(worktree), attachedWorkspaceId: "wt" });
        expect((await listed()).links.map((link) => link.path)).toEqual([...folders, realpathSync(worktree)]);
        expect((await listed()).attachedWorkspaces).toEqual([]);
      });

      it("leaves a worktree's folder out of a chat unless it is attached as its workspace", async () => {
        const worktree = join(home, "worktrees", "22x8cau0", "lavish-otter");
        mkdirSync(worktree, { recursive: true });
        const real = realpathSync(worktree);
        // Saved without its workspace, as an older version or another path could have.
        const file = join(home, "plugin-data", "contextualise", "knowledge", "links.json");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify({ version: 1, workspaces: { w1: [{ path: real, repoKey: null, addedAt: "x" }] }, usedGrants: [] }));
        expect((await createIn(top)).config.providerOptions).toBeUndefined();
      });

      it("lists workspaces active most recently first: a workspace by its newest chat, else its own activity time", async () => {
        // Named so that ordering by name, or by a project's first workspace, would put it first.
        const other = realpathSync(mkdtempSync(join(tmpdir(), "contextualise-linked-other-")));
        try {
          workspaceEntries.push({ id: "wd2", workspaceDirectory: develop, projectId: "p-develop", name: "Scan dashboard", projectDisplayName: "Develop", workspaceKind: "local" });
          projectEntries.push({ projectId: "p-other", projectDisplayName: "aaa", projectRootPath: other });
          workspaceEntries.push({ id: "wo", workspaceDirectory: other, projectId: "p-other", name: "Other work", projectDisplayName: "aaa", workspaceKind: "local" });
          // w2 has no chats; Paseo's own activity time places it.
          Object.assign(workspaceEntries.find((entry) => entry.id === "w2") as object, { activityAt: "2026-11-08T06:30:00.000Z" });
          agentEntries.splice(0, agentEntries.length, { agent: { id: "a-old", workspaceId: "wd", cwd: develop, provider: "claude", updatedAt: "2026-11-08T05:00:00.000Z" } }, { agent: { id: "a-new", workspaceId: "wd2", cwd: develop, provider: "claude", updatedAt: "2026-11-08T07:00:00.000Z" } }, { agent: { id: "a-mid", workspaceId: "wo", cwd: other, provider: "claude", updatedAt: "2026-11-08T06:00:00.000Z" } });
          expect((await rowsFor("w1")).map((row) => row.workspaceId)).toEqual(["wd2", "w2", "wo", "wd"]);
          // Each row carries the time it is ordered by, so it can show its age.
          const listed = (await call("links.list", { workspaceId: "w1" })) as { workspaces: { workspaceId: string; activeAt: string | null }[] };
          expect(listed.workspaces.map((row) => row.activeAt)).toEqual(["2026-11-08T07:00:00.000Z", "2026-11-08T06:30:00.000Z", "2026-11-08T06:00:00.000Z", "2026-11-08T05:00:00.000Z"]);
        } finally {
          rmSync(other, { recursive: true, force: true });
        }
      });

      it("still lists workspaces when Paseo cannot list its chats, in their former order", async () => {
        agentsDown = true;
        try {
          const listed = (await call("links.list", { workspaceId: "w1" })) as { workspaces: { workspaceId: string }[] };
          expect(listed.workspaces.map((row) => row.workspaceId).sort()).toEqual(["w2", "wd"]);
        } finally {
          agentsDown = false;
        }
      });

      it("refuses attaching a workspace to itself, or a worktree as a whole", async () => {
        await expect(call("links.add", { workspaceId: "wd", attachedWorkspaceId: "wd" })).rejects.toThrow("cannot be attached to itself");
        workspaceEntries.push({ id: "wt", workspaceDirectory: api, projectId: "p-api", name: "lavish-otter", projectDisplayName: "api", workspaceKind: "worktree" });
        await expect(call("links.add", { workspaceId: "w1", attachedWorkspaceId: "wt" })).rejects.toThrow("attach a worktree with its folder");
        await expect(call("links.remove", { workspaceId: "w1" })).rejects.toThrow("Give either a folder or a workspace");
      });

      it("refuses a folder typed as a path: only workspaces are attached", async () => {
        mkdirSync(join(home, "worktrees", "22x8cau0", "calm-fox"), { recursive: true });
        await expect(call("links.add", { workspaceId: "w1", path: join(home, "worktrees", "22x8cau0", "calm-fox") })).rejects.toThrow("Give a workspace to attach");
      });
    });

    it("lists a workspace's links with whether its folder is shared", async () => {
      await linkFolder("w1", api);
      const listed = (await call("links.list", { workspaceId: "w1" })) as { links: { path: string; name: string; repoKey: string | null }[]; sharedFolder: boolean };
      expect(listed).toMatchObject({ links: [{ path: api, name: basename(api), repoKey: null }], sharedFolder: false });
      expect(listed).not.toHaveProperty("suggestions");
      workspaceEntries.push({ id: "w4", workspaceDirectory: top });
      expect(((await call("links.list", { workspaceId: "w1" })) as { sharedFolder: boolean }).sharedFolder).toBe(true);
    });
  });
});
