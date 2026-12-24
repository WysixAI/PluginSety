/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Synced with isOwner() in firestore.rules
export const OWNER_EMAILS = ['pdalota56@gmail.com'] as const;

export function isOwnerEmail(
  email: string | null | undefined,
  emailVerified?: boolean,
): boolean {
  if (!email || emailVerified === false) return false;
  const normalized = email.trim().toLowerCase();
  return (OWNER_EMAILS as readonly string[]).includes(normalized);
}
