import { ac, authRoles } from '@fabrikasi/core/auth-access'
import { schema } from '@fabrikasi/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins/organization'
import { db } from './db'
import { env } from './env'

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  basePath: '/api/auth',
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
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
    }),
  ],
  telemetry: { enabled: false },
})

export type Session = typeof auth.$Infer.Session
