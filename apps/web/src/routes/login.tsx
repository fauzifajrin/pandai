import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient, authErrorMessage, safeRedirect } from '@/lib/auth'

export const Route = createFileRoute('/login')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { redirect?: string; email?: string; mode?: 'signup' } => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
    ...(typeof search.email === 'string' ? { email: search.email } : {}),
    ...(search.mode === 'signup' ? { mode: 'signup' as const } : {}),
  }),
  component: LoginPage,
})

function LoginPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const [mode, setMode] = useState<'signin' | 'signup'>(search.mode ?? 'signin')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')
    setPending(true)
    setError(null)
    const { error } =
      mode === 'signin'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ name: String(form.get('name') ?? ''), email, password })
    setPending(false)
    if (error) return setError(authErrorMessage(error))
    await navigate({ href: safeRedirect(search.redirect) })
  }

  const signup = mode === 'signup'

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">
            {signup ? 'Buat akun' : 'Masuk'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {signup
              ? 'Satu akun bisa dipakai untuk beberapa usaha.'
              : 'Kelola penawaran, proyek, dan tagihan bengkel Anda.'}
          </p>
          <form onSubmit={onSubmit} className="mt-6 grid gap-4">
            {signup ? (
              <div className="grid gap-1.5">
                <Label htmlFor="name">Nama lengkap</Label>
                <Input id="name" name="name" autoComplete="name" required />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={search.email}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                minLength={8}
                autoComplete={signup ? 'new-password' : 'current-password'}
                required
              />
            </div>
            {error ? (
              <p role="alert" className="text-[13px] text-err">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" disabled={pending} className="w-full">
              {pending ? 'Memproses…' : signup ? 'Buat akun' : 'Masuk'}
            </Button>
          </form>
        </Card>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {signup ? 'Sudah punya akun? ' : 'Belum punya akun? '}
          <button
            type="button"
            className="cursor-pointer font-medium text-accent-foreground hover:underline"
            onClick={() => {
              setMode(signup ? 'signin' : 'signup')
              setError(null)
            }}
          >
            {signup ? 'Masuk' : 'Daftar'}
          </button>
        </p>
      </div>
    </div>
  )
}
