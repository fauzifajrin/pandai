import { Link, type LinkProps } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { Fragment } from 'react'

export function Breadcrumb({ items }: { items: { label: string; to?: LinkProps['to'] }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-[13px] text-faint">
      {items.map((item, i) => (
        <Fragment key={item.label}>
          {i > 0 ? <ChevronRight className="size-3.5" aria-hidden="true" /> : null}
          {item.to ? (
            <Link to={item.to} className="hover:text-foreground">
              {item.label}
            </Link>
          ) : (
            <span aria-current="page">{item.label}</span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
