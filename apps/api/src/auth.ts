import { type AuditEntry, recordAudit } from '@fabrikasi/core'
import { ac, authRoles } from '@fabrikasi/core/auth-access'
import { schema, withTenant } from '@fabrikasi/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins/organization'
import { db } from './db'
import { env, googleEnabled } from './env'
import { authRequest } from './request-context'

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  basePath: '/api/auth',
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  socialProviders: googleEnabled
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID ?? '',
          clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
          prompt: 'select_account',
        },
      }
    : {},
  // A Google sign-in with the same verified email joins the password account.
  account: { accountLinking: { enabled: true, trustedProviders: ['google'] } },
  // An organization is a tenant (one CV / workshop). A user can belong to several.
  plugins: [
    organization({
      // App permissions per role live in @fabrikasi/core/permissions; these only
      // let Better Auth accept the custom roles when inviting or changing a member.
      ac,
      roles: authRoles,
      // No email provider yet: the inviter shares the invitation link (copy or WhatsApp).
      invitationExpiresIn: 7 * 24 * 60 * 60,
      cancelPendingInvitationsOnReInvite: true,
      // Team changes go through Better Auth, outside the audit trigger's reach.
      organizationHooks: {
        afterUpdateMemberRole: async ({ member, previousRole, user, organization }) =>
          logTeamChange(organization.id, {
            action: 'update',
            entity: 'member',
            entityId: member.id,
            label: user.name || user.email,
            changes: { role: [previousRole, member.role] },
          }),
        afterRemoveMember: async ({ member, user, organization }) =>
          logTeamChange(organization.id, {
            action: 'delete',
            entity: 'member',
            entityId: member.id,
            label: user.name || user.email,
            changes: { email: user.email, role: member.role },
          }),
        afterAcceptInvitation: async ({ member, user, organization }) =>
          logTeamChange(
            organization.id,
            {
              action: 'insert',
              entity: 'member',
              entityId: member.id,
              label: user.name || user.email,
              changes: { email: user.email, role: member.role },
            },
            user,
          ),
        afterCreateInvitation: async ({ invitation, inviter, organization }) =>
          logTeamChange(
            organization.id,
            {
              action: 'insert',
              entity: 'invitation',
              entityId: invitation.id,
              label: invitation.email,
              changes: { email: invitation.email, role: invitation.role },
            },
            inviter,
          ),
        afterCancelInvitation: async ({ invitation, cancelledBy, organization }) =>
          logTeamChange(
            organization.id,
            {
              action: 'delete',
              entity: 'invitation',
              entityId: invitation.id,
              label: invitation.email,
              changes: { email: invitation.email, role: invitation.role },
            },
            cancelledBy,
          ),
      },
    }),
  ],
  telemetry: { enabled: false },
})

export type Session = typeof auth.$Infer.Session

/**
 * Writes a team change to the tenant's audit log. The actor is the signed-in
 * user of the request, unless the hook already knows who acted.
 */
async function logTeamChange(
  tenantId: string,
  entry: Omit<AuditEntry, 'actor'>,
  knownActor?: { id: string; name: string },
) {
  let actor = knownActor ?? null
  const headers = authRequest.getStore()
  if (!actor && headers) {
    const session = await auth.api.getSession({ headers })
    actor = session ? { id: session.user.id, name: session.user.name } : null
  }
  await withTenant(db, tenantId, (tx) =>
    recordAudit(tx, { ...entry, actor: actor && { id: actor.id, name: actor.name } }),
  )
}
