import { useQueryClient } from '@tanstack/react-query'
import { type ErrorComponentProps, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ApiError, isTenantAccessError } from '@/lib/api'
import { authClient } from '@/lib/auth'

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card role="alert" className="mx-auto my-8 grid max-w-[480px] gap-3 p-6">
      <h1 className="text-lg font-semibold tracking-[-0.01em]">{title}</h1>
      <div className="grid gap-4 text-sm text-muted-foreground">{children}</div>
    </Card>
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
            queryClient.clear()
            await navigate({ to: '/' })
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
        <p>Halaman ini hanya untuk tim Fabrikasi yang mengelola semua tenant.</p>
        <Link to="/" className={buttonVariants()}>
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
        <Link to="/" className={buttonVariants()}>
          Ke dashboard
        </Link>
      </Message>
    )
  }

  if (error instanceof ApiError && error.status === 404) {
    return (
      <Message title="Data tidak ditemukan">
        <p>{error.message}. Mungkin sudah dihapus atau link-nya salah.</p>
        <Link to="/" className={buttonVariants()}>
          Ke dashboard
        </Link>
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
