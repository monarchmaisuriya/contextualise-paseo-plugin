import { type ProjectRef, useProjects } from "@getpaseo/plugin/client";

export type ProjectRefs = { byId: ReadonlyMap<string, ProjectRef>; byFolder: ReadonlyMap<string, ProjectRef> };

// Paseo's projects on one host (every host when none is known), by project id and by root folder, so a
// row can draw Paseo's own icon for the project it names.
export function useProjectRefs(hostId?: string): ProjectRefs {
  const groups = useProjects({ ...(hostId ? { hosts: [hostId] } : {}), groupBy: (project) => project.rootPath });
  const byId = new Map<string, ProjectRef>();
  const byFolder = new Map<string, ProjectRef>();
  for (const group of groups) {
    byFolder.set(group.key, group.items[0]);
    for (const ref of group.items) byId.set(ref.id, ref);
  }
  return { byId, byFolder };
}
