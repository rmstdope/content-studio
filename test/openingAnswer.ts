/** What a fake studio answers `GET /api/project/opening` with: `result`, loaded at once. */
export function openingAnswer(result: unknown): Response {
  return new Response(`${JSON.stringify({ type: 'loaded', result })}\n`)
}
