import type { AssignableRole } from '@fabrikasi/core/permissions'
import { plans } from '@fabrikasi/core/plans'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { MessageCircle, ShieldCheck, UserMinus, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { CopyButton } from '@/components/copy-button'
import { Field } from '@/components/form-field'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { authCall, authClient } from '@/lib/auth'
import { billingQuery } from '@/lib/billing'
import { formatTimestamp, formatTimestampDate } from '@/lib/quotes'
import {
  asAssignableRole,
  invitationLink,
  roleLabel,
  roleName,
  roleOptions,
  teamQuery,
  whatsappShareUrl,
} from '@/lib/team'
import { initials } from '@/lib/utils'

export const Route = createFileRoute('/_app/pengaturan/pengguna')({
  loader: ({ context }) => context.queryClient.ensureQueryData(teamQuery),
  component: TeamPage,
})

type Invite = { id: string; email: string; role: string | null }

function TeamPage() {
  const { data: team } = useSuspenseQuery(teamQuery)
  const { data: billing } = useQuery(billingQuery)
  const queryClient = useQueryClient()
  // The sidebar's head count comes from `me`.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['team'] }),
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    ])
  const [created, setCreated] = useState<Invite | null>(null)

  const invite = useMutation({
    mutationFn: (input: { email: string; role: AssignableRole }) =>
      authCall(authClient.organization.inviteMember(input)),
    onSuccess: async (invitation) => {
      setCreated({ id: invitation.id, email: invitation.email, role: invitation.role })
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['billing'] })
    },
  })
  const updateRole = useMutation({
    mutationFn: (input: { memberId: string; role: AssignableRole }) =>
      authCall(authClient.organization.updateMemberRole(input)),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: (memberId: string) =>
      authCall(authClient.organization.removeMember({ memberIdOrEmail: memberId })),
    onSettled: refresh,
  })
  const cancel = useMutation({
    mutationFn: (invitationId: string) =>
      authCall(authClient.organization.cancelInvitation({ invitationId })),
    onSuccess: (_data, invitationId) => {
      if (created?.id === invitationId) setCreated(null)
    },
    onSettled: refresh,
  })

  function onInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const role = asAssignableRole(form.get('role'))
    if (!email || !role) return
    invite.mutate({ email, role }, { onSuccess: () => (event.target as HTMLFormElement).reset() })
  }

  const actionError = updateRole.error ?? remove.error ?? cancel.error
  const share = (i: Invite) => ({ ...i, organizationName: team.organizationName })

  return (
    <div className="grid grid-cols-1 gap-6">
      {team.canManage ? (
        <Card>
          <CardHeader className="block">
            <CardTitle>Undang pengguna</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Buat link undangan, lalu kirim lewat WhatsApp atau salin. Link berlaku 7 hari.
            </p>
            {billing ? (
              <p className="mt-1 text-[13px] text-muted-foreground">
                Paket {plans[billing.state.plan].name}:{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {billing.usage.users + billing.usage.pendingInvites} dari {billing.limits.users}
                </span>{' '}
                pengguna terpakai, termasuk undangan.
              </p>
            ) : null}
          </CardHeader>
          <form
            onSubmit={onInvite}
            className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-start"
          >
            <Field id="invite-email" label="Email" error={invite.error?.message}>
              <Input
                id="invite-email"
                name="email"
                type="email"
                autoComplete="off"
                placeholder="nama@contoh.com"
                required
              />
            </Field>
            <Field id="invite-role" label="Peran">
              <Select id="invite-role" name="role" defaultValue="viewer">
                {roleOptions.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" disabled={invite.isPending} className="sm:mt-6">
              {invite.isPending ? 'Membuat…' : 'Buat undangan'}
            </Button>
            <ul className="grid gap-0.5 text-[13px] text-faint sm:col-span-3">
              {roleOptions.map((r) => (
                <li key={r.value}>
                  <span className="font-medium text-muted-foreground">{r.label}:</span> {r.hint}
                </li>
              ))}
            </ul>
          </form>
          {created ? (
            <div className="grid gap-3 border-t border-divider bg-ok-bg/40 px-5 py-4">
              <p className="text-sm">
                Undangan untuk <span className="font-medium">{created.email}</span> siap. Kirim link
                ini ke orangnya:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  readOnly
                  value={invitationLink(created.id)}
                  aria-label="Link undangan"
                  className="min-w-0 flex-1 font-mono text-[13px]"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <CopyButton text={invitationLink(created.id)} />
                <a
                  href={whatsappShareUrl(share(created))}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ size: 'sm' })}
                >
                  <MessageCircle aria-hidden="true" />
                  Kirim via WhatsApp
                </a>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {actionError ? (
        <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {actionError.message}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Anggota</CardTitle>
          <span className="text-[13px] text-muted-foreground">{team.members.length} orang</span>
        </CardHeader>
        <ul className="divide-y divide-divider">
          {team.members.map((m) => {
            const isMe = m.userId === team.me
            const isOwner = m.role.split(',').includes('owner')
            const editable = team.canManage && !isMe && !isOwner
            // Members from before the current roles (e.g. "Staf") keep theirs until changed.
            const legacy = asAssignableRole(m.role) ? null : m.role
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="flex size-9 flex-none items-center justify-center rounded-full bg-accent-tint text-xs font-semibold text-accent-foreground">
                  {initials(m.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {m.name}
                    {isMe ? <span className="font-normal text-faint"> (kamu)</span> : null}
                    {m.twoFactor ? (
                      <Badge tone="ok" className="ml-2 gap-1 align-[1px]">
                        <ShieldCheck className="size-3" aria-hidden="true" />
                        2FA
                      </Badge>
                    ) : null}
                  </div>
                  <div className="truncate text-[13px] text-muted-foreground">
                    {m.email} · sejak {formatTimestampDate(m.joinedAt)}
                  </div>
                </div>
                {editable ? (
                  <>
                    <Select
                      aria-label={`Peran ${m.name}`}
                      value={m.role}
                      disabled={updateRole.isPending}
                      onChange={(e) => {
                        const role = asAssignableRole(e.target.value)
                        if (role) updateRole.mutate({ memberId: m.id, role })
                      }}
                      className="w-32"
                    >
                      {legacy ? (
                        <option value={legacy} disabled>
                          {roleLabel(legacy)}
                        </option>
                      ) : null}
                      {roleOptions.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Keluarkan ${m.name}`}
                      title="Keluarkan"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm(`Keluarkan ${m.name} dari usaha ini?`))
                          remove.mutate(m.id)
                      }}
                    >
                      <UserMinus />
                    </Button>
                  </>
                ) : (
                  <Badge tone={isOwner ? 'info' : 'neutral'}>{roleName(m.role)}</Badge>
                )}
              </li>
            )
          })}
        </ul>
      </Card>

      {team.invitations.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Undangan tertunda</CardTitle>
            <span className="text-[13px] text-muted-foreground">
              {team.invitations.length} undangan
            </span>
          </CardHeader>
          <ul className="divide-y divide-divider">
            {team.invitations.map(({ id, ...i }) => (
              // Without team.manage the server leaves out the id: it is the link's secret.
              <li key={id ?? i.email} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span className="truncate">{i.email}</span>
                    <Badge>{roleName(i.role)}</Badge>
                  </div>
                  <div className="text-[13px] text-muted-foreground">
                    Berlaku s.d. {formatTimestampDate(i.expiresAt)} · diundang oleh {i.invitedBy}
                  </div>
                </div>
                {team.canManage && id ? (
                  <div className="flex flex-wrap gap-2">
                    <CopyButton text={invitationLink(id)} />
                    <a
                      href={whatsappShareUrl(share({ ...i, id }))}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonVariants({ size: 'sm' })}
                    >
                      <MessageCircle aria-hidden="true" />
                      WhatsApp
                    </a>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(id)}
                    >
                      <X aria-hidden="true" />
                      Batalkan
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {team.canManage && !team.isSupport ? <SupportAccess until={team.supportAccessUntil} /> : null}
    </div>
  )
}

/**
 * The tenant lets the Fabrikasi support team in, for a day or a week, and can
 * take it back. Everything support does is logged under their name.
 */
function SupportAccess({ until }: { until: string | null }) {
  const queryClient = useQueryClient()
  const set = useMutation({
    mutationFn: async (hours: 0 | 24 | 168) =>
      (await ok(client.api.team['support-access'].$put({ json: { hours } }))).json(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['team'] }),
  })
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-faint" aria-hidden="true" />
          Akses tim support Fabrikasi
        </CardTitle>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Tim support hanya bisa masuk ke data usahamu kalau diizinkan di sini. Semua yang mereka
          ubah tercatat di log aktivitas.
        </p>
      </CardHeader>
      <div className="flex flex-wrap items-center gap-3 p-5 text-sm">
        {until ? (
          <>
            <Badge tone="ok">Diizinkan sampai {formatTimestamp(until)}</Badge>
            <Button size="sm" disabled={set.isPending} onClick={() => set.mutate(0)}>
              Cabut izin
            </Button>
          </>
        ) : (
          <>
            <span className="text-muted-foreground">Belum diizinkan.</span>
            <Button size="sm" disabled={set.isPending} onClick={() => set.mutate(24)}>
              Izinkan 24 jam
            </Button>
            <Button size="sm" disabled={set.isPending} onClick={() => set.mutate(168)}>
              Izinkan 7 hari
            </Button>
          </>
        )}
        {set.error ? <span className="w-full text-err">{set.error.message}</span> : null}
      </div>
    </Card>
  )
}
