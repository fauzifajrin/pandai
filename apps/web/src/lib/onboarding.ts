import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const onboardingQuery = queryOptions({
  queryKey: ['onboarding'],
  queryFn: async () => (await ok(client.api.onboarding.$get())).json(),
})

export type Onboarding = InferResponseType<typeof client.api.onboarding.$get, 200>
