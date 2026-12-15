import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Logo } from '@/components/logo'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { clearQuoteDrafts } from '@/lib/assistant'
import { authCall, authClient } from '@/lib/auth'
import { formatTimestampDate } from '@/lib/quotes'
import { roleName } from '@/lib/team'

export const Route = createFileRoute('/undangan/$id')({
  loader: async ({ params }) =>
    (await ok(client.api.invitations[':id'].$get({ param: { id: params.id } }))).json(),
  component: InvitationPage,
})

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">{title}</h1>
          <div className="mt-2 grid gap-4 text-sm text-muted-foreground">{children}</div>
        </Card>
      </div>
    </div>
  )
}

function InvitationPage() {
  const invitation = Route.useLoaderData()
  const { id } = Route.useParams()
  const { data: session, isPending } = authClient.useSession()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const here = `/undangan/${id}`

  const accept = useMutation({
    mutationFn: () => authCall(authClient.organization.acceptInvitation({ invitationId: id })),
    onSuccess: async () => {
      // The invited tenant is now active: drop anything cached from another tenant.
      queryClient.clear()
      await navigate({ to: '/dashboard' })
    },
  })
  const reject = useMutation({
    mutationFn: () => authCall(authClient.organization.rejectInvitation({ invitationId: id })),
  })

  if (!invitation.valid) {
    return (
      <Shell title="Undangan tidak berlaku">
        <p>
          Link ini sudah dipakai, dibatalkan, atau kedaluwarsa. Minta undangan baru ke admin usaha
          kamu.
        </p>
        <Link to="/dashboard" className={buttonVariants({ className: 'w-full' })}>
          Ke beranda
        </Link>
      </Shell>
    )
  }

  if (reject.isSuccess) {
    return (
      <Shell title="Undangan ditolak">
        <p>Kamu tidak bergabung ke {invitation.organizationName}.</p>
        <Link to="/dashboard" className={buttonVariants({ className: 'w-full' })}>
          Ke beranda
        </Link>
      </Shell>
    )
  }

  const summary = (
    <p>
      <span className="font-medium text-foreground">{invitation.inviterName}</span> mengundang kamu
      bergabung ke{' '}
      <span className="font-medium text-foreground">{invitation.organizationName}</span> sebagai{' '}
      <span className="font-medium text-foreground">{roleName(invitation.role)}</span>. Berlaku
      sampai {formatTimestampDate(invitation.expiresAt)}.
    </p>
  )
  const loginSearch = { redirect: here, email: invitation.email }

  if (isPending) return <Shell title="Undangan bergabung">{summary}</Shell>

  if (!session) {
    return (
      <Shell title="Undangan bergabung">
        {summary}
        <p>
          Undangan ini untuk <span className="font-medium text-foreground">{invitation.email}</span>
          . Daftar atau masuk dengan email itu untuk menerima.
        </p>
        <div className="grid gap-2">
          <Link
            to="/login"
            search={{ ...loginSearch, mode: 'signup' }}
            className={buttonVariants({ variant: 'primary', className: 'w-full' })}
          >
            Buat akun
          </Link>
          <Link
            to="/login"
            search={loginSearch}
            className={buttonVariants({ className: 'w-full' })}
          >
            Saya sudah punya akun
          </Link>
        </div>
      </Shell>
    )
  }

  if (session.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
    return (
      <Shell title="Undangan untuk akun lain">
        {summary}
        <p>
          Kamu masuk sebagai{' '}
          <span className="font-medium text-foreground">{session.user.email}</span>, tapi undangan
          ini untuk <span className="font-medium text-foreground">{invitation.email}</span>.
        </p>
        <Button
          className="w-full"
          onClick={async () => {
            await authClient.signOut()
            queryClient.clear()
            clearQuoteDrafts()
            await navigate({ to: '/login', search: loginSearch })
          }}
        >
          Keluar dan masuk dengan {invitation.email}
        </Button>
      </Shell>
    )
  }

  const error = accept.error ?? reject.error
  return (
    <Shell title="Undangan bergabung">
      {summary}
      {error ? (
        <p role="alert" className="text-err">
          {error.message}
        </p>
      ) : null}
      <div className="grid gap-2">
        <Button
          variant="primary"
          className="w-full"
          disabled={accept.isPending || reject.isPending}
          onClick={() => accept.mutate()}
        >
          {accept.isPending ? 'Memproses…' : `Gabung ke ${invitation.organizationName}`}
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          disabled={accept.isPending || reject.isPending}
          onClick={() => reject.mutate()}
        >
          Tolak undangan
        </Button>
      </div>
    </Shell>
  )
}
