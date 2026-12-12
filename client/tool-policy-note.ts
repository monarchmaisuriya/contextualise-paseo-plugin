// One line per provider whose Paseo tool policy blocks some of this plugin's chat tools; none when nothing is blocked.
export function toolPolicyLines(blocked: readonly { provider: string; tools: readonly string[] }[]): string[] {
  return blocked.filter((entry) => entry.tools.length > 0).map((entry) => `Blocked by tool policy for ${entry.provider}: ${entry.tools.join(", ")}`);
}
