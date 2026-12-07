import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Label({
  className,
  htmlFor,
  children,
  ...props
}: ComponentProps<'label'> & { htmlFor: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn('text-[13px] font-medium text-muted-foreground', className)}
      {...props}
    >
      {children}
    </label>
  )
}

export function FieldError({ children }: { children?: string }) {
  if (!children) return null
  return <p className="text-[13px] text-err">{children}</p>
}
