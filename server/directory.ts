import type { PaseoApi } from "./paseo-types";

const PAGE_LIMIT = 200;

// The parts of Paseo's workspace descriptor Contextualise reads. Git and pull request details are
// present only when Paseo has them.
export interface DirectoryWorkspace {
  id: string;
  name: string;
  title?: string | null;
  // Null when the workspace belongs to no project.
  projectDisplayName: string | null;
  workspaceDirectory?: string;
  projectRootPath: string | null;
  labels?: string[];
  workspaceKind?: string;
  worktreeSlug?: string;
  gitRuntime?: { currentBranch?: string | null; isDirty?: boolean | null } | null;
  // Paseo's own activity and creation times, used when the workspace has no chats.
  activityAt?: string | null;
  createdAt?: string | null;
  diffStat?: { additions: number; deletions: number } | null;
  githubRuntime?: { pullRequest?: { number?: number; state: string; isDraft?: boolean; title?: string } | null } | null;
}

export interface DirectoryAgent {
  id: string;
  title: string | null;
  provider: string;
  archivedAt?: string | null;
  workspaceId?: string;
  cwd?: string;
  updatedAt?: string;
  status?: string;
  // Paseo's own background agents.
  internal?: boolean;
}

export interface Directory {
  workspaces: DirectoryWorkspace[];
  agents: DirectoryAgent[];
}

// Every workspace and every agent (archived included) the daemon knows, paged to the end.
export async function readDirectory(paseo: PaseoApi): Promise<Directory> {
  const workspaces: DirectoryWorkspace[] = [];
  for (let cursor: string | undefined; ; ) {
    const page = await paseo.workspaces.list({ page: { limit: PAGE_LIMIT, cursor } });
    workspaces.push(...page.entries);
    if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) break;
    cursor = page.pageInfo.nextCursor;
  }
  const agents: DirectoryAgent[] = [];
  for (let cursor: string | undefined; ; ) {
    const page = await paseo.agents.list({ filter: { includeArchived: true }, page: { limit: PAGE_LIMIT, cursor } });
    agents.push(...page.entries.map((entry) => entry.agent));
    if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) break;
    cursor = page.pageInfo.nextCursor;
  }
  return { workspaces, agents };
}
