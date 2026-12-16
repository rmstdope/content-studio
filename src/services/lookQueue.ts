/**
 * The images a Bring all run has still to bring to the game's look, by project file. A page reads it
 * to say their takes are on their way. On `globalThis`, so the takes and patches services share it
 * and a `--dev` reload keeps it.
 */
function queues(): Map<string, Set<string>> {
  const shared = globalThis as unknown as { contentStudioLookQueue?: Map<string, Set<string>> }
  return (shared.contentStudioLookQueue ??= new Map())
}

/** Notes the images a run is about to bring. */
export function queueForLook(projectFile: string, ids: string[]): void {
  queues().set(projectFile, new Set(ids))
}

/** Takes an image off the queue: it has been brought, or could not be. */
export function leaveLookQueue(projectFile: string, id: string): void {
  queues().get(projectFile)?.delete(id)
}

/** Whether a run has still to bring this image. Asked before its board is read, not after. */
export function queuedForLook(projectFile: string, id: string): boolean {
  return queues().get(projectFile)?.has(id) ?? false
}
