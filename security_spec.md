# Security Specification — Wasel Social & Chat

## 1. Data Invariants
1. **PII Isolation**: Emails and provider metadata live exclusively in `/userPrivate/{userId}` and are readable only by the owner or a verified admin.
2. **Privilege Integrity**: Only verified `aspicy27@gmail.com` (`email_verified == true`) or records in `/admins/{uid}` possess admin authority. Users cannot self-assign `role: 'admin'` or unban themselves.
3. **Immutable Ownership & Timestamps**: `uid`, `authorId`, `senderId`, `createdBy`, and `createdAt` cannot be modified after creation. All timestamps must equal `request.time`.
4. **Atomic Counters**: Creating/deleting a post like or comment MUST atomically increment/decrement `likesCount` / `commentsCount` on the parent post in the same batch (`getAfter()`).
5. **Conversation Isolation**: Private `/conversations/{convId}` and `/messages/{msgId}` are readable/writable strictly by listed `participantIds` or a verified admin.
6. **Public Query Scoping**: Feed posts and announcements require `visibility == 'public'`; lounge messages require `channel == 'general'`.
7. **Ban Enforcement**: Banned users (`isBanned == true`) are blocked from creating posts, comments, likes, lounge messages, or direct messages.
8. **Size & Shape Bounds**: Every write validates required/allowed keys (`hasAll` + `hasOnly`), types, regex IDs (`^[a-zA-Z0-9_\-]+$`), and string/list bounds.

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: Create `/users/u1` with `{ role: "admin" }` as a non-admin email.
2. **Email Spoof Admin**: Access `/userPrivate/other` with `email: "aspicy27@gmail.com"`, `email_verified: false`.
3. **Shadow Field Injection**: Create `/posts/p1` with extra field `isVerified: true`.
4. **ID Poisoning**: Create `/posts/${"a".repeat(200)}` or `/posts/bad$id`.
5. **Cross-User Like Forgery**: Create `/posts/p1/likes/victimUid` while authenticated as `attackerUid`.
6. **Counter Desync**: Create `/posts/p1/likes/u1` without incrementing `posts/p1.likesCount`.
7. **Banned User Post**: Create `/posts/p2` while `/users/u1.isBanned == true`.
8. **Private DM Snooping**: Read `/conversations/u1_u2/messages/m1` while authenticated as `u3`.
9. **PII Leak Attempt**: Read `/userPrivate/u1` while authenticated as `u2`.
10. **Forged Sender**: Create `/lounge/m1` with `senderId: "someoneElse"`.
11. **Timestamp Forgery**: Create `/posts/p1` with client-supplied past `createdAt`.
12. **Self-Unban**: Update `/users/u1` changing `isBanned: false` as non-admin.
