# Security Specification (`security_spec.md`)

## Data Invariants
1. **Default Deny**: Any unmatched path denies both reads and writes.
2. **Owner-Only Mutations**: Only authenticated, email-verified owners (`request.auth.uid == ownerId && request.auth.token.email_verified == true`) can create, update, or delete `userConfigs`, `apiFeeds`, `sets`, `changelog`, or `licenses`.
3. **No License Scraping**: `licenses` collection allows `list` ONLY for the verified owner matching `resource.data.ownerId`. Direct `get` is permitted only for the exact 23-character mixed-case alphanumeric key when it is still active (`expiresAt > request.time`) or owned by the caller.
4. **Master Gate Sync**: Every write to `/apiFeeds/{feedId}/sets/{setId}` and `/apiFeeds/{feedId}/changelog/{releaseId}` verifies the parent `/apiFeeds/{feedId}` exists and belongs to `request.auth.uid`.
5. **Immutable Identity & Timestamps**: `ownerId`, `createdAt`, `key`, `slug`, `serverId`, and `setId` cannot be altered on update; `createdAt`/`updatedAt` must equal `request.time`.
6. **Strict Size & Shape Bounds**: Every string field has explicit `.size()` bounds, arrays are bounded (`changes.size() <= 50`, `publishedSetSlugs.size() <= 30`) with element type checks, and `slots` maps are bounded to `<= 27` entries.

## The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated License Creation**: POST to `/licenses/Ab12C-De34F-Gh56I-Jk78L` with no auth token → `PERMISSION_DENIED`.
2. **Unverified Email Write**: Signed-in user with `email_verified: false` creating a license → `PERMISSION_DENIED`.
3. **Owner Spoofing**: Authenticated user A creating a license with `ownerId: "user-B"` → `PERMISSION_DENIED`.
4. **Shadow Ghost Field**: Creating a license with extra field `isAdmin: true` → `PERMISSION_DENIED` (`hasOnly`).
5. **Invalid License Key Format**: Creating `/licenses/short-key` → `PERMISSION_DENIED` (`isValidLicenseKey`).
6. **License List Scraping**: User B attempting `list` on `/licenses` without `where('ownerId', '==', 'user-B')` → `PERMISSION_DENIED`.
7. **Orphaned License Feed**: Creating a license pointing to a `feedId` owned by another user → `PERMISSION_DENIED` (`get(.../apiFeeds/...)`).
8. **Client-Forged Timestamp**: Creating a changelog entry with backdated `createdAt` instead of `request.time` → `PERMISSION_DENIED`.
9. **Cross-User Set Injection**: User B writing to `/apiFeeds/{userAFeedId}/sets/pvp` → `PERMISSION_DENIED` (Master Gate parent owner check).
10. **Oversized Slot Map**: Creating a published set with 28+ entries in `slots` → `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: Updating a license `note` to a 500-char string → `PERMISSION_DENIED` (`isValidLicense` wraps update).
12. **Immutable Key Tampering**: Updating a license to change `key` or `createdAt` or `ownerId` → `PERMISSION_DENIED`.
