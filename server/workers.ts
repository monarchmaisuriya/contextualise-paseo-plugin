import { mkdir, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type { FetchProvider, Route } from "../shared/contracts";
import type { PaseoApi } from "./paseo-types";
import { FETCH_OUTPUT_SCHEMA } from "./vendor-fetch";

// How each provider's worker is locked down (checked live). Claude: built-in tools and Paseo's own
// tool server are disallowed outright, and in mode "default" every MCP tool call asks. Codex: mode
// "auto" with a read-only sandbox and web search off; every MCP tool its server does not mark
// read-only asks. Either way the plugin's permission hook allows only the
// route's named read tools and denies the rest.
const BLOCKED_TOOLS = [
  "Bash", "BashOutput", "KillShell", "Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Glob", "Grep", "LS",
  "WebFetch", "WebSearch", "Task", "Agent", "TodoWrite", "Skill", "SlashCommand", "mcp__paseo",
];
export const LOCKDOWN: Record<FetchProvider, { modeId: string; options: Record<string, unknown> }> = {
  claude: { modeId: "default", options: { disallowedTools: BLOCKED_TOOLS, settings: { permissions: { deny: BLOCKED_TOOLS } } } },
  // Paseo accepts only auto, auto-review, and full-access for Codex; "auto" with a read-only sandbox
  // still asks before every MCP tool not marked read-only (checked live).
  codex: { modeId: "auto", options: { sandbox_mode: "read-only", web_search: "disabled" } },
};

// A worker that only turns the text in its prompt into a reply (a chat or task summary, a project
// description) needs no tools and none of M's own setup. Claude otherwise loads M's CLAUDE.md files and
// every MCP server in M's Claude config into each session: on M's machine 77k tokens before the prompt,
// together with what other plugins add. Claude text workers start without CLAUDE.md, and in strict MCP
// mode, so of M's configured servers none load. Other plugins skip workers folders themselves. Codex
// workers are unchanged. Fetch workers keep M's servers: their routes read through them.
const TEXT_ONLY_ENV: Record<FetchProvider, Record<string, string>> = { claude: { CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" }, codex: {} };
const TEXT_ONLY_OPTIONS: Record<FetchProvider, Record<string, unknown>> = { claude: { extraArgs: { "strict-mcp-config": null } }, codex: {} };
export function textOnlyLaunch(provider: FetchProvider): { modeId: string; options: Record<string, unknown>; env: Record<string, string> } {
  const { modeId, options } = LOCKDOWN[provider];
  return { modeId, options: { ...options, ...TEXT_ONLY_OPTIONS[provider] }, env: TEXT_ONLY_ENV[provider] };
}
const POLL_MS = 15_000;
const PERMISSION_BACKOFF_MS = 2_000;
const MAX_PERMISSION_WAITS = 30;
const CLEANUP_TIMEOUT_MS = 1_000;
export const WORKER_WORKSPACE_TITLE = "Contextualise background fetches";

export function workersDir(root: string): string {
  return join(root, "workers");
}

export function isWorkerCwd(root: string, cwd: string): boolean {
  const dir = resolve(workersDir(root));
  const target = resolve(cwd);
  return target === dir || target.startsWith(`${dir}${sep}`);
}

// A chat M works in: not a Contextualise worker, not one of Paseo's or another plugin's background
// agents, and not in a background workspace. Every path that summarises or lists chats for other
// chats asks this, so a summary worker's own turn never schedules a summary.
export function isUserChat(root: string, chat: { cwd?: string | null; workspaceId?: string | null; internal?: boolean; background?: boolean }, backgroundWorkspaces: ReadonlySet<string>): boolean {
  if (chat.internal || chat.background) return false;
  if (chat.cwd && isWorkerCwd(root, chat.cwd)) return false;
  return !chat.workspaceId || !backgroundWorkspaces.has(chat.workspaceId);
}

// The configured model when Paseo lists it for the provider; empty means the provider's default.
// A configured model that Paseo does not list is an error, not a silent switch to another model.
async function fetchModel(paseo: PaseoApi, provider: FetchProvider, configured: string): Promise<string> {
  const { models } = await paseo.providers.listModels(provider);
  if (configured) {
    if (models?.some((model) => model.id === configured)) return `${provider}/${configured}`;
    throw new Error(`Paseo lists no ${provider} model "${configured}"; change it in Settings > Contextualise > Fetching (the models there are used for every background agent)`);
  }
  const chosen = models?.find((model) => model.isDefault) ?? models?.[0];
  if (!chosen) throw new Error(`Paseo lists no ${provider} models`);
  return `${provider}/${chosen.id}`;
}

export interface FetchJob {
  route: Route;
  title: string;
  prompt: string;
  model: string;
  timeoutMs: number;
  // The "notifyBackgroundWork" setting: whether Paseo notifies M when this worker finishes.
  notify: boolean;
}

// Any background agent: a locked-down Claude or Codex agent in the hidden worker workspace that
// answers one prompt in the shape of `outputSchema`, then is archived.
export interface WorkerJob {
  provider: FetchProvider;
  title: string;
  prompt: string;
  model: string;
  timeoutMs: number;
  outputSchema: Record<string, unknown>;
  // The "notifyBackgroundWork" setting: whether Paseo notifies M when this worker finishes.
  notify: boolean;
  // "text": the reply comes from the prompt alone (see textOnlyLaunch). "fetch": reads through M's servers.
  kind: "text" | "fetch";
  // Quiet work can become obsolete while its workspace or model is being resolved.
  admitted?: () => boolean;
}

const workspaceLookups = new Map<string, Promise<string>>();

// Paseo's client waits for ever on workspace and agent creation, so every step of starting a worker
// is held to the job's deadline.
async function beforeDeadline<T>(work: () => Promise<T>, deadline: number, what: string): Promise<T> {
  const message = `did not start: ${what} took longer than the worker's time limit`;
  if (Date.now() >= deadline) throw new Error(message);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(message)), Math.max(0, deadline - Date.now()));
  });
  try {
    const result = await Promise.race([work(), late]);
    if (Date.now() >= deadline) throw new Error(message);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

// One hidden workspace on the worker folder, found again on later runs and never archived: Paseo
// shows a project in the sidebar once its last workspace is archived (seen by Memorise).
// Lookups for one folder run one after another; each is held to its caller's deadline, so one that
// hangs does not hold up the next.
export function workerWorkspace(paseo: PaseoApi, root: string, deadline: number): Promise<string> {
  const dir = workersDir(root);
  const within = <T>(work: () => Promise<T>) => beforeDeadline(work, deadline, "finding the worker workspace");
  const next = (workspaceLookups.get(dir) ?? Promise.resolve("")).catch(() => "").then(async () => {
    await within(() => mkdir(dir, { recursive: true, mode: 0o700 }));
    const real = await within(() => realpath(dir));
    let cursor: string | undefined;
    do {
      const { entries, pageInfo } = await within(() => paseo.workspaces.list({ includeBackground: true, page: { limit: 200, ...(cursor ? { cursor } : {}) } }));
      const found = entries.find((workspace) => [workspace.workspaceDirectory, workspace.projectRootPath].some((folder) => folder !== undefined && (resolve(folder) === real || resolve(folder) === resolve(dir))));
      if (found) return found.id;
      cursor = pageInfo.hasMore && pageInfo.nextCursor ? pageInfo.nextCursor : undefined;
    } while (cursor);
    const created = await within(() => paseo.workspaces.create({ source: { kind: "directory", path: dir }, background: true, title: WORKER_WORKSPACE_TITLE }));
    return created.id;
  });
  const bounded = within(() => next);
  workspaceLookups.set(dir, bounded);
  void bounded.finally(() => {
    if (workspaceLookups.get(dir) === bounded) workspaceLookups.delete(dir);
  }).catch(() => undefined);
  return bounded;
}

// Runs one fetch worker to its final message.
export function runFetchWorker(paseo: PaseoApi, root: string, job: FetchJob, onCreated: (agentId: string) => void): Promise<string> {
  const { route, ...rest } = job;
  return runWorker(paseo, root, { ...rest, provider: route.provider, outputSchema: FETCH_OUTPUT_SCHEMA as unknown as Record<string, unknown>, kind: "fetch" }, onCreated);
}

// Runs one background agent to its final message, within `job.timeoutMs` from the call, starting
// included. Archive gets a separate bounded attempt, also when creation returns too late.
export async function runWorker(paseo: PaseoApi, root: string, job: WorkerJob, onCreated: (agentId: string) => void): Promise<string> {
  if (!Number.isFinite(job.timeoutMs) || job.timeoutMs <= 0) throw new Error("Worker timeoutMs must be finite and positive");
  const deadline = Date.now() + job.timeoutMs;
  const workspaceId = await workerWorkspace(paseo, root, deadline);
  let handle: Awaited<ReturnType<PaseoApi["agents"]["create"]>> | null = null;
  try {
    const launch = job.kind === "text" ? textOnlyLaunch(job.provider) : { ...LOCKDOWN[job.provider], env: {} };
    const provider = await beforeDeadline(() => fetchModel(paseo, job.provider, job.model), deadline, "listing models");
    if (job.admitted && !job.admitted()) throw new Error("Background worker no longer admitted before agent creation");
    let creating: ReturnType<PaseoApi["agents"]["create"]> | undefined;
    try {
      handle = await beforeDeadline(() => (creating = paseo.workspaces.ref(workspaceId).agents.create({
      title: job.title.slice(0, 120),
      config: { provider, modeId: launch.modeId, options: launch.options, ...(job.kind === "text" ? { mcpServers: {} } : {}) },
      ...(Object.keys(launch.env).length > 0 ? { env: launch.env } : {}),
      prompt: job.prompt,
      outputSchema: job.outputSchema,
      // The daemon can archive a finished single-turn worker even after this plugin unloads.
      autoArchive: true,
      background: !job.notify,
      })), deadline, "creating the agent");
    } catch (error) {
      void creating?.then(
        (late) => archiveWorker(late),
        () => undefined,
      );
      throw error;
    }
    onCreated(handle.id);
    let permissionWaits = 0;
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`did not finish in ${Math.round(job.timeoutMs / 1000)} s`);
      const result = await beforeDeadline(() => handle!.waitForFinish(Math.min(left, POLL_MS)), deadline, "waiting for the agent");
      if (result.status === "timeout") continue;
      // A tool request is pending; the permission hook answers it. Wait before asking again.
      if (result.status === "permission") {
        permissionWaits += 1;
        if (permissionWaits > MAX_PERMISSION_WAITS) throw new Error("kept waiting on tool permissions; stopped");
        await beforeDeadline(() => new Promise((done) => setTimeout(done, Math.min(PERMISSION_BACKOFF_MS, Math.max(0, deadline - Date.now())))), deadline, "waiting on tool permissions");
        continue;
      }
      if (result.status === "error") throw new Error(result.error ?? "the worker failed");
      if (!result.lastMessage) throw new Error("the worker finished without a reply");
      return result.lastMessage;
    }
  } finally {
    if (handle) await archiveWorker(handle);
  }
}

async function archiveWorker(handle: Awaited<ReturnType<PaseoApi["agents"]["create"]>>): Promise<void> {
  await beforeDeadline(() => handle.archive(), Date.now() + CLEANUP_TIMEOUT_MS, `archiving worker ${handle.id}`)
    .catch((error: unknown) => console.error(`[contextualise] could not archive worker ${handle.id}; termination is unconfirmed: ${String(error)}`));
}
