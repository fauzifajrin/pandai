// Better Auth roles for the organization plugin, used by the server and the
// client so custom roles can be invited and assigned. They only control member
// management; what each role may do in the app is in ./permissions.
import { createAccessControl } from 'better-auth/plugins/access'
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access'

export const ac = createAccessControl(defaultStatements)

const staff = () => ac.newRole({ ...memberAc.statements })

export const authRoles = {
  owner: ac.newRole({ ...ownerAc.statements }),
  admin: ac.newRole({ ...adminAc.statements }),
  member: staff(),
  finance: staff(),
  estimator: staff(),
  field: staff(),
  viewer: staff(),
}
