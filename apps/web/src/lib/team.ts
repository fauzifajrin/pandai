import {
  type AssignableRole,
  assignableRoles,
  type Role,
  roleInfo,
} from '@fabrikasi/core/permissions'
import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'
import { whatsappUrl } from './utils'

export const teamQuery = queryOptions({
  queryKey: ['team'],
  queryFn: async () => (await ok(client.api.team.$get())).json(),
})

export const roleLabel = (role: string) => roleInfo[role as Role]?.label ?? role

/** Roles that can be given from the app, with what each may do. Ownership is not transferable here. */
export const roleOptions = assignableRoles.map((value) => ({ value, ...roleInfo[value] }))

export const asAssignableRole = (value: unknown): AssignableRole | undefined =>
  assignableRoles.find((r) => r === value)

export const roleName = (role: string | null) =>
  (role ?? 'member')
    .split(',')
    .map((r) => roleLabel(r.trim()))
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
