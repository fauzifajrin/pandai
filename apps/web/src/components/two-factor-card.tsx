import { useQuery } from '@tanstack/react-query'
import { Download, ShieldCheck } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { encode } from 'uqr'
import { CopyButton } from '@/components/copy-button'
import { Field } from '@/components/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { authCall, authClient, authErrorMessage } from '@/lib/auth'

type Step =
  | { kind: 'idle' }
  | { kind: 'password'; action: 'enable' | 'disable' | 'codes' }
  | { kind: 'setup'; totpURI: string; backupCodes: string[] }
  | { kind: 'codes'; backupCodes: string[] }

const passwordCopy = {
  enable: { hint: 'Masukkan password untuk mulai mengaktifkan 2FA.', submit: 'Lanjut' },
  disable: { hint: 'Masukkan password untuk mematikan 2FA.', submit: 'Matikan 2FA' },
  codes: {
    hint: 'Kode cadangan lama tidak berlaku lagi setelah dibuat yang baru.',
    submit: 'Buat kode baru',
  },
}

/** Optional two-factor sign-in for the signed-in user: an authenticator app plus backup codes. */
export function TwoFactorCard() {
  const { data: session } = authClient.useSession()
  const accounts = useQuery({
    queryKey: ['auth', 'accounts'],
    queryFn: () => authCall(authClient.listAccounts()),
  })
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enabled = Boolean(session?.user.twoFactorEnabled)
  const hasPassword = accounts.data?.some((a) => a.providerId === 'credential')

  const run = async (fn: () => Promise<void>) => {
    setPending(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan. Coba lagi.')
    } finally {
      setPending(false)
    }
  }

  const onPassword =
    (action: 'enable' | 'disable' | 'codes') => (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const password = String(new FormData(e.currentTarget).get('password') ?? '')
      void run(async () => {
        if (action === 'enable') {
          const data = await authCall(authClient.twoFactor.enable({ password }))
          if (!('totpURI' in data) || !data.totpURI) throw new Error('Gagal menyiapkan 2FA.')
          setStep({ kind: 'setup', totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] })
        } else if (action === 'disable') {
          await authCall(authClient.twoFactor.disable({ password }))
          setStep({ kind: 'idle' })
        } else {
          const data = await authCall(authClient.twoFactor.generateBackupCodes({ password }))
          setStep({ kind: 'codes', backupCodes: data.backupCodes })
        }
      })
    }

  const onConfirm = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/\s/g, '')
    void run(async () => {
      const { error } = await authClient.twoFactor.verifyTotp({ code })
      if (error) throw new Error(authErrorMessage(error) ?? undefined)
      setStep({ kind: 'idle' })
    })
  }

  const cancel = () => {
    setStep({ kind: 'idle' })
    setError(null)
  }

  return (
    <Card className="mt-5">
      <CardHeader className="block">
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Verifikasi dua langkah (2FA)</CardTitle>
          {enabled ? (
            <Badge tone="ok" className="gap-1">
              <ShieldCheck className="size-3" aria-hidden="true" />
              Aktif
            </Badge>
          ) : (
            <Badge>Belum aktif</Badge>
          )}
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Setelah password, masuk juga butuh kode 6 digit dari aplikasi authenticator di HP (Google
          Authenticator, Microsoft Authenticator, atau Authy). Disarankan untuk pemilik usaha.
        </p>
      </CardHeader>

      <div className="p-5">
        {accounts.isPending ? null : !hasPassword ? (
          <p className="text-sm text-muted-foreground">
            Akun ini masuk dengan Google, jadi verifikasi dua langkahnya diatur di akun Google kamu.
          </p>
        ) : step.kind === 'password' ? (
          <form onSubmit={onPassword(step.action)} className="grid gap-4">
            <Field id="tfa-password" label="Password" hint={passwordCopy[step.action].hint}>
              <Input
                id="tfa-password"
                name="password"
                type="password"
                autoComplete="current-password"
                autoFocus
                required
              />
            </Field>
            <Actions error={error}>
              <Button variant="ghost" onClick={cancel}>
                Batal
              </Button>
              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? 'Memeriksa…' : passwordCopy[step.action].submit}
              </Button>
            </Actions>
          </form>
        ) : step.kind === 'setup' ? (
          <div className="grid gap-6">
            <section aria-labelledby="tfa-scan">
              <h3 id="tfa-scan" className="text-sm font-semibold">
                1. Scan QR ini di aplikasi authenticator
              </h3>
              <div className="mt-3 flex flex-wrap items-start gap-5">
                <QrCode text={step.totpURI} />
                <div className="min-w-0 flex-1 basis-56 text-[13px] text-muted-foreground">
                  Tidak bisa scan? Pilih “Masukkan kunci” di aplikasi, lalu ketik kunci ini:
                  <div
                    id="tfa-secret"
                    className="mt-2 font-mono text-sm break-words text-foreground"
                  >
                    {secretOf(step.totpURI)}
                  </div>
                </div>
              </div>
            </section>
            <section aria-labelledby="tfa-backup">
              <h3 id="tfa-backup" className="text-sm font-semibold">
                2. Simpan kode cadangan
              </h3>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Kalau HP hilang, masuk pakai salah satu kode ini. Tiap kode hanya bisa dipakai
                sekali. Simpan di tempat aman, jangan di HP yang sama.
              </p>
              <BackupCodes codes={step.backupCodes} />
            </section>
            <section aria-labelledby="tfa-confirm">
              <h3 id="tfa-confirm" className="text-sm font-semibold">
                3. Masukkan kode dari aplikasi
              </h3>
              <form onSubmit={onConfirm} className="mt-3 grid gap-4">
                <Field id="tfa-code" label="Kode 6 digit">
                  <Input
                    id="tfa-code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\s*(\d\s*){6}"
                    maxLength={7}
                    required
                    className="max-w-40 text-base tracking-[0.2em] tabular-nums"
                  />
                </Field>
                <Actions error={error}>
                  <Button variant="ghost" onClick={cancel}>
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" disabled={pending}>
                    {pending ? 'Memeriksa…' : 'Aktifkan 2FA'}
                  </Button>
                </Actions>
              </form>
            </section>
          </div>
        ) : step.kind === 'codes' ? (
          <div>
            <p className="text-[13px] text-muted-foreground">
              Kode cadangan baru. Yang lama sudah tidak berlaku.
            </p>
            <BackupCodes codes={step.backupCodes} />
            <div className="mt-4 flex justify-end">
              <Button variant="primary" onClick={cancel}>
                Sudah disimpan
              </Button>
            </div>
          </div>
        ) : enabled ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-muted-foreground">
              Saat masuk dengan password, kamu akan diminta kode dari aplikasi.
            </p>
            <Button size="sm" onClick={() => setStep({ kind: 'password', action: 'codes' })}>
              Buat kode cadangan baru
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStep({ kind: 'password', action: 'disable' })}
            >
              Matikan 2FA
            </Button>
          </div>
        ) : (
          <Button variant="primary" onClick={() => setStep({ kind: 'password', action: 'enable' })}>
            <ShieldCheck aria-hidden="true" />
            Aktifkan 2FA
          </Button>
        )}
      </div>
    </Card>
  )
}

function Actions({ error, children }: { error: string | null; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <p role="alert" className="mr-auto text-sm text-err">
        {error}
      </p>
      {children}
    </div>
  )
}

/** The base32 key from an otpauth URI, in groups of four for typing by hand. */
const secretOf = (uri: string) =>
  (new URL(uri).searchParams.get('secret') ?? '').match(/.{1,4}/g)?.join(' ') ?? ''

function QrCode({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const { data } = encode(text, { ecc: 'M', border: 0 })
    let d = ''
    data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`
      })
    })
    return { path: d, size: data.length }
  }, [text])
  const pad = 2
  return (
    <svg
      role="img"
      aria-label="QR code untuk aplikasi authenticator"
      viewBox={`${-pad} ${-pad} ${size + pad * 2} ${size + pad * 2}`}
      className="size-44 flex-none rounded-lg border border-divider bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  )
}

function BackupCodes({ codes }: { codes: string[] }) {
  const text = codes.join('\n')
  return (
    <div className="mt-3">
      <ol className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg bg-background p-4 font-mono text-sm sm:grid-cols-3">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <CopyButton text={text} label="Salin semua" />
        <Button
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([`Kode cadangan Fabrikasi\n\n${text}\n`], { type: 'text/plain' }),
            )
            const a = document.createElement('a')
            a.href = url
            a.download = 'kode-cadangan-fabrikasi.txt'
            a.click()
            URL.revokeObjectURL(url)
          }}
        >
          <Download aria-hidden="true" />
          Unduh .txt
        </Button>
      </div>
    </div>
  )
}
