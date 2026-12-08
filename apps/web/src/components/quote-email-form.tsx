import { quoteEmailInput } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { authClient } from '@/lib/auth'
import { useTenant } from '@/lib/me'
import { quoteEmailSubject, quoteEmailText, quoteQuery } from '@/lib/quotes'

type Fields = 'to' | 'cc' | 'subject' | 'message'

/** "a@x.id, b@y.id" or one per line, as people paste them. */
const addresses = (text: string) => text.split(/[\s,;]+/).filter(Boolean)

/** Writes the email that carries the customer link, and the PDF unless left out. */
export function QuoteEmailForm({
  quote,
  url,
  onDone,
}: {
  quote: {
    id: string
    number: string
    subject: string
    total: string
    validUntil: string
    attention: string | null
    customerSnapshot: { name: string; email: string | null }
  }
  url: string
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const tenant = useTenant()
  const { data: session } = authClient.useSession()
  const [to, setTo] = useState(quote.customerSnapshot.email ?? '')
  const [cc, setCc] = useState('')
  const [subject, setSubject] = useState(quoteEmailSubject(quote))
  const [attachPdf, setAttachPdf] = useState(true)
  // Untouched, the message follows the PDF choice; once edited it is the writer's own.
  const [edited, setEdited] = useState<string | null>(null)
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({})

  const message =
    edited ??
    quoteEmailText({
      ...quote,
      customerName: quote.customerSnapshot.name,
      companyName: tenant?.name ?? '',
      senderName: session?.user.name ?? '',
      url,
      attachPdf,
    })

  const send = useMutation({
    mutationFn: async (json: {
      to: string[]
      cc: string[]
      subject: string
      message: string
      attachPdf: boolean
    }) =>
      (await ok(client.api.quotes[':id'].email.$post({ param: { id: quote.id }, json }))).json(),
    onSuccess: (updated) => {
      queryClient.setQueryData(quoteQuery(quote.id).queryKey, updated)
      onDone()
    },
  })

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = quoteEmailInput.safeParse({
      to: addresses(to),
      cc: addresses(cc),
      subject,
      message,
      attachPdf,
    })
    if (!parsed.success) {
      const next: Partial<Record<Fields, string>> = {}
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Fields
        next[field] ??= issue.message
      }
      setErrors(next)
      return
    }
    setErrors({})
    send.mutate(parsed.data)
  }

  return (
    <form noValidate onSubmit={onSubmit} className="grid gap-4 border-t border-divider pt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="email-to" label="Kepada" error={errors.to} hint="Pisahkan dengan koma">
          <Input
            id="email-to"
            type="text"
            inputMode="email"
            autoComplete="email"
            aria-invalid={!!errors.to}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="pembelian@pelanggan.co.id"
          />
        </Field>
        <Field id="email-cc" label="Cc (opsional)" error={errors.cc}>
          <Input
            id="email-cc"
            type="text"
            inputMode="email"
            aria-invalid={!!errors.cc}
            value={cc}
            onChange={(e) => setCc(e.target.value)}
          />
        </Field>
      </div>
      <Field id="email-subject" label="Subjek" error={errors.subject}>
        <Input
          id="email-subject"
          aria-invalid={!!errors.subject}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />
      </Field>
      <Field id="email-message" label="Pesan" error={errors.message}>
        <Textarea
          id="email-message"
          rows={15}
          aria-invalid={!!errors.message}
          value={message}
          onChange={(e) => setEdited(e.target.value)}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={attachPdf}
          onChange={(e) => setAttachPdf(e.target.checked)}
        />
        Lampirkan PDF penawaran {quote.number}
      </label>
      <p className="text-[13px] text-faint">
        Balasan pelanggan masuk ke email perusahaan di Pengaturan, atau ke emailmu kalau belum
        diisi.
      </p>
      {send.error ? (
        <p role="alert" className="text-sm text-err">
          {send.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={send.isPending} onClick={onDone}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={send.isPending}>
          <Send aria-hidden="true" />
          {send.isPending ? 'Mengirim…' : 'Kirim email'}
        </Button>
      </div>
    </form>
  )
}
