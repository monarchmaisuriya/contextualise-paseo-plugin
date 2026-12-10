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

// Agent metadata key set when the user hides the footer in that chat, so it stays hidden in every app.
export const CONTEXT_FOOTER_DISMISSED_KEY = "contextualise.footerDismissed";

// The footer waits for the chat's turn to finish, so it never sits inside a live reply, and stays hidden once dismissed.
export function contextFooterShown(chat: { status: string | null; dismissed: boolean }): boolean {
  return !chat.dismissed && chat.status !== null && chat.status !== "running" && chat.status !== "initializing";
}

// Where a chat footer box sits. Paseo gives a footer no gap and no side inset, unlike chat rows (16 px between items,
// 8 px in from the column). 24 px above matches the 16 px gap under a Morphise step row, which pulls the next item up
// 8 px; boxes from several plugins stack 24 px apart.
export const FOOTER_INSET = { marginTop: 24, paddingHorizontal: 8 } as const;
