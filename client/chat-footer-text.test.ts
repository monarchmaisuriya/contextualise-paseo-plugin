import { expect, test } from "vitest";
import { chatContextLine, contextFooterShown, FOOTER_INSET } from "./chat-footer-text";

const context = { version: 1 as const, folders: ["api", "web"], leftOut: 0, knowledge: null, repoKey: null };

test("the line names only attached folders left out, and is absent when the chat got everything", () => {
  expect(chatContextLine(context)).toBeNull();
  expect(chatContextLine({ ...context, folders: ["api"], leftOut: 3 })).toBe("Context: 3 attached folders left out (limit reached)");
  expect(chatContextLine({ ...context, leftOut: 1 })).toBe("Context: 1 attached folder left out (limit reached)");
  // Recorded by an earlier version for a feature that is gone: nothing to say about it now.
  expect(chatContextLine({ ...context, folders: [], knowledge: "unavailable", repoKey: "r" })).toBeNull();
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
