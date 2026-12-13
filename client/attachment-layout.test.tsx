import { isValidElement, type ReactElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";

const host = vi.hoisted(() => ({ state: [] as unknown[], cursor: 0, data: undefined as unknown, projectGroups: [] as { key: string; items: { kind: string; id: string; hostId: string; key: string }[] }[] }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const slot = host.cursor++;
    return [slot in host.state ? host.state[slot] : initial, vi.fn()];
  },
}));
vi.mock("react-native", () => ({ Pressable: "Pressable", Text: "Text", View: "View" }));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => vi.fn(), useProjects: () => host.projectGroups }));
vi.mock("@getpaseo/plugin/client/ui", () => ({ ScrollView: "ScrollView", Icon: "Icon", ProjectIcon: "ProjectIcon", useToast: () => ({ error: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: host.data }),
  useQueryClient: () => ({}),
  useMutation: () => ({ mutate: vi.fn() }),
}));
import { LinkedProjects } from "./linked-projects";
import { Segmented } from "./parts/controls";

type Element = ReactElement<Record<string, any>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
const styles = { colors: {}, grow: { flex: 1, minWidth: 0 }, compact: false };
function render(tab = "workspaces", compact = false) {
  host.cursor = 0;
  host.state = ["", tab];
  return elements(LinkedProjects({ workspaceId: "workspace", agentId: "agent", styles: { ...styles, compact } as never, attachChat: () => "added" }));
}
beforeEach(() => {
  host.data = { links: [], attachedWorkspaces: [], workspaces: [] };
});

test("attachment tabs stretch into equal columns when chat attachment is supported", () => {
  const tabs = render().find((node) => node.props.label === "Attached button tabs")!;
  expect(tabs.props.stretch).toBe(true);
  const nodes = elements(Segmented(tabs.props as never));
  expect(nodes.find((node) => node.props.accessibilityRole === "tablist")?.props.style.alignSelf).toBe("stretch");
  expect(nodes.filter((node) => node.props.accessibilityRole === "tab").map((node) => node.props.style.flex)).toEqual([1, 1]);
});

test.each(["workspaces", "chats"])("%s reserves the same panel height with no results", (tab) => {
  const nodes = render(tab);
  const panel = nodes.find((node) => node.props.style?.height === 300);
  expect(panel, `${tab} must reserve a 300-point tab panel`).toBeDefined();
  expect(panel!.props.style).toMatchObject({ width: "100%", gap: 8 });
});

test.each(["workspaces", "chats", "files"])("%s uses the shared attachment-adjusted panel height", (tab) => {
  host.data = { links: [{ name: "api", path: "/repo/api" }], attachedWorkspaces: [], workspaces: [] };
  expect(render(tab).find((node) => node.props.style?.height === 230), `${tab} must reserve a 230-point tab panel`).toBeDefined();
});

test("loading links keep the same panel allocation as an empty workspace", () => {
  host.data = undefined;
  expect(render("workspaces").find((node) => node.props.style?.height === 300)).toBeDefined();
});

test("compact attachment lists fill their bounded panel without an intrinsic minimum", () => {
  const nodes = render("workspaces", true);
  expect(nodes.find((node) => node.type === "ScrollView")?.props.style).toMatchObject({ flex: 1, minHeight: 0 });
});

test("new and fork chat actions occupy equal-width footer columns", () => {
  const nodes = render();
  const newChatColumn = nodes.find((node) => elements(node.props.children).some((child) => child.props.label === "New Chat") && node.props.style?.flex === 1);
  const forkChatColumn = nodes.find((node) => elements(node.props.children).some((child) => child.props.label === "Fork Chat") && node.props.style?.flex === 1);
  expect(newChatColumn, "New Chat must fill one footer column").toBeDefined();
  expect(forkChatColumn, "Fork Chat must fill one footer column").toBeDefined();
  expect(newChatColumn).not.toBe(forkChatColumn);
});

test("attached folders draw Paseo's icon for a Paseo project, and the folder icon otherwise", () => {
  const api = { kind: "project", id: "p-api", hostId: "h", key: "project:h:p-api" };
  host.projectGroups = [{ key: "/repo/api", items: [api] }];
  host.data = { links: [{ name: "api", path: "/repo/api" }, { name: "notes", path: "/repo/notes" }], attachedWorkspaces: [], workspaces: [] };
  const nodes = render("workspaces");
  expect(nodes.filter((node) => node.type === "ProjectIcon").map((node) => node.props.project)).toEqual([api]);
  host.projectGroups = [];
});
