import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import type { PaseoApi } from "./paseo-types";
import { LOCKDOWN, runFetchWorker, runWorker, workerWorkspace } from "./workers";

// Modes Paseo 0.13 accepts (from its error for "read-only"), and the lockdown each worker needs.
test("fetch workers start in a mode Paseo accepts, locked down", () => {
  expect(["auto", "auto-review"]).toContain(LOCKDOWN.codex.modeId);
  expect(LOCKDOWN.codex.options).toMatchObject({ sandbox_mode: "read-only", web_search: "disabled" });
  expect(LOCKDOWN.claude.modeId).toBe("default");
  expect(LOCKDOWN.claude.options).toMatchObject({ disallowedTools: expect.arrayContaining(["Bash", "Write", "Edit", "WebFetch", "mcp__paseo"]) });
});

test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects timeout %s before starting worker setup", async (timeoutMs) => {
  await expect(runWorker({} as PaseoApi, "/unused", { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs, outputSchema: {}, notify: false, kind: "text" }, () => undefined)).rejects.toThrow("Worker timeoutMs must be finite and positive");
});

test("bounds a hanging archive to one second and reports termination as unconfirmed", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let entered!: () => void;
  const archiving = new Promise<void>((resolve) => (entered = resolve));
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create: async () => ({ id: "a-hanging", waitForFinish: async () => ({ status: "idle", lastMessage: "done" }), archive: () => {
        entered();
        return new Promise(() => {});
      } }) } }),
    },
    providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
  } as unknown as PaseoApi;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers();
  try {
    let result: string | null = null;
    const running = runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 5_000, outputSchema: {}, notify: false, kind: "text" }, () => undefined).then((reply) => (result = reply));
    await archiving;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(result).toBe("done");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("worker a-hanging; termination is unconfirmed"));
    await running;
  } finally {
    vi.useRealTimers();
    log.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

test("stops permission backoff at the job deadline rather than waiting the full two seconds", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => (entered = resolve));
  const archive = vi.fn(async () => {});
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create: async () => ({ id: "a-permission", waitForFinish: async () => {
        entered();
        return { status: "permission" };
      }, archive }) } }),
    },
    providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
  } as unknown as PaseoApi;
  vi.useFakeTimers();
  try {
    let failure: string | null = null;
    const running = runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 500, outputSchema: {}, notify: false, kind: "text" }, () => undefined).catch((error: Error) => (failure = error.message));
    await waiting;
    await vi.advanceTimersByTimeAsync(500);
    expect(failure).toEqual(expect.stringContaining("time limit"));
    expect(archive).toHaveBeenCalledTimes(1);
    await running;
  } finally {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
});

test("gives up when the worker cannot be started in time, archives one that starts late, and frees later runs", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let releaseCreate: (handle: unknown) => void = () => undefined;
  const archive = vi.fn(async () => {});
  const create = vi.fn(() => new Promise((done) => (releaseCreate = done)));
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create } }),
    },
    providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
  } as unknown as PaseoApi;
  const job = { provider: "claude" as const, title: "t", prompt: "p", model: "claude-x", timeoutMs: 300, outputSchema: {}, notify: false, kind: "text" as const };
  try {
    const started = Date.now();
    await expect(runWorker(paseo, root, job, () => undefined)).rejects.toThrow("did not start");
    expect(Date.now() - started).toBeLessThan(2_000);
    releaseCreate({ id: "late", archive });
    await vi.waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    await expect(runWorker(paseo, root, job, () => undefined)).rejects.toThrow("did not start");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not create a worker when quiet admission expires during model lookup", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  const create = vi.fn(async () => ({ id: "a1", waitForFinish: async () => ({ status: "idle", lastMessage: "{}" }), archive: async () => {} }));
  let admitted = true;
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create } }),
    },
    providers: { listModels: async () => {
      admitted = false;
      return { models: [{ id: "claude-x" }] };
    } },
  } as unknown as PaseoApi;
  try {
    await expect(runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify: false, kind: "text", admitted: () => admitted }, () => undefined)).rejects.toThrow("no longer admitted");
    expect(create).not.toHaveBeenCalled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not create a workspace after its listing resolves beyond the deadline without timer delivery", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let release!: (page: unknown) => void;
  let entered!: () => void;
  const listing = new Promise<void>((resolve) => (entered = resolve));
  const create = vi.fn(async () => ({ id: "late-workspace" }));
  const paseo = { workspaces: { list: () => {
    entered();
    return new Promise((resolve) => (release = resolve));
  }, create } } as unknown as PaseoApi;
  vi.useFakeTimers();
  try {
    vi.setSystemTime(1_000);
    const finding = workerWorkspace(paseo, root, 2_000);
    const rejected = expect(finding).rejects.toThrow("time limit");
    await listing;
    vi.setSystemTime(3_000);
    release({ entries: [], pageInfo: { hasMore: false } });
    await rejected;
    expect(create).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
});

test("does not create an agent after its model resolves beyond the deadline without timer delivery", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let release!: (models: unknown) => void;
  let entered!: () => void;
  const listing = new Promise<void>((resolve) => (entered = resolve));
  const create = vi.fn(async () => ({ id: "late", archive: async () => {} }));
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create } }),
    },
    providers: { listModels: () => {
      entered();
      return new Promise((resolve) => (release = resolve));
    } },
  } as unknown as PaseoApi;
  vi.useFakeTimers();
  try {
    vi.setSystemTime(1_000);
    const running = runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify: false, kind: "text" }, () => undefined);
    const rejected = expect(running).rejects.toThrow("time limit");
    await listing;
    vi.setSystemTime(3_000);
    release({ models: [{ id: "claude-x" }] });
    await rejected;
    expect(create).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
});

test("archives the exact handle returned after the deadline without reporting it created", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  let release!: (handle: unknown) => void;
  let entered!: () => void;
  const creating = new Promise<void>((resolve) => (entered = resolve));
  const archive = vi.fn(async () => {});
  const onCreated = vi.fn();
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create: () => {
        entered();
        return new Promise((resolve) => (release = resolve));
      } } }),
    },
    providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
  } as unknown as PaseoApi;
  vi.useFakeTimers();
  try {
    vi.setSystemTime(1_000);
    const running = runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify: false, kind: "text" }, onCreated);
    const rejected = expect(running).rejects.toThrow(/time limit|did not finish/);
    await creating;
    vi.setSystemTime(3_000);
    release({ id: "late-exact", archive });
    await rejected;
    expect(onCreated).not.toHaveBeenCalled();
    expect(archive).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
});

// Paseo raises "Agent finished" for an agent unless it is a background agent, so a worker is created
// as one unless the "notify when a helper agent finishes" setting is on.
test.each([
  [false, true],
  [true, false],
])("a worker with notify %s is created with background %s", async (notify, background) => {
  const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
  const create = vi.fn(async () => ({ id: "a1", run: async () => ({ finalText: "done" }), wait: async () => ({ finalText: "done" }), archive: async () => {} }));
  const paseo = {
    workspaces: {
      list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
      ref: () => ({ agents: { create } }),
    },
    providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
  } as unknown as PaseoApi;
  try {
    await runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify, kind: "text" }, () => undefined).catch(() => undefined);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ background }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// A summary or description worker answers from its prompt alone, so a Claude one starts without the MCP
// servers in M's Claude config (strict MCP mode, none passed) and without M's CLAUDE.md. A fetch worker
// reads through M's servers, so it keeps them.
describe("what a worker is started with", () => {
  const created = async (start: (paseo: PaseoApi, root: string) => Promise<unknown>) => {
    const root = await mkdtemp(join(tmpdir(), "contextualise-workers-"));
    const create = vi.fn(async () => ({ id: "a1", waitForFinish: async () => ({ status: "idle", lastMessage: "{}" }), archive: async () => {} }));
    const paseo = {
      workspaces: {
        list: async () => ({ entries: [{ id: "w1", workspaceDirectory: join(root, "workers") }], pageInfo: { hasMore: false } }),
        ref: () => ({ agents: { create } }),
      },
      providers: { listModels: async () => ({ models: [{ id: "claude-x" }] }) },
    } as unknown as PaseoApi;
    try {
      await start(paseo, root);
      return (create.mock.calls[0] as unknown as [{ config: { mcpServers?: unknown; options: Record<string, unknown> }; env?: Record<string, string> }])[0];
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };

  test("a single-turn worker asks the daemon to archive it and still returns its terminal reply", async () => {
    const request = await created(async (paseo, root) => {
      const result = await runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify: false, kind: "text" }, () => undefined);
      expect(result).toBe("{}");
    });
    expect(request).toMatchObject({ autoArchive: true });
  });

  test("a text-only Claude worker gets no MCP servers, strict MCP mode, and no CLAUDE.md, still locked down", async () => {
    const request = await created((paseo, root) => runWorker(paseo, root, { provider: "claude", title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, outputSchema: {}, notify: false, kind: "text" }, () => undefined));
    expect(request.config.mcpServers).toEqual({});
    expect(request.config.options).toMatchObject({ extraArgs: { "strict-mcp-config": null }, disallowedTools: expect.arrayContaining(["Bash", "mcp__paseo"]) });
    expect(request.env).toEqual({ CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" });
  });

  test("a fetch worker keeps M's MCP servers and setup", async () => {
    const route = { provider: "claude" as const } as unknown as Parameters<typeof runFetchWorker>[2]["route"];
    const request = await created((paseo, root) => runFetchWorker(paseo, root, { route, title: "t", prompt: "p", model: "claude-x", timeoutMs: 1_000, notify: false }, () => undefined));
    expect(request.config.mcpServers).toBeUndefined();
    expect(request.config.options).not.toHaveProperty("extraArgs");
    expect(request.env).toBeUndefined();
  });
});
