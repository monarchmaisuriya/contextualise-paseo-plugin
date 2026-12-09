import type { ContextEvent, ContextReceipt, PreparedContext } from "../shared/context";

export function unexpiredEvents(events: readonly ContextEvent[], now: number): ContextEvent[] {
  return events.filter((event) => Date.parse(event.at) + 30 * 60_000 > now);
}

export function activityTotals(events: readonly ContextEvent[]) {
  const calls = events.filter((event) => event.state === "returned");
  const durations = calls.flatMap((event) => event.durationMs === null ? [] : [event.durationMs]).sort((a, b) => a - b);
  const middle = Math.floor(durations.length / 2);
  return { calls: calls.length, bytes: events.reduce((sum, event) => sum + event.bytes, 0), empty: calls.filter((event) => event.outcome === "empty").length, failed: calls.filter((event) => event.outcome === "error").length, repeated: calls.filter((event) => event.repeated).length, medianMs: durations.length === 0 ? null : durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2 };
}

export function sizeLine(size: { tokens: number; characters: number; bytes: number }) {
  return `~${size.tokens.toLocaleString("en-US")} tokens · ${size.characters.toLocaleString("en-US")} characters · ${size.bytes.toLocaleString("en-US")} bytes`;
}

export const SOURCE_LABELS = { map: "Project map", chat: "Chat attachment", tag: "Tag attachment", terminal: "Terminal attachment", project: "Project attachment", entry: "Selected entries", knowledge: "Project knowledge", history: "History retrieval", updates: "Attachment updates" } as const;

export function contextExplanation(value: ContextReceipt): string[] {
  const state = {
    prepared: "Prepared: text assembled by Contextualise. This is a preview, not proof that a model received it.",
    configured: "Configured: context or tools made available by Contextualise, not proof of retrieval or model delivery.",
    returned: "Returned: a Contextualise handler returned a result, not proof that a model read or used it.",
  }[value.state];
  const freshness = {
    current: "Current: the project index was checked for preparation. This is not a live guarantee or proof that every source is up to date.",
    updating: "Updating: the project refresh did not finish before preparation. The preview may contain older indexed content; refresh to check again.",
    unknown: "Unknown: source freshness was not verified. Retrieval time or identical results do not establish freshness.",
  }[value.freshness];
  return [`Source: ${SOURCE_LABELS[value.source]}. ${state}`, `Freshness: ${freshness}`, `${value.included} included · ${value.omitted} omitted.${value.omitted ? " Missing entries or size limits can omit content; inclusion does not mean full source coverage." : " No omissions reported for this operation, not a claim that all project content was included."}`];
}

export function provenanceLines(value: PreparedContext): string[] {
  return [
    `Project key: ${value.provenance?.projectKey ?? "unknown"}`,
    `Project path: ${value.provenance?.projectPath ?? "unknown"}`,
    "Workspace: unknown (preparation does not identify a receiving workspace).",
    `Prepared at: ${value.provenance?.preparedAt ?? "unknown"}`,
    `Index checked at: ${value.provenance?.indexedAt ?? "unknown"} (not a source modification time).`,
  ];
}

export function preparedReceiptText(value: PreparedContext, generatedAt: string): string {
  return ["Contextualise metadata-only receipt", `Receipt generated: ${generatedAt}`, ...contextExplanation(value.receipt), ...provenanceLines(value), sizeLine(value.receipt), "Omission names, document text and attachment grants are excluded from this receipt."].join("\n");
}
