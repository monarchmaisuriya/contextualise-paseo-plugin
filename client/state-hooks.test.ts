import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// Paseo provides useAgent and useWorkspace only in workspace and agent panels and in popover content;
// in a plugin screen they throw "Plugin state hooks must run inside a workspace panel". The plugin's
// components are shared between the Tags screen and the Tags pill, so none of them use these hooks:
// the server's tags.list and agents.describe carry the names instead. A chat footer is the one exception: Paseo mounts
// it only inside an agent chat, where it documents useAgent as the way to read the agent (plugins reference, "Chat
// footer items"), and no screen renders it.
const CHAT_FOOTER_ONLY = new Set(["chat-footer.tsx"]);
test("no client code uses Paseo's panel-only state hooks", () => {
  const root = join(__dirname, "..");
  const files = [join(root, "index.client.tsx"), ...readdirSync(__dirname, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !name.includes(".test.") && !CHAT_FOOTER_ONLY.has(name)).map((name) => join(__dirname, name))];
  for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/\buse(Agent|Workspace)\s*\(|import[^;]*\buse(Agent|Workspace)\b/);
});
