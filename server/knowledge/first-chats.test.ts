import { expect, test } from "vitest";
import { FirstChats } from "./first-chats";

test("a workspace waits for its first chat for a minute, is given once, and expired waits are dropped as new ones arrive", () => {
  const waiting = new FirstChats(60_000);
  waiting.add("/a", "w-a", 0);
  waiting.add("/b", "w-b", 10_000);
  expect(waiting.take("/b", 20_000)).toBe("w-b");
  expect(waiting.take("/b", 20_000)).toBeNull();
  // Never taken: /a's first chat did not come. It is dropped when the next workspace waits.
  waiting.add("/c", "w-c", 61_000);
  expect(waiting.size).toBe(1);
  expect(waiting.take("/c", 200_000)).toBeNull();
  expect(waiting.size).toBe(0);
});
