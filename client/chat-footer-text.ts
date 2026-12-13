import type { ChatContext } from "../shared/context";
import { plural } from "./plural";

// What this chat is missing from what Contextualise meant to give it when it was created: attached folders left out past
// the limit. This is the only thing the footer says; folders attached are the normal case (the Attached pill already
// lists them), so a chat that got everything gets no footer. A chat created by an earlier version may also have
// recorded that project knowledge was unavailable; that feature is gone, so it is not said. Empty when nothing is
// missing.
export function chatContextGaps(context: ChatContext): string[] {
  return context.leftOut > 0 ? [`${plural(context.leftOut, "attached folder")} left out (limit reached)`] : [];
}

// The footer's one line: what this chat is missing; null when it is missing nothing.
export function chatContextLine(context: ChatContext): string | null {
  const gaps = chatContextGaps(context);
  return gaps.length > 0 ? `Context: ${gaps.join(" · ")}` : null;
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
