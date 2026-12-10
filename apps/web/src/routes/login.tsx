import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { client, ok } from '@/lib/api'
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
  const [challenge, setChallenge] = useState<TwoFactorMethod | null>(null)
  const { data: options } = useQuery({
    queryKey: ['auth-options'],
    queryFn: async () => (await ok(client.api['auth-options'].$get())).json(),
    staleTime: Number.POSITIVE_INFINITY,
  })

  async function signInWithGoogle() {
    setPending(true)
    setError(null)
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: safeRedirect(search.redirect),
    })
    // On success the browser is already on its way to Google.
    if (error) {
      setPending(false)
      setError(authErrorMessage(error))
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')
    setPending(true)
    setError(null)
    const { data, error } =
      mode === 'signin'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ name: String(form.get('name') ?? ''), email, password })
    setPending(false)
    if (error) return setError(authErrorMessage(error))
    // Two-factor accounts get no session yet: the code from their app comes first.
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) return setChallenge('totp')
    await navigate({ href: safeRedirect(search.redirect) })
  }

  if (challenge) {
    return (
      <AuthShell>
        <TwoFactorStep
          method={challenge}
          onMethod={setChallenge}
          onRestart={(message) => {
            setChallenge(null)
            setError(message)
          }}
          onDone={() => navigate({ href: safeRedirect(search.redirect) })}
        />
      </AuthShell>
    )
  }

  const signup = mode === 'signup'

  return (
    <AuthShell
      footer={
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
      }
    >
      <h1 className="text-xl font-semibold tracking-[-0.02em]">{signup ? 'Buat akun' : 'Masuk'}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {signup
          ? 'Satu akun bisa dipakai untuk beberapa usaha.'
          : 'Kelola penawaran, proyek, dan tagihan bengkel Anda.'}
      </p>
      {options?.google ? (
        <>
          <Button
            variant="default"
            className="mt-6 w-full"
            disabled={pending}
            onClick={() => void signInWithGoogle()}
          >
            <GoogleMark />
            Lanjut dengan Google
          </Button>
          <div className="mt-5 flex items-center gap-3 text-xs text-faint">
            <span className="h-px flex-1 bg-divider" />
            atau dengan email
            <span className="h-px flex-1 bg-divider" />
          </div>
        </>
      ) : null}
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
    </AuthShell>
  )
}

function AuthShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6">{children}</Card>
        {footer}
      </div>
    </div>
  )
}

type TwoFactorMethod = 'totp' | 'backup'

/** Second sign-in step for accounts with 2FA: a code from the authenticator app or a backup code. */
function TwoFactorStep({
  method,
  onMethod,
  onRestart,
  onDone,
}: {
  method: TwoFactorMethod
  onMethod: (method: TwoFactorMethod) => void
  onRestart: (message: string | null) => void
  onDone: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const backup = method === 'backup'

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const code = String(form.get('code') ?? '').trim()
    const trustDevice = form.get('trust') === 'on'
    setPending(true)
    setError(null)
    const { error } = backup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, ''), trustDevice })
    setPending(false)
    if (!error) return onDone()
    const message = authErrorMessage(error)
    // The 10-minute challenge is gone: start again from the password.
    if (
      error.code === 'INVALID_TWO_FACTOR_COOKIE' ||
      error.code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'
    ) {
      return onRestart(message)
    }
    setError(message)
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-[-0.02em]">Verifikasi dua langkah</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {backup
          ? 'Masukkan salah satu kode cadangan yang kamu simpan waktu mengaktifkan 2FA. Tiap kode hanya bisa dipakai sekali.'
          : 'Buka aplikasi authenticator di HP, lalu masukkan kode 6 digit untuk Fabrikasi.'}
      </p>
      <form key={method} onSubmit={onSubmit} className="mt-6 grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="code">{backup ? 'Kode cadangan' : 'Kode 6 digit'}</Label>
          <Input
            id="code"
            name="code"
            autoFocus
            required
            autoComplete="one-time-code"
            className="text-base tracking-[0.2em] tabular-nums"
            {...(backup
              ? { autoCapitalize: 'none', spellCheck: false, maxLength: 24 }
              : { inputMode: 'numeric' as const, pattern: '\\s*(\\d\\s*){6}', maxLength: 7 })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" name="trust" className="size-4 accent-primary" />
          Ingat perangkat ini 30 hari
        </label>
        {error ? (
          <p role="alert" className="text-[13px] text-err">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={pending} className="w-full">
          {pending ? 'Memeriksa…' : 'Verifikasi'}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
        <button
          type="button"
          className="cursor-pointer font-medium text-accent-foreground hover:underline"
          onClick={() => onMethod(backup ? 'totp' : 'backup')}
        >
          {backup ? 'Pakai kode dari aplikasi' : 'HP tidak ada? Pakai kode cadangan'}
        </button>
        <button
          type="button"
          className="cursor-pointer text-muted-foreground hover:text-foreground"
          onClick={() => onRestart(null)}
        >
          Kembali
        </button>
      </div>
    </>
  )
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-4">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}
