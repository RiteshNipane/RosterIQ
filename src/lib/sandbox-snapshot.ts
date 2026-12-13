export type WorkspaceRevision = { revision: number } | null;

export async function writeSandboxSnapshot<T>(
  current: WorkspaceRevision,
  expectedRevision: number | null,
  save: (action: "create" | "update", nextRevision: number) => Promise<T>
): Promise<T> {
  if ((!current && expectedRevision !== null) || (current && current.revision !== expectedRevision)) {
    throw new Error("REVISION_CONFLICT");
  }
  return save(current ? "update" : "create", current ? current.revision + 1 : 1);
}
