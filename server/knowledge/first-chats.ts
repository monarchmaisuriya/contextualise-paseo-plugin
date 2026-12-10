// Each workspace just given projects, by its real folder, waiting for its first chat: right even where
// local workspaces share that folder. A wait lasts `waitMs`; one whose chat never came is dropped as the
// next workspace starts waiting, so the waits never grow past the workspaces made within `waitMs`.
export class FirstChats {
  private readonly waiting = new Map<string, { workspaceId: string; at: number }>();

  constructor(private readonly waitMs: number) {}

  get size(): number {
    return this.waiting.size;
  }

  add(folder: string, workspaceId: string, now = Date.now()): void {
    for (const [key, entry] of this.waiting) if (now - entry.at >= this.waitMs) this.waiting.delete(key);
    this.waiting.set(folder, { workspaceId, at: now });
  }

  // The workspace waiting at this folder, given once; null when none is or its wait has passed.
  take(folder: string, now = Date.now()): string | null {
    const entry = this.waiting.get(folder);
    this.waiting.delete(folder);
    return entry && now - entry.at < this.waitMs ? entry.workspaceId : null;
  }
}
