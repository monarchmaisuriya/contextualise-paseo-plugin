import { expect, test } from "vitest";
import type { AgentTimelineItem } from "./paseo-types";
import { type ChatMember, lastTurns, renderConversation, renderTerminal, renderTimelineItems, SNAPSHOT_HEADER } from "./snapshot";

const user = (text: string) => ({ type: "user_message", text }) as AgentTimelineItem;
const reply = (text: string) => ({ type: "assistant_message", text }) as AgentTimelineItem;
const tool = () => ({ type: "tool_call", name: "shell", status: "completed" }) as unknown as AgentTimelineItem;
const thinking = () => ({ type: "reasoning", text: "secret plan" }) as AgentTimelineItem;

function agent(overrides: Partial<ChatMember>): ChatMember {
  return { agentId: "a1", title: "Fix login", provider: "claude", state: "active", ...overrides };
}

test("lastTurns keeps user and agent text only, newest turns, and counts the dropped ones", () => {
  const items = [user("one"), reply("r1"), tool(), user("two"), thinking(), reply("r2"), user("three"), reply("r3a"), tool(), reply("r3b")];
  const { turns, earlier } = lastTurns(items, 2);
  expect(earlier).toBe(1);
  expect(turns).toEqual([
    { user: "two", replies: ["r2"] },
    { user: "three", replies: ["r3a", "r3b"] },
  ]);
});

test("replies before the first user message form their own turn", () => {
  expect(lastTurns([reply("hello"), user("hi")], 5).turns).toEqual([
    { user: null, replies: ["hello"] },
    { user: "hi", replies: [] },
  ]);
});

test("a conversation labels itself as reference and names its provider and state", () => {
  const text = renderConversation(agent({ title: "Refactor", provider: "codex", state: "archived" }), null, { agentId: "a1", turns: [{ user: "split the module", replies: ["done"] }], earlier: 3, olderUnread: true }, 40_000);
  expect(text).toContain(SNAPSHOT_HEADER);
  expect(text).toContain("Refactor (codex, archived, agent a1)");
  expect(text).toContain("split the module");
  expect(text).toContain("(3+ earlier turns not included)");
});

test("a long conversation stays within the budget, keeps the newest turns, and says what it cut", () => {
  const long = "x".repeat(3_000);
  const turns = Array.from({ length: 30 }, (_, i) => ({ user: `question ${i}`, replies: [long] }));
  const budget = 10_000;
  const text = renderConversation(agent({}), null, { agentId: "a1", turns, earlier: 0 }, budget);
  expect(text.length).toBeLessThanOrEqual(budget);
  expect(text).toContain("question 29");
  expect(text).not.toContain("question 0\n");
  expect(text).toMatch(/\(\d+ earlier turns not included\)/);
});

test("one reply longer than the whole budget is clipped, not dropped", () => {
  const text = renderConversation(agent({}), null, { agentId: "a1", turns: [{ user: "q", replies: ["y".repeat(50_000)] }], earlier: 0 }, 2_000);
  expect(text.length).toBeLessThanOrEqual(2_000);
  expect(text).toContain("yyy");
  expect(text).toContain("[…]");
});

test("secrets in conversations are replaced before the budget is applied", () => {
  const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789AB";
  const text = renderConversation(agent({}), null, { agentId: "a1", turns: [{ user: `use ${token}`, replies: ["password = hunter2hunter2"] }], earlier: 0 }, 40_000);
  expect(text).not.toContain(token);
  expect(text).not.toContain("hunter2hunter2");
  expect(text).toContain("[removed: GitHub token]");
  expect(text).toContain("[removed: password or key assignment]");
});

test("an unreadable conversation is shown with its reason", () => {
  const text = renderConversation(agent({ title: "Broken" }), null, { agentId: "a1", error: "session not found" }, 40_000);
  expect(text).toContain("(conversation could not be read: session not found)");
});

test("one agent's conversation has its own heading, workspace, and budget", () => {
  const turns = Array.from({ length: 10 }, (_, i) => ({ user: `q${i}`, replies: ["a".repeat(500)] }));
  const text = renderConversation(agent({ provider: "codex" }), "payments / api", { agentId: "a1", turns, earlier: 0 }, 2_000);
  expect(text.startsWith("# Fix login (codex, agent a1)")).toBe(true);
  expect(text).toContain("Workspace: payments / api");
  expect(text).toContain("q9");
  expect(text.length).toBeLessThanOrEqual(2_000);
});

test("terminal output keeps the newest lines that fit, redacted, and says how many were cut", () => {
  const lines = [...Array.from({ length: 300 }, (_, i) => `line-${i}`), "AWS=AKIAABCDEFGHIJKLMNOP", ""];
  const text = renderTerminal({ name: "dev server", cwd: "/src/api" }, "payments / api", lines, 900, 1_500);
  expect(text.startsWith("# Terminal: dev server in payments / api")).toBe(true);
  expect(text).toContain("line-299");
  expect(text).not.toContain("line-0\n");
  expect(text).toContain("[removed: AWS access key]");
  expect(text).toMatch(/\(last \d+ of 900 lines\)/);
  expect(text.length).toBeLessThanOrEqual(1_500);
  expect(text.trimEnd().endsWith("```")).toBe(true);
});

test("a full conversation keeps tool calls with what they ran, cuts long ones, and redacts secrets", () => {
  const text = renderTimelineItems([
    user("Deploy it"),
    { type: "tool_call", name: "shell", status: "completed", detail: { type: "shell", command: "export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789 && npm run deploy" } } as unknown as AgentTimelineItem,
    { type: "reasoning", text: "thinking" } as AgentTimelineItem,
    reply("x".repeat(5_000)),
  ]);
  expect(text).toContain("**User:** Deploy it");
  expect(text).toContain("**Tool shell (completed):**");
  expect(text).toContain("npm run deploy");
  expect(text).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
  expect(text).not.toContain("thinking");
  expect(text).toMatch(/\*\*Agent:\*\* x{3000} \[…\]$/);
});
