import {
  type AuditEntry,
  assertCanAddUser,
  DomainError,
  isPlatformAdmin,
  loadSubscription,
  recordAudit,
  startSubscription,
} from '@fabrikasi/core'
import { ac, authRoles } from '@fabrikasi/core/auth-access'
import { schema, type Tx, withTenant } from '@fabrikasi/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { organization } from 'better-auth/plugins/organization'
import { twoFactor } from 'better-auth/plugins/two-factor'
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
    // Optional per user (PRD: 2FA for owners): a code from an authenticator app after the
    // password, with one-time backup codes. Google sign-in relies on the Google account's own.
    twoFactor({
      issuer: 'Fabrikasi',
      backupCodeOptions: { amount: 10, length: 10 },
    }),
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
        // An account's first business starts a 14-day Pro trial; later ones must subscribe.
        afterCreateOrganization: async ({ organization, user }) => {
          const exempt = await isPlatformAdmin(db, user.id)
          await withTenant(db, organization.id, (tx) =>
            startSubscription(tx, organization.id, { userId: user.id, exempt }),
          )
        },
        // The plan's user limit counts members and open invitations (PRD: checked on the server).
        beforeCreateInvitation: async ({ organization }) =>
          planCheck(organization.id, async (tx) => {
            const { state } = await loadSubscription(tx, organization.id)
            if (state.readOnly) {
              throw new DomainError(
                'forbidden',
                'Langganan tidak aktif. Bayar tagihan dulu sebelum mengundang anggota.',
              )
            }
            await assertCanAddUser(tx, organization.id)
          }),
        beforeAcceptInvitation: async ({ organization }) =>
          planCheck(organization.id, async (tx) => {
            const { state } = await loadSubscription(tx, organization.id)
            if (state.phase === 'suspended') throw new DomainError('forbidden', suspendedMessage)
            if (state.readOnly) {
              throw new DomainError(
                'forbidden',
                'Langganan tenant ini tidak aktif, jadi undangan belum bisa diterima. Minta pemilik membayar tagihan dulu.',
              )
            }
            await assertCanAddUser(tx, organization.id, { accepting: true })
          }),
        // Better Auth's team and organization endpoints skip the API's tenant middleware,
        // so a suspended tenant is shut here too.
        beforeUpdateMemberRole: async ({ organization }) => notSuspended(organization.id),
        beforeRemoveMember: async ({ organization }) => notSuspended(organization.id),
        beforeCancelInvitation: async ({ organization }) => notSuspended(organization.id),
        beforeUpdateOrganization: async ({ member }) => notSuspended(member.organizationId),
        beforeDeleteOrganization: async ({ organization }) => notSuspended(organization.id),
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

const suspendedMessage = 'Akun ini ditangguhkan. Hubungi support Fabrikasi.'

/** Refuses a team or organization change while the platform has suspended the tenant. */
async function notSuspended(tenantId: string) {
  await planCheck(tenantId, async (tx) => {
    const { state } = await loadSubscription(tx, tenantId)
    if (state.phase === 'suspended') throw new DomainError('forbidden', suspendedMessage)
  })
}

/** Runs a plan check in the tenant and turns its refusal into a Better Auth error the client shows. */
async function planCheck(tenantId: string, check: (tx: Tx) => Promise<void>) {
  try {
    await withTenant(db, tenantId, check)
  } catch (err) {
    if (err instanceof DomainError) throw new APIError('FORBIDDEN', { message: err.message })
    throw err
  }
}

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
