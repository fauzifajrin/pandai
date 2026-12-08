import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-9 w-full cursor-pointer rounded-lg border border-input bg-card px-2.5 text-sm text-foreground shadow-btn focus-visible:border-primary focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-primary/15 aria-invalid:border-err disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
