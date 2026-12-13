import { dirname, resolve, sep } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { searchAgentsRpc, searchTerminalsRpc, snapshotSettings, type SnapshotSettings } from "../shared/contracts";
import { type Directory, readDirectory } from "./directory";
import type { PaseoApi } from "./paseo-types";
import { AgentReadings, Memo, searchAgents, searchTerminals } from "./sources";
import { contributeWorkspaces } from "./workspace-plugin";

const READINGS_CACHE_MS = 30_000;
// Long enough to cover one burst of keystrokes in the picker, short enough that a new agent shows up
// almost at once.
const DIRECTORY_CACHE_MS = 5_000;

// Attach > Chat and Attach > Terminal output, then everything workspace-scoped. Returns the cleanup.
export function contributeAttachments(server: PluginServerContext, resolveRoot: () => Promise<string>) {
  const settings = server.registerSettings(snapshotSettings);
  const readings = new Memo(READINGS_CACHE_MS);
  const agentReadings = new AgentReadings();
  const directories = new Memo(DIRECTORY_CACHE_MS);
  let serverId: Promise<string> | null = null;

  async function currentSettings(): Promise<SnapshotSettings> {
    const state = await settings.read();
    if (state.status !== "ready") throw new Error(`Contextualise settings are invalid (${state.error}). Fix them in Settings > Contextualise.`);
    return state.values;
  }

  const directory = (paseo: PaseoApi): Promise<Directory> => directories.get("directory", () => readDirectory(paseo));

  server.handle(searchAgentsRpc, async ({ query }, { paseo }) => {
    const options = await currentSettings();
    serverId ??= paseo.hosts.list().then((hosts) => hosts.self.serverId);
    // Both plugins' background agents run under the Paseo home's plugin-data folder.
    const pluginData = dirname(await resolveRoot());
    const isBackground = (agent: { cwd?: string }) => Boolean(agent.cwd) && (resolve(agent.cwd as string) === pluginData || resolve(agent.cwd as string).startsWith(`${pluginData}${sep}`));
    return { items: await searchAgents(paseo, await directory(paseo), query, options, { readings: agentReadings, serverId: await serverId, isBackground, conversationGrant: workspaces.conversationGrant }) };
  });

  server.handle(searchTerminalsRpc, async ({ query }, { paseo }) => {
    const options = await currentSettings();
    return { items: await searchTerminals(paseo, readings, await directory(paseo), query, options, workspaces.attachmentGrant) };
  });

  const workspaces = contributeWorkspaces(server, { resolveRoot, settings: currentSettings });

  return async () => {
    readings.clear();
    agentReadings.clear();
    directories.clear();
    await workspaces.stop();
  };
}
