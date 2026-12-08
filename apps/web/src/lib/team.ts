import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'
import { whatsappUrl } from './utils'

export const teamQuery = queryOptions({
  queryKey: ['team'],
  queryFn: async () => (await ok(client.api.team.$get())).json(),
})

export const roleLabel: Record<string, string> = {
  owner: 'Pemilik',
  admin: 'Admin',
  member: 'Staf',
}

/** Roles that can be given from the app. Ownership is not transferable here yet. */
export const assignableRoles = [
  { value: 'member', label: 'Staf', hint: 'Membuat penawaran dan mengelola data' },
  { value: 'admin', label: 'Admin', hint: 'Juga mengubah pengaturan dan mengundang pengguna' },
] as const

export const roleName = (role: string | null) =>
  (role ?? 'member')
    .split(',')
    .map((r) => roleLabel[r.trim()] ?? r)
    .join(', ')

export const invitationLink = (id: string) => `${window.location.origin}/undangan/${id}`

export function whatsappShareUrl(invite: {
  id: string
  email: string
  role: string | null
  organizationName: string
}) {
  const text =
    `Halo, kamu diundang bergabung ke ${invite.organizationName} di Fabrikasi sebagai ` +
    `${roleName(invite.role)}. Buka link ini lalu daftar/masuk pakai email ${invite.email}:\n` +
    invitationLink(invite.id)
  return whatsappUrl(text)
}
