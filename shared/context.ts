import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// What a chat was given when it was created, saved on the agent's metadata under this key: the
// attached folders it got, and those left out past the per-chat limit. `knowledge` and `repoKey` are
// what earlier versions recorded about project knowledge; a chat created now saves null for both,
// and the shape stays the same so chats from either version read alike.
export const CHAT_CONTEXT_KEY = "contextualise.context";
export const chatContextSchema = z.object({
  version: z.literal(1),
  folders: z.array(z.string()).max(50),
  leftOut: z.number().int().min(0),
  knowledge: z.enum(["given", "updating", "unavailable"]).nullable(),
  repoKey: z.string().nullable(),
});
export type ChatContext = z.infer<typeof chatContextSchema>;
export const chatContextRpc = defineRpc({ name: "context.chat", input: z.object({ agentId: z.string().min(1) }), output: chatContextSchema.nullable() });
