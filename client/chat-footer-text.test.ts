import { expect, test } from "vitest";
import { chatContextLine, chatContextScreen } from "./chat-footer-text";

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
