import type { ReactNode } from 'react'

/** Class for a router <Link> inside <TabNav>; the active tab is styled from `data-status`. */
export const tabLink =
  'rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-hover hover:text-foreground data-[status=active]:bg-card data-[status=active]:text-foreground data-[status=active]:shadow-card'

export function TabNav({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="mb-4 flex gap-1 overflow-x-auto">
      {children}
    </nav>
  )
}
