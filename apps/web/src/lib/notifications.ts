import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

export const notificationsQuery = queryOptions({
  queryKey: ['notifications'],
  queryFn: async () => (await ok(client.api.notifications.$get())).json(),
  refetchInterval: 60_000,
})
