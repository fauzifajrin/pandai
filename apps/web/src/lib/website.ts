import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

export const websiteQuery = queryOptions({
  queryKey: ['website'],
  queryFn: async () => (await ok(client.api.website.$get())).json(),
})

/** Projects with their field photos, past customers and counts, for filling the site. */
export const websiteSourcesQuery = queryOptions({
  queryKey: ['website', 'sources'],
  queryFn: async () => (await ok(client.api.website.sources.$get())).json(),
})

export type Website = Awaited<ReturnType<NonNullable<typeof websiteQuery.queryFn>>>
export type WebsiteSources = Awaited<ReturnType<NonNullable<typeof websiteSourcesQuery.queryFn>>>
export type SourceProject = WebsiteSources['projects'][number]

/** Public address of a site on this server. */
export const websiteUrl = (slug: string) => `${location.origin}/w/${slug}`
