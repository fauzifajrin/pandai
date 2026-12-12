import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { assistantQuery } from '@/lib/assistant'

// The chat code loads only when someone opens it.
const AssistantPanel = lazy(() => import('./assistant-panel'))

/**
 * The "Tanya" button on every page. Shown when the assistant is switched on, and
 * to owners and admins so they can find where to switch it on.
 */
export function AssistantLauncher() {
  const { data } = useQuery(assistantQuery)
  const [open, setOpen] = useState<{ question?: string } | null>(null)

  useEffect(() => {
    const onOpen = (e: Event) =>
      setOpen({ question: (e as CustomEvent<{ question?: string }>).detail?.question })
    window.addEventListener('fabrikasi:assistant', onOpen)
    return () => window.removeEventListener('fabrikasi:assistant', onOpen)
  }, [])

  if (!data?.available || !(data.enabled || data.canManage)) return null
  return (
    <>
      {open ? (
        <Suspense fallback={null}>
          <AssistantPanel question={open.question} onClose={() => setOpen(null)} />
        </Suspense>
      ) : (
        <button
          type="button"
          onClick={() => setOpen({})}
          className="fixed right-4 bottom-4 z-30 inline-flex h-12 items-center gap-2 rounded-full bg-primary pr-5 pl-4 text-sm font-semibold text-primary-foreground shadow-lg hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Sparkles className="size-5" aria-hidden="true" />
          Tanya
        </button>
      )}
    </>
  )
}
