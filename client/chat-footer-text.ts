import type { ChatContext } from "../shared/context";
import { plural } from "./plural";

const KNOWLEDGE_TEXT = { given: "project knowledge", updating: "project knowledge (index was updating)", unavailable: "project knowledge unavailable" } as const;

// The footer's one line: what this chat got from Contextualise when it was created.
export function chatContextLine(context: ChatContext): string {
  const parts = [
    ...(context.folders.length > 0 ? [`${plural(context.folders.length, "attached folder")}`] : []),
    ...(context.leftOut > 0 ? [`${context.leftOut} left out (limit reached)`] : []),
    ...(context.knowledge ? [KNOWLEDGE_TEXT[context.knowledge]] : []),
  ];
  return `Context: ${parts.join(" · ")}`;
}

// Where a tap goes: the project's knowledge screen when the chat got its project's knowledge, else
// nowhere, and the footer lists the folders in place.
export function chatContextScreen(context: ChatContext): { screenId: string; params: Record<string, string> } | null {
  return context.repoKey && context.knowledge !== "unavailable" ? { screenId: "knowledge", params: { repoKey: context.repoKey } } : null;
}
