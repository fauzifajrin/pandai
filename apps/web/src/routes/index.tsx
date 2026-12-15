import { createFileRoute, redirect } from '@tanstack/react-router'

const HEALED = 'pandai:root-sw-healed'

/**
 * The app opened at `/` by itself (not by a link inside the app). With a service
 * worker in control, that's an old worker answering for the company website the
 * server has there: drop the worker and load `/` from the server. Once per session,
 * so a server that really serves the app at `/` still ends up on the dashboard.
 */
async function healStaleWorker() {
  const entry = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined
  const openedAtRoot = entry ? new URL(entry.name).pathname === '/' : false
  if (!openedAtRoot || !navigator.serviceWorker?.controller) return false
  if (sessionStorage.getItem(HEALED)) return false
  sessionStorage.setItem(HEALED, '1')
  const registrations = await navigator.serviceWorker.getRegistrations()
  await Promise.all(registrations.map((r) => r.unregister()))
  window.location.reload()
  return true
}

// On the server `/` is the company website; the app's home is the dashboard.
export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    if (await healStaleWorker()) await new Promise(() => {})
    throw redirect({ to: '/dashboard', replace: true })
  },
})
