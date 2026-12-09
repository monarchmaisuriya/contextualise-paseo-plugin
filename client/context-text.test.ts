import { expect, it } from "vitest";
import { activityTotals, contextExplanation, preparedReceiptText, provenanceLines, sizeLine, unexpiredEvents } from "./context-text";
import type { ContextEvent } from "../shared/context";
import { preparedContextSchema } from "../shared/context";

const event: ContextEvent = { id: 1, at: "2026-11-21T10:00:00Z", state: "returned", source: "knowledge", included: 1, omitted: 0, freshness: "unknown", characters: 4, bytes: 7, tokens: 1, outcome: "ok", durationMs: 10, repeated: false };

it("copies an allowlisted metadata receipt without document text, grants or omission titles", () => {
  const text = preparedReceiptText({ text: "PRIVATE DOCUMENT AND GRANT", receipt: { ...event, state: "prepared" }, omissions: ["PRIVATE TITLE"], provenance: { projectKey: "acme/api", projectPath: "/projects/api", indexedAt: "2026-12-09T10:00:00.000Z" } }, "2026-12-09T11:00:00.000Z");
  expect(text).toContain("Receipt generated: 2026-12-09T11:00:00.000Z");
  expect(text).toContain("Project key: acme/api");
  expect(text).toContain("Project path: /projects/api");
  expect(text).toContain("Workspace: unknown");
  expect(text).toContain("preview, not proof that a model received it");
  expect(text).not.toMatch(/PRIVATE|durationMs|repeated/);
});

it.each([
  ["prepared", "current", 0, "preview, not proof", "index was checked", "not a claim that all project content"],
  ["configured", "updating", 2, "not proof of retrieval", "may contain older indexed content", "Missing entries or size limits"],
  ["returned", "unknown", 1, "not proof that a model read or used it", "identical results do not establish freshness", "Missing entries or size limits"],
] as const)("explains %s evidence and %s freshness without overclaiming", (state, freshness, omitted, stateText, freshnessText, omissionText) => {
  const lines = contextExplanation({ ...event, state, freshness, omitted });
  expect(lines[0]).toContain(stateText);
  expect(lines[1]).toContain(freshnessText);
  expect(lines[2]).toContain(omissionText);
});

it("keeps legacy scope and times unknown instead of deriving them from caller state", () => {
  const legacy = preparedContextSchema.parse({ text: "body", receipt: event, omissions: [] });
  expect(legacy.provenance).toBeUndefined();
  expect(provenanceLines(legacy)).toEqual(["Project key: unknown", "Project path: unknown", "Workspace: unknown (preparation does not identify a receiving workspace).", "Prepared at: unknown", "Index checked at: unknown (not a source modification time)."]);
});

it("round-trips optional provenance and refuses unbounded scope or invalid timestamps", () => {
  const value = { text: "body", receipt: { state: "prepared", source: "project", freshness: "current", included: 1, omitted: 0, characters: 4, bytes: 4, tokens: 1 }, omissions: [], provenance: { projectKey: "local/project", preparedAt: "2026-12-09T11:00:00.000Z" } };
  expect(preparedContextSchema.parse(preparedContextSchema.parse(value))).toEqual(value);
  expect(preparedContextSchema.safeParse({ ...value, provenance: { projectPath: "x".repeat(4097) } }).success).toBe(false);
  expect(preparedContextSchema.safeParse({ ...value, provenance: { preparedAt: "not-a-time" } }).success).toBe(false);
});

it("distinguishes prepared size from retrieval totals and computes the even median", () => {
  expect(activityTotals([event, { ...event, id: 2, durationMs: 30, outcome: "empty", repeated: true }, { ...event, id: 3, state: "prepared", durationMs: null }])).toEqual({ calls: 2, bytes: 21, empty: 1, failed: 0, repeated: 1, medianMs: 20 });
});

it("does not present unavailable handler time as zero", () => {
  expect(activityTotals([]).medianMs).toBeNull();
  expect(sizeLine({ characters: 4, bytes: 7, tokens: 1 })).toBe("~1 tokens · 4 characters · 7 bytes");
});

it("removes expired cached events and their contribution even after recording stops", () => {
  const retained = unexpiredEvents([event], Date.parse("2026-11-21T10:30:00Z"));
  expect(retained).toEqual([]);
  expect(activityTotals(retained).calls).toBe(0);
});
