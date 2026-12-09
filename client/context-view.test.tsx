import { beforeEach, expect, test, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { preparedContextSchema } from "../shared/context";

const boundary = vi.hoisted(() => ({ queries: [] as string[][], mutate: vi.fn(), data: {} as Record<string, unknown>, states: [] as unknown[], cursor: 0, copy: vi.fn(async (_text: string) => {}), refetch: vi.fn() }));
vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useState: (value: unknown) => [boundary.cursor < boundary.states.length ? boundary.states[boundary.cursor++] : (boundary.cursor++, value), vi.fn()], useEffect: vi.fn() }));
vi.mock("react-native", () => ({ Pressable: "Pressable", Text: "Text", View: "View" }));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => vi.fn() }));
vi.mock("@getpaseo/plugin/client/ui", () => ({ copyText: boundary.copy, useToast: () => ({ error: vi.fn(), show: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (input: { queryKey: string[] }) => { boundary.queries.push(input.queryKey); return { data: boundary.data[input.queryKey[1]], refetch: boundary.refetch }; },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: boundary.mutate }),
}));
import { ContextView, DiagnosticsView } from "./context-view";

beforeEach(() => { boundary.queries = []; boundary.data = {}; boundary.states = []; boundary.cursor = 0; boundary.mutate.mockClear(); boundary.copy.mockClear(); boundary.refetch.mockClear(); });

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
function text(nodes: Element[]) { return nodes.flatMap((node) => node.props.children).filter((child) => typeof child === "string").join("\n"); }

test("old prepared responses show unknown scope and copy a metadata-only receipt without another request", async () => {
  boundary.data.prepare = preparedContextSchema.parse({ text: "PRIVATE BODY AND GRANT", receipt: { state: "prepared", source: "entry", freshness: "unknown", included: 1, omitted: 1, tokens: 3, characters: 12, bytes: 12 }, omissions: ["missing.md"] });
  const nodes = elements(ContextView({ repoKey: "not-verified-by-server", styles: { colors: {} } as never }));
  expect(text(nodes)).toContain("Project key: unknown");
  expect(text(nodes)).toContain("Workspace: unknown");
  expect(text(nodes)).toContain("Missing entries or size limits");
  expect(text(nodes)).toContain("missing.md");
  const copy = nodes.find((node) => node.props.label === "Copy receipt");
  expect(copy).toBeDefined();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T11:00:00.000Z"));
  try {
    await (copy!.props.onPress as () => Promise<void>)();
    expect(boundary.copy.mock.calls[0][0]).toContain("Receipt generated: 2026-12-09T11:00:00.000Z");
    expect(boundary.copy.mock.calls[0][0]).not.toMatch(/PRIVATE|missing.md|not-verified-by-server/);
    expect(boundary.queries.map((key) => key[1])).toEqual(["prepare", "context-select"]);
    expect(boundary.mutate).not.toHaveBeenCalled();
    expect(boundary.refetch).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test("preparing context does not mount diagnostics or recording", () => {
  ContextView({ repoKey: "acme/api", styles: { colors: {} } as never });
  expect(boundary.queries.map((key) => key[1])).toEqual(["prepare", "context-select"]);
  expect(boundary.mutate).not.toHaveBeenCalled();
});

test("opening diagnostics neither prepares context nor starts recording", () => {
  DiagnosticsView({ repoKey: "acme/api", styles: { colors: {} } as never });
  expect(boundary.queries).toEqual([["contextualise", "activity", "acme/api"]]);
  expect(boundary.mutate).not.toHaveBeenCalled();
});

test.each([true, false])("shows verified preparation scope using existing compact=%s themed controls", (compact) => {
  boundary.data.prepare = preparedContextSchema.parse({ text: "body", receipt: { state: "prepared", source: "project", freshness: "updating", included: 1, omitted: 0, tokens: 1, characters: 4, bytes: 4 }, omissions: [], provenance: { projectKey: "local/api", projectPath: "/projects/api", preparedAt: "2026-12-09T11:00:00.000Z", indexedAt: "2026-12-09T10:00:00.000Z" } });
  const nodes = elements(ContextView({ repoKey: "local/api", styles: { compact, colors: {} } as never }));
  expect(text(nodes)).toContain("Project path: /projects/api");
  expect(text(nodes)).toContain("Prepared at: 2026-12-09T11:00:00.000Z");
  expect(text(nodes)).toContain("may contain older indexed content");
  expect(text(nodes)).toContain("not a source modification time");
  expect(nodes.find((node) => node.props.label === "Copy receipt")?.props.styles).toMatchObject({ compact });
});

test("diagnostics explains returned versus configured evidence and repeated reads without implying freshness", () => {
  boundary.states = [false, 1, Date.parse("2026-12-09T11:00:00.000Z")];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T11:00:00.000Z"));
  boundary.data.activity = { recording: false, events: [{ id: 1, at: "2026-12-09T11:00:00.000Z", state: "returned", source: "knowledge", freshness: "unknown", included: 1, omitted: 0, tokens: 1, characters: 4, bytes: 4, outcome: "ok", repeated: true, durationMs: null }] };
  try {
    const nodes = elements(DiagnosticsView({ repoKey: "local/api", styles: { colors: {} } as never }));
    expect(text(nodes)).toContain("Calls count Returned events only");
    expect(text(nodes)).toContain("Configured means context or tools made available");
    expect(text(nodes)).toContain("not proof that a model read or used it");
    expect(text(nodes)).toContain("not a freshness check");
    expect(boundary.mutate).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
