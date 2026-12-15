import { createFileRoute, redirect } from '@tanstack/react-router'

// On the server `/` is the company website; the app's home is the dashboard.
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: '/dashboard', replace: true })
  },
})
