import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { announceTenant, client, ok } from '@/lib/api'
import { authClient, authErrorMessage } from '@/lib/auth'

export const Route = createFileRoute('/onboarding')({
  beforeLoad: async () => {
    const { data } = await authClient.getSession()
    if (!data) throw redirect({ to: '/login' })
  },
  component: OnboardingPage,
})

/** URL-safe, unique enough to avoid collisions between workshops with the same name. */
function slugify(name: string) {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return `${base || 'usaha'}-${crypto.randomUUID().slice(0, 6)}`
}

function OnboardingPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // Each account gets one free trial, on its first business.
  const { data: trial } = useQuery({
    queryKey: ['account', 'trial'],
    queryFn: async () => (await ok(client.api.account.trial.$get())).json(),
  })
  const noTrial = trial?.trialAvailable === false

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!name) return
    setPending(true)
    setError(null)
    const { data, error } = await authClient.organization.create({ name, slug: slugify(name) })
    setPending(false)
    if (error) return setError(authErrorMessage(error))
    // The new business becomes the active tenant; drop data cached from another one, in any tab.
    if (data) announceTenant(data.id)
    queryClient.clear()
    // Without a trial the business can't be used until a plan is paid.
    await navigate({ to: noTrial ? '/pengaturan/langganan' : '/mulai' })
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">Daftarkan usaha Anda</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Nama ini muncul di penawaran, invoice, dan surat jalan. Bisa diubah nanti di pengaturan.
          </p>
          <form onSubmit={onSubmit} className="mt-6 grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="name">Nama usaha</Label>
              <Input id="name" name="name" placeholder="CV Logam Prima" autoFocus required />
            </div>
            {noTrial ? (
              <p role="note" className="rounded-md bg-warn-bg px-3 py-2 text-[13px] text-warn">
                Akun ini sudah pernah memakai masa coba gratis, jadi usaha baru ini tidak mendapat
                masa coba. Setelah dibuat, pilih paket dan bayar di Pengaturan → Langganan supaya
                usaha ini bisa dipakai.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-[13px] text-err">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" disabled={pending} className="w-full">
              {pending ? 'Menyiapkan…' : 'Lanjut'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}
