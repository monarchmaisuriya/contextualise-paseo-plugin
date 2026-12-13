import { expect, test, vi } from "vitest";

// The app (not the daemon) checks client registrations, so a bad name only shows up as a failed
// plugin in Paseo. This runs the real index.client.tsx against a fake client that applies the
// app's rules, copied from Paseo 0.13's registry: names match /^[a-z][a-z0-9-]*$/ and are unique.
vi.mock("react-native", () => ({ Pressable: () => null, Text: () => null, View: () => null }));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => null, useAgent: () => null, useWorkspace: () => null, useSettings: () => null }));
vi.mock("@getpaseo/plugin/client/ui", () => ({}));
vi.mock("@tanstack/react-query", () => ({}));

const PASEO_NAME = /^[a-z][a-z0-9-]*$/;

// The fake client keeps what is registered now: a remover takes its name out again.
function fakeClient(settings: () => Record<string, unknown>) {
  const seen = new Map<string, Set<string>>();
  const calls: string[] = [];
  const accept = (kind: string, name: string) => {
    expect(name, `${kind} "${name}"`).toMatch(PASEO_NAME);
    const names = seen.get(kind) ?? new Set();
    expect(names.has(name), `duplicate ${kind} "${name}"`).toBe(false);
    seen.set(kind, names.add(name));
    return () => {
      names.delete(name);
    };
  };
  const pills: { agentId: string; id: string; label?: string }[] = [];
  const registered = new Map<string, unknown>();
  const subscription = {
    subscribe: (observer: { snapshot(s: unknown): void }) => {
      observer.snapshot({ entries: [{ agent: { id: "a1", workspaceId: "w1" } }, { agent: { id: "a2", workspaceId: "w1", archivedAt: "t" } }] });
      return () => {};
    },
  };
  const client = new Proxy(
    {
      paseo: { agents: { list: async () => ({ subscription }) } },
      rpc: async (contract: { name: string }) => {
        calls.push(contract.name);
        return contract.name.startsWith("settings.")
          ? { status: "ready", revision: "r", values: settings() }
          : contract.name === "links.files-available"
            ? { available: true }
            : contract.name === "links.count"
              ? { count: 1 }
              : {};
      },
      addTimelineRenderer: (r: { kind: string; version: number }) => {
        expect(Number.isInteger(r.version) && r.version >= 1).toBe(true);
        return accept("timeline renderer kind", r.kind);
      },
      addSlashCommand: (c: { name: string }) => accept("slash command name", c.name),
      addComposerPill: (p: { id: string; agentId: string; button: { label?: string } }) => {
        expect(p.id).toMatch(PASEO_NAME);
        const pill = { agentId: p.agentId, id: p.id, label: p.button.label };
        pills.push(pill);
        return { update: (patch: { label?: string }) => Object.assign(pill, patch), remove: () => {} };
      },
    },
    {
      get: (target, prop: string) =>
        (target as Record<string, unknown>)[prop] ??
        ((c: { id: string }) => {
          registered.set(c.id, c);
          return accept(prop, c.id);
        }),
    },
  );
  const names = (kind: string) => [...(seen.get(kind) ?? [])];
  return { client, names, pills, registered, calls };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("every name the plugin registers in the app is one Paseo accepts", async () => {
  const { client, names, pills, calls } = fakeClient(() => ({}));
  const { default: contribute } = await import("../index.client");
  const cleanup = contribute(client as never);
  await settled();
  expect(names("timeline renderer kind")).toEqual(["history-note"]);
  // Project files stay in the Attached pill, not in the host-wide attachment menu. No Tag or Project
  // source: tags and project knowledge are gone.
  expect(names("addAttachmentSource")).toEqual(["agent", "workspace", "terminal"]);
  expect(calls).not.toContain("links.files-available");
  expect(names("addCommandCenterItem")).toEqual([]);
  expect(names("slash command name")).toEqual(["history"]);
  expect(names("addScreen")).toEqual([]);
  expect(names("addSidebarFooterItem")).toEqual([]);
  expect(names("addWorkspacePanel")).toEqual([]);
  expect(names("addSettingsScreen")).toEqual(["snapshot"]);
  expect(names("addChatFooterItem")).toEqual(["context"]);
  expect(pills).toEqual([{ agentId: "a1", id: "linked-projects", label: "Attached (1)" }]);
  cleanup();
});

test("an app without the chat footer gets everything else and no footer", async () => {
  const { client, names } = fakeClient(() => ({}));
  const { default: contribute } = await import("../index.client");
  const older = new Proxy(client, { get: (target, prop: string) => (prop === "addChatFooterItem" ? undefined : (target as Record<string, unknown>)[prop]) });
  const cleanup = contribute(older as never);
  await settled();
  expect(names("addChatFooterItem")).toEqual([]);
  expect(names("addAttachmentSource")).toEqual(["agent", "workspace", "terminal"]);
  cleanup();
});
