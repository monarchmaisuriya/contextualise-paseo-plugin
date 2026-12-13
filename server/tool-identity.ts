// What a permission request asks to run, in provider terms.
export interface ToolRequest {
  name: string;
  description?: string;
  metadata?: Record<string, unknown>;
  // Paseo 0.20.3 and later name an MCP tool's server and tool apart.
  mcp?: { server: string; tool: string };
}

// Paseo's own server and tool names come first. Without them (Paseo 0.20.2): Claude names a tool
// mcp__<server>__<tool>. Codex asks with a "CodexMcpElicitation" naming the server in metadata and
// the tool in the description. Anything else is not an MCP tool call.
export function requestedTool(request: ToolRequest): { server: string; tool: string } | null {
  if (request.mcp) return { server: request.mcp.server, tool: request.mcp.tool };
  if (request.name !== "CodexMcpElicitation") {
    const match = /^mcp__(.+?)__(.+)$/.exec(request.name);
    return match ? { server: match[1], tool: match[2] } : null;
  }
  const server = request.metadata?.serverName;
  const tool = /run tool "([^"]+)"/.exec(request.description ?? "")?.[1];
  return typeof server === "string" && tool ? { server, tool } : null;
}
