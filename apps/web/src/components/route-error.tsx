import { useQueryClient } from '@tanstack/react-query'
import { type ErrorComponentProps, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ApiError, isTenantAccessError, showTenant } from '@/lib/api'
import { authClient } from '@/lib/auth'

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card role="alert" className="mx-auto my-8 grid max-w-[480px] gap-3 p-6">
      <h1 className="text-lg font-semibold tracking-[-0.01em]">{title}</h1>
      <div className="grid gap-4 text-sm text-muted-foreground">{children}</div>
    </Card>
  )
}

/**
 * A screen's code failed to load. After a deploy, a page opened earlier asks for
 * build files whose names have changed; loading the page again picks up the new ones.
 */
const isStaleBuild = (error: unknown) =>
  error instanceof Error &&
  /dynamically imported module|importing a module script failed|not a valid javascript mime type|unable to preload css|failed to load module script/i.test(
    error.message,
  )

const reloadedKey = 'fabrikasi:reloaded-for-update'

function NewVersion() {
  // Reload once by itself; if that didn't help within half a minute, leave it to the button.
  useEffect(() => {
    try {
      const last = Number(sessionStorage.getItem(reloadedKey) ?? 0)
      if (Date.now() - last < 30_000) return
      sessionStorage.setItem(reloadedKey, String(Date.now()))
    } catch {
      return
    }
    window.location.reload()
  }, [])
  return (
    <Message title="Aplikasi baru saja diperbarui">
      <p>Muat ulang halaman ini supaya memakai versi terbaru.</p>
      <Button variant="primary" onClick={() => window.location.reload()}>
        Muat ulang
      </Button>
    </Message>
  )
}

/** Shown in place of a route whose loader or render failed. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)

  if (isTenantAccessError(error)) {
    return (
      <Message title="Akses ke usaha ini sudah dicabut">
        <p>Kamu bukan anggota usaha ini lagi. Lanjutkan dengan usaha lain milikmu.</p>
        <Button
          variant="primary"
          disabled={pending}
          onClick={async () => {
            setPending(true)
            // With no active tenant, the app layout picks another one or starts onboarding.
            await authClient.organization.setActive({ organizationId: null })
            showTenant(null)
            queryClient.clear()
            await navigate({ to: '/dashboard' })
          }}
        >
          Lanjut
        </Button>
      </Message>
    )
  }

  if (error instanceof ApiError && error.code === 'platform_admin_only') {
    return (
      <Message title="Khusus admin platform">
        <p>Halaman ini hanya untuk tim Pandai yang mengelola semua tenant.</p>
        <Link to="/dashboard" className={buttonVariants()}>
          Ke dashboard
        </Link>
      </Message>
    )
  }

  if (error instanceof ApiError && error.status === 403) {
    return (
      <Message title="Tidak ada akses">
        <p>
          Peranmu di usaha ini tidak bisa membuka halaman ini. Minta pemilik atau admin mengubah
          peranmu kalau kamu memerlukannya.
        </p>
        <Link to="/dashboard" className={buttonVariants()}>
          Ke dashboard
        </Link>
      </Message>
    )
  }

  if (error instanceof ApiError && error.status === 404) {
    return (
      <Message title="Data tidak ditemukan">
        <p>{error.message}. Mungkin sudah dihapus atau link-nya salah.</p>
        <Link to="/dashboard" className={buttonVariants()}>
          Ke dashboard
        </Link>
      </Message>
    )
  }

  // The data moved on since the page that led here was drawn (e.g. a quote billed
  // directly can't become a project): say why, and go back to a list drawn afresh.
  if (error instanceof ApiError && error.status === 409) {
    return (
      <Message title="Tidak bisa dilanjutkan">
        <p>{error.message}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={async () => {
              await queryClient.invalidateQueries()
              router.history.back()
            }}
          >
            Kembali
          </Button>
          <Link to="/dashboard" className={buttonVariants()}>
            Ke dashboard
          </Link>
        </div>
      </Message>
    )
  }

  if (isStaleBuild(error)) return <NewVersion />

  // Busy or unreachable for a moment: still signed in, so stay here and retry.
  if (
    error instanceof ApiError &&
    (error.code === 'rate_limited' ||
      error.code === 'offline' ||
      error.code === 'session_unavailable')
  ) {
    return (
      <Message title={error.code === 'offline' ? 'Koneksi terputus' : 'Server sedang sibuk'}>
        <p>{error.message}</p>
        <Button
          variant="primary"
          onClick={async () => {
            reset()
            await router.invalidate()
          }}
        >
          Coba lagi
        </Button>
      </Message>
    )
  }

  return (
    <Message title="Terjadi kesalahan">
      <p>{(error instanceof Error && error.message) || 'Halaman ini gagal dimuat.'}</p>
      <Button
        onClick={async () => {
          reset()
          await router.invalidate()
        }}
      >
        Coba lagi
      </Button>
    </Message>
  )
}
