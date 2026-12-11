import { expect, test } from "vitest";
import { chatContextLine, chatContextScreen, contextFooterShown, FOOTER_INSET } from "./chat-footer-text";

const context = { version: 1 as const, folders: ["api", "web"], leftOut: 0, knowledge: null, repoKey: null };

test("the line names only what the chat is missing, and is absent when it got everything", () => {
  expect(chatContextLine({ ...context, knowledge: "given", repoKey: "r" })).toBeNull();
  expect(chatContextLine(context)).toBeNull();
  expect(chatContextLine({ ...context, folders: ["api"], leftOut: 3, knowledge: "given" })).toBe("Context: 3 attached folders left out (limit reached)");
  // An index still updating at creation catches up within the chat, and the agent's map already says so.
  expect(chatContextLine({ ...context, knowledge: "updating", repoKey: "r" })).toBeNull();
  expect(chatContextLine({ ...context, leftOut: 1, knowledge: "updating" })).toBe("Context: 1 attached folder left out (limit reached)");
  expect(chatContextLine({ ...context, folders: [], knowledge: "unavailable" })).toBe("Context: project knowledge unavailable");
});

test("a tap opens the project's knowledge only when the chat got it", () => {
  expect(chatContextScreen({ ...context, knowledge: "given", repoKey: "github.com/acme/api" })).toEqual({ screenId: "knowledge", params: { repoKey: "github.com/acme/api" } });
  expect(chatContextScreen({ ...context, knowledge: "unavailable", repoKey: "github.com/acme/api" })).toBeNull();
  expect(chatContextScreen(context)).toBeNull();
  // Folders left out: the tap lists the folders the chat did get instead.
  expect(chatContextScreen({ ...context, leftOut: 2, knowledge: "given", repoKey: "github.com/acme/api" })).toBeNull();
});

test("the line waits for the chat's turn to finish and stays hidden once dismissed", () => {
  expect(contextFooterShown({ status: "idle", dismissed: false })).toBe(true);
  expect(contextFooterShown({ status: "running", dismissed: false })).toBe(false);
  expect(contextFooterShown({ status: "initializing", dismissed: false })).toBe(false);
  expect(contextFooterShown({ status: null, dismissed: false })).toBe(false);
  expect(contextFooterShown({ status: "idle", dismissed: true })).toBe(false);
});

test("the box sits 24 px below the last row and 8 px in from the chat column", () => {
  expect(FOOTER_INSET).toEqual({ marginTop: 24, paddingHorizontal: 8 });
});
