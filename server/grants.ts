import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const SECRET_BYTES = 32;

// Grants travel in attachments M sends. A conversation grant reads one conversation up to the moment it
// was attached. A workspace grant attaches one workspace to the receiving chat's workspace; it lapses
// after an hour and its id is used once, since it can be copied from a transcript into another chat.
// Each kind is signed over its own prefix, so no grant passes as another.
const grantSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("conversation"), agentId: z.string().min(1).max(200), upTo: z.string().min(1).max(40) }).strict(),
  z.object({ kind: z.literal("workspace"), workspaceId: z.string().min(1).max(200), top: z.string().min(1).max(1_000), worktree: z.boolean(), id: z.string().min(1).max(40), expires: z.string().datetime() }).strict(),
  // Updates grants, for attachment_updates: what later changed in an attached chat (after
  // `upTo`), terminal (after `lines`), or file (after `upTo`). Each has its own prefix, so no older
  // grant (a conversation grant in a transcript) becomes one. Like a workspace grant it can be copied
  // from a transcript, so it lapses at `expires` unless redeemed, and its `id` is bound to the first
  // chat that redeems it; only that chat may use it after.
  z.object({ kind: z.literal("chat-updates"), agentId: z.string().min(1).max(200), upTo: z.string().min(1).max(40), id: z.string().min(1).max(40), expires: z.string().min(1).max(40) }).strict(),
  z.object({ kind: z.literal("terminal"), terminalId: z.string().min(1).max(200), lines: z.number().int().min(0), id: z.string().min(1).max(40), expires: z.string().min(1).max(40) }).strict(),
  z.object({ kind: z.literal("file"), path: z.string().min(1).max(4_000), upTo: z.string().min(1).max(40), id: z.string().min(1).max(40), expires: z.string().min(1).max(40) }).strict(),
]);
export const UPDATES_GRANT_KINDS = ["chat-updates", "terminal", "file"] as const;
export type UpdatesGrant = Extract<Grant, { kind: (typeof UPDATES_GRANT_KINDS)[number] }>;
// What a caller asks for; minting adds the id and the redemption deadline.
export type UpdatesGrantRequest = DistributiveOmit<UpdatesGrant, "id" | "expires">;
// How long an updates grant may wait to be redeemed: M picks an attachment, then sends it.
export const UPDATES_GRANT_MS = 24 * 60 * 60 * 1000;
export type Grant = z.infer<typeof grantSchema>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export const WORKSPACE_GRANT_MS = 60 * 60 * 1000;
const grantPrefix = (kind: Grant["kind"]) => `${kind}-grant.`;

// Signs grants with an HMAC over a secret kept on disk, so a grant proves the plugin issued it and
// stays valid across plugin reloads and restarts.
export class TokenAuthority {
  constructor(private readonly secret: Buffer) {
    if (secret.length !== SECRET_BYTES) throw new Error(`Expected a ${SECRET_BYTES}-byte token secret, got ${secret.length} bytes`);
  }

  private sign(payload: string): Buffer {
    return createHmac("sha256", this.secret).update(payload).digest();
  }

  mintGrant(grant: Grant): string {
    const payload = Buffer.from(JSON.stringify(grantSchema.parse(grant))).toString("base64url");
    return `${payload}.${this.sign(`${grantPrefix(grant.kind)}${payload}`).toString("base64url")}`;
  }

  // An updates grant with a fresh id and its redemption deadline.
  mintUpdatesGrant(grant: UpdatesGrantRequest, now = new Date()): string {
    return this.mintGrant({ ...grant, id: randomBytes(12).toString("base64url"), expires: new Date(now.getTime() + UPDATES_GRANT_MS).toISOString() } as Grant);
  }

  mintWorkspaceGrant(workspaceId: string, top: string, worktree: boolean, now = new Date()): string {
    return this.mintGrant({ kind: "workspace", workspaceId, top, worktree, id: randomBytes(12).toString("base64url"), expires: new Date(now.getTime() + WORKSPACE_GRANT_MS).toISOString() });
  }

  // A grant of the expected kind with a valid signature, or null.
  verifyGrant<Kind extends Grant["kind"]>(grant: string, kind: Kind): Extract<Grant, { kind: Kind }> | null {
    const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(grant.trim());
    if (!match) return null;
    const expected = this.sign(`${grantPrefix(kind)}${match[1]}`);
    const given = Buffer.from(match[2], "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const parsed = grantSchema.safeParse(JSON.parse(Buffer.from(match[1], "base64url").toString("utf8")));
      return parsed.success && parsed.data.kind === kind ? (parsed.data as Extract<Grant, { kind: Kind }>) : null;
    } catch {
      return null;
    }
  }
}

// Created once with mode 0600. Deleting the file invalidates every grant already handed out.
export async function loadTokenSecret(root: string): Promise<Buffer> {
  const path = join(root, "secret");
  await mkdir(root, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path, randomBytes(SECRET_BYTES), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (Reflect.get(Object(error), "code") !== "EEXIST") throw error;
  }
  return readFile(path);
}
