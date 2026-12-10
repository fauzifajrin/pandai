import { createFileRoute } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { TwoFactorCard } from '@/components/two-factor-card'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { authClient, authErrorMessage } from '@/lib/auth'

export const Route = createFileRoute('/_app/akun')({
  component: AccountPage,
})

function AccountPage() {
  const { data } = authClient.useSession()
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    const currentPassword = String(form.get('currentPassword') ?? '')
    const newPassword = String(form.get('newPassword') ?? '')
    if (newPassword !== String(form.get('confirmPassword') ?? '')) {
      return setResult({ ok: false, message: 'Konfirmasi password baru tidak sama.' })
    }
    setPending(true)
    setResult(null)
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    })
    setPending(false)
    if (error) return setResult({ ok: false, message: authErrorMessage(error) ?? '' })
    formEl.reset()
    setResult({
      ok: true,
      message: 'Password sudah diganti. Perangkat lain yang masih masuk otomatis keluar.',
    })
  }

  return (
    <div className="mx-auto max-w-[560px]">
      <PageHeader
        title="Akun saya"
        description={`${data?.user.name ?? ''} · ${data?.user.email ?? ''}`}
      />
      <Card>
        <CardHeader className="block">
          <CardTitle>Ganti password</CardTitle>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Minimal 8 karakter. Setelah diganti, perangkat lain yang masih masuk akan keluar.
          </p>
        </CardHeader>
        <form onSubmit={onSubmit} className="grid gap-4 p-5">
          <Field id="currentPassword" label="Password sekarang">
            <Input
              id="currentPassword"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <Field id="newPassword" label="Password baru">
            <Input
              id="newPassword"
              name="newPassword"
              type="password"
              minLength={8}
              autoComplete="new-password"
              required
            />
          </Field>
          <Field id="confirmPassword" label="Ulangi password baru">
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              minLength={8}
              autoComplete="new-password"
              required
            />
          </Field>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p
              aria-live="polite"
              role={result && !result.ok ? 'alert' : undefined}
              className={`mr-auto text-sm ${result?.ok ? 'text-ok' : 'text-err'}`}
            >
              {result?.message}
            </p>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? 'Menyimpan…' : 'Ganti password'}
            </Button>
          </div>
        </form>
      </Card>
      <TwoFactorCard />
    </div>
  )
}
