import type { PluginServerContext } from "@getpaseo/plugin/server";
import { resolveDataRoot } from "./server/paseo-home";
import { contributeAttachments } from "./server/plugin";

export default function contribute(server: PluginServerContext) {
  return contributeAttachments(server, resolveDataRoot);
}
