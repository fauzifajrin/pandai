import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { FieldError, Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** Label, control, then a hint or the validation error. */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string
  label: string
  hint?: ReactNode
  error?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-[13px] text-faint">{hint}</p> : null}
      <FieldError>{error}</FieldError>
    </div>
  )
}

/** Save row for a settings form: shows the server error or a saved notice. */
export function FormActions({
  dirty,
  pending,
  saved,
  error,
  onReset,
}: {
  dirty: boolean
  pending: boolean
  saved: boolean
  error?: string
  onReset: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <p aria-live="polite" className={cn('mr-auto text-sm', error ? 'text-err' : 'text-ok')}>
        {error ?? (saved && !dirty ? 'Perubahan tersimpan.' : '')}
      </p>
      {dirty ? (
        <Button variant="ghost" onClick={onReset} disabled={pending}>
          Batalkan perubahan
        </Button>
      ) : null}
      <Button type="submit" variant="primary" disabled={!dirty || pending}>
        {pending ? 'Menyimpan…' : 'Simpan perubahan'}
      </Button>
    </div>
  )
}
