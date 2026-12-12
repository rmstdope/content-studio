import type { QueryClient } from '@tanstack/react-query'

/** Another action on the page that reaches the studio, as the mutation cache sees it. */
export const reachingAction = (client: QueryClient) =>
  client
    .getMutationCache()
    .build(client, { mutationFn: () => Promise.resolve(null) })
    .execute(undefined)
