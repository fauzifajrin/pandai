import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'select-chevron h-9 w-full cursor-pointer rounded-lg border border-input bg-card pr-8 pl-2.5 text-sm text-foreground shadow-btn outline-primary/15 focus-visible:border-primary focus-visible:outline-3 focus-visible:outline-offset-0 aria-invalid:border-err disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
