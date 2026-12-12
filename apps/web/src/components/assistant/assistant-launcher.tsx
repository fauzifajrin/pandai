import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { assistantQuery } from '@/lib/assistant'

// The chat code loads only when someone opens it.
const AssistantPanel = lazy(() => import('./assistant-panel'))

/**
 * Marks a page that has a bar fixed to the bottom of the screen, so the "Tanya"
 * button moves up above it instead of covering its buttons.
 */
export function useBottomBar() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const body = document.body
    const measure = () => body.style.setProperty('--bottom-bar-height', `${bar.offsetHeight}px`)
    measure()
    body.dataset.bottomBar = ''
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => {
      observer.disconnect()
      delete body.dataset.bottomBar
      body.style.removeProperty('--bottom-bar-height')
    }
  }, [])
  return ref
}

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
          className="fixed right-4 bottom-4 z-30 inline-flex [body[data-bottom-bar]_&]:bottom-[calc(var(--bottom-bar-height,0px)+1rem)] h-12 items-center gap-2 rounded-full bg-primary pr-5 pl-4 text-sm font-semibold text-primary-foreground shadow-lg hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Sparkles className="size-5" aria-hidden="true" />
          Tanya
        </button>
      )}
    </>
  )
}
