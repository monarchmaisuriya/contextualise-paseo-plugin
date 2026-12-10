import { expect, test } from "vitest";
import { chatContextLine, chatContextScreen, contextFooterShown, FOOTER_INSET } from "./chat-footer-text";

const context = { version: 1 as const, folders: ["api", "web"], leftOut: 0, knowledge: null, repoKey: null };

test("one line says what the chat got: folders, how many were left out, and its project's knowledge", () => {
  expect(chatContextLine(context)).toBe("Context: 2 attached folders");
  expect(chatContextLine({ ...context, folders: ["api"], leftOut: 3, knowledge: "updating" })).toBe("Context: 1 attached folder · 3 left out (limit reached) · project knowledge (index was updating)");
  expect(chatContextLine({ ...context, folders: [], knowledge: "given" })).toBe("Context: project knowledge");
});

test("a tap opens the project's knowledge only when the chat got it", () => {
  expect(chatContextScreen({ ...context, knowledge: "given", repoKey: "github.com/acme/api" })).toEqual({ screenId: "knowledge", params: { repoKey: "github.com/acme/api" } });
  expect(chatContextScreen({ ...context, knowledge: "unavailable", repoKey: "github.com/acme/api" })).toBeNull();
  expect(chatContextScreen(context)).toBeNull();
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
