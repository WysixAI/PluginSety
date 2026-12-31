/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'User' | 'Plus' | 'Pro' | 'Ultra';

export const USER_ROLES: ReadonlyArray<UserRole> = ['User', 'Plus', 'Pro', 'Ultra'];

export const ROLE_RANK: Record<UserRole, number> = {
  User: 1,
  Plus: 2,
  Pro: 3,
  Ultra: 4,
};

export function isValidUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function getAllowedRolesFor(role: UserRole): UserRole[] {
  const maxRank = ROLE_RANK[role] ?? 1;
  return USER_ROLES.filter((r) => ROLE_RANK[r] <= maxRank);
}

export function hasRequiredRole(
  userRole: UserRole,
  minRole: UserRole,
  isOwner: boolean,
): boolean {
  if (isOwner) return true;
  return (ROLE_RANK[userRole] ?? 1) >= (ROLE_RANK[minRole] ?? 1);
}
