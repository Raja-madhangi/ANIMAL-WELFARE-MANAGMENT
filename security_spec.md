# Firestore Security Specification — Animal Welfare Club (PSG Tech)

## 1. Data Invariants
1. **CMS Collections (`site_content`, `activities`, `gallery`, `team`, `testimonials`, `events`, `announcements`)**: Readable publicly so any visitor sees live admin updates immediately across devices; writable strictly by verified admins (`isAdmin()`).
2. **User Profiles (`/users/{userId}`)**: Readable only by the owner (`request.auth.uid == userId`) or admins. Users can create their own profile only with `role == 'student'` and `uid == request.auth.uid`, and cannot escalate `role` or alter `createdAt`.
3. **Admin Roles (`/admins/{userId}`)**: Writable only by the bootstrapped super-admin (`rajamadhangi764@gmail.com` with `email_verified == true`).
4. **PII Isolation (`/queries/{queryId}` vs `/queries/{queryId}/private/{docId}`)**: Public query posts exclude submitter email/phone; private contact details reside in a subcollection gated to the query owner (`user_id == request.auth.uid`) or admins.
5. **Applications, Registrations, Rescues, Emails**: Contain student PII; list/get queries strictly enforce `isAdmin()` or `resource.data.user_id == request.auth.uid` (or `reporter_uid` / `recipient_uid`). Status transitions to terminal/approved states are restricted to `isAdmin()`.
6. **Temporal Integrity & Path Guards**: All document IDs match `^[a-zA-Z0-9_\\-]+$` (`<= 128` chars), and writes enforce `request.time` on `createdAt`/`updatedAt` as well as strict `hasAll` / `hasOnly` key allowlists.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated write to `/events/e99` (blocked: `isAdmin()` requires verified auth).
2. Student creating `/users/{uid}` with `role: "admin"` (blocked: `incoming().role == 'student'`).
3. Student updating `/users/{uid}` to change `role` to `"admin"` (blocked: `incoming().role == existing().role` and `affectedKeys().hasOnly(...)`).
4. Student reading another student's `/users/{otherUid}` (blocked: `isOwner || isAdmin()`).
5. Unauthenticated `list` on `/rescues` or `/applications` (blocked: `isAdmin() || resource.data... == request.auth.uid`).
6. Student creating `/applications/app1` with `user_id` set to another user's UID (blocked: `incoming().user_id == request.auth.uid`).
7. Student creating `/applications/app1` with pre-approved `status: "approved"` (blocked: `incoming().status == 'pending'`).
8. Student updating `/rescues/{id}` to mark `status: "Rescued"` (blocked: admin-only update).
9. Shadow field injection `{ ...validEvent, isVerified: true }` by any caller (blocked: `keys().hasOnly(...)`).
10. Spoofed unverified email token attempting admin write (blocked: `request.auth.token.email_verified == true`).
11. Resource exhaustion payload with oversized `>128` char doc ID or `>3000` char description (blocked: `isValidId` and `.size()` limits).
12. Creating `/queries/{qid}` with `reply` pre-filled by student (blocked: `incoming().reply == '' && incoming().status == 'pending'`).
