import { FileDown } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Opens a document's PDF in a new tab, where it can be printed or saved. */
export function PdfLink({
  href,
  label = 'PDF',
  size,
  className,
}: {
  href: string
  label?: string
  size?: 'sm'
  className?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(buttonVariants({ size }), className)}
    >
      <FileDown aria-hidden="true" />
      {label}
    </a>
  )
}
