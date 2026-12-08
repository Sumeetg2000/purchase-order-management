# ADR-0016: Users, user management and audit trail

- **Status:** Accepted · 2026-10-16 · amended 2026-10-20 (profile phone, account status,
  assignable role sets, Admin user management: **signed off by the owner 2026-10-20**;
  operator CLI for admin accounts; signup with no role, access requests, retention) ·
  amended 2026-11-02 (POC: clear, specific error messages over anti-enumeration: login
  codes per status, ADR-0017) · amended 2026-11-03 (POC scope, owner decision: no phone
  field, so no phone purge and no `USER_PHONE_PURGED`; the admin lists' committed query
  plans move to slice 7) · amended 2026-11-06 (owner decision: vendor contact details are
  business data, kept in full in vendor audit entries) · amended 2026-11-17 (an owner
  who can't act blocks approval of their pending orders, **owner decision**; slice 4) ·
  amended 2026-11-17 (approval payloads carry the round; `PO_SUBMITTED` the vendor
  snapshot; slice 4 plan) · amended 2026-11-20 (`PO_CANCELLED` details named; slice 5 plan) · amended
  2026-11-24 (`GOODS_RECEIPT_RECORDED` carries both receipt dates; owner decision; slice 6) ·
  amended 2026-11-24 (the receipt payload and the Admin's open-order counts; slice 6 plan, **owner sign-off** 2026-11-24) · amended 2026-11-25 (`GOODS_RECEIPT_RECORDED` per receipt line, `receivedOn`; ADR-0011) ·
  amended 2026-12-03 (contains search on name or email, **owner decision**) · amended
  2026-12-07 (an unchanged access-request send is a no-op; dismissal needs If-Match,
  **owner decision**)
- **Brief:** §2, §6 ("every action tied to a real, authenticated user"; "structured trace")
- **Principles:** III, IV, IX, X

## Context
Every action must be traceable to a real user, and the audit trail must be the record
procurement asks for in a dispute. That record has to stay correct even when users are
renamed, change roles or are deactivated later.

A deployment serves **one organisation**. There is no `org_id` and no multi-tenancy
(ADR-0019). Every user belongs to the one company.

The brief's Procurement Admin only *views*. Managing users through the API gives Admin a
new power, which changes an actor's permissions (Principle X), so it needed sign-off. The
owner approved it on 2026-10-20. Admin stays **read-only for orders**: user management is
a separate power and does not touch any order.

## Decision

### Users
- Fields:
  - `name`: 1–100 characters, editable by the user
  - `email`: stored lower-cased, unique, the login identifier. One per user, and nobody can
    change it, the user and admins included. There is no secondary email and no
    email-change flow.
  - No phone (amended 2026-11-03, POC scope, owner decision): the brief doesn't require
    one, and personal data with no purpose isn't collected.
  - `roles`: one of the **role sets** below
  - `status`: `UNVERIFIED` | `ACTIVE` | `DEACTIVATED`, plus `deactivatedAt` (set on each
    deactivation, cleared on reactivation)
  - `version`: for `If-Match` on admin updates (ADR-0006 semantics)
  - `lastLoginAt`; lockout bookkeeping (`failedLoginCount`, `lockedUntil`, ADR-0017)
  - Login bookkeeping updates don't increment `version`. Profile, role and status changes
    do.
- **Role sets** (a database `CHECK` enforces exactly these):
  - `{}` (no role): every new self-signup account. Not assignable through the API, so an
    Admin can't take every role away from a user. They deactivate the user instead.
  - `{BUYER}`, `{APPROVER}`, `{BUYER, APPROVER}`: the only sets that can be assigned
    through the API
  - `{ADMIN}`: created only by the bootstrap script or the operator CLI (below), never
    through the HTTP API. Admin is never combined with another role. The UI shows it as
    "Procurement Admin".
- **Status transitions**:
  - Signup creates an `UNVERIFIED` user with role set `{}`.
  - `UNVERIFIED → ACTIVE`: email verified, or a password reset completed. Both prove
    control of the mailbox (ADR-0017).
  - `ACTIVE → DEACTIVATED` and `DEACTIVATED → ACTIVE`: by an Admin for Buyers and
    Approvers, and by the operator CLI for Admins.
  - Users are **never deleted**.
- Only `ACTIVE` users can log in. With the right password, `UNVERIFIED` →
  `401 ACCOUNT_NOT_VERIFIED` and `DEACTIVATED` → `401 ACCOUNT_DEACTIVATED`; a locked-out
  user → `423 ACCOUNT_LOCKED` (ADR-0017).
- Roles and status are **loaded on every request**. A deactivated user's next request →
  `401 ACCOUNT_DEACTIVATED`. A request needing a role the user no longer has → `403`.
- **No role assigned** (`{}`): after verifying, the user can log in, view and edit `/me`,
  change their password, manage their sessions, log out and send an access request.
  Every other endpoint → `403 NO_ROLE_ASSIGNED` (ADR-0004). Assigning a first role is a
  normal role change: sessions are revoked, and the user logs in again into the role's
  screens.
- **Effect of role changes**:
  - **Removing BUYER**: the user's existing orders are unchanged, but they can no longer
    create, edit, submit, withdraw, delete or receive (`403`).
    - Their open orders follow the "reassignment not adopted" process (ADR-0004): an
      Approver rejects pending ones and cancels approved ones, and a new order is raised.
    - The same applies when the user is deactivated. While the owner is deactivated or
      lacks BUYER, approving their pending orders is refused (`409 ORDER_OWNER_INACTIVE`,
      ADR-0001), and the approval queue, order detail and Approve dialog mark such orders
      "Owner can no longer act on this order", offering Reject instead (amended
      2026-11-17). Restoring the owner's access makes them approvable again.
    - Their drafts remain and are harmless.
    - The admin confirm dialog shows the user's open-order counts before the change
      (from the orders slice; deferred until orders exist, ADR-0019, 2026-11-04).
      *Amended 2026-11-24 (slice 6 plan, **owner sign-off** 2026-11-24)*: the Admin user detail carries
      `openOrders: { draft, pending, approvedWithOpenLines }`; the change-role and
      deactivate dialogs load it when opened (there is no user detail page) and show
      "{draft} drafts · {pending} pending · {approvedWithOpenLines} approved with goods to
      receive", and, when any is above zero, "An Approver rejects their pending orders and
      cancels their approved ones; a buyer raises new orders if still needed."
  - **Removing APPROVER**: takes effect on the next request. Steps they already approved
    stay valid.
  - **Dual role**: `SELF_APPROVAL` still applies (ADR-0004).
  - Every role change and every deactivation revokes all of the user's sessions
    (ADR-0017).

### Profile (every role)
- `GET /me` returns id, name, email, roles, status and createdAt.
- `PATCH /me` accepts `{ name }` only. The schema is strict, so email, roles, status or
  any other field → `400`.
  - Last write wins. There's no `If-Match`: only the user edits their own profile.
  - Audited as `USER_PROFILE_UPDATED`, with before/after.

### Access requests
A no-role user can ask an administrator for access in the app. It's in-app only, with no
email: notifications stay deferred (ADR-0019).

| Endpoint | Behaviour |
|---|---|
| `POST /api/me/access-request { message }` | No-role users only (others → `403`). `message`: plain text, 1–500 characters. Creates an `OPEN` request, or updates the message of the user's open request. At most one `OPEN` request per user (partial unique index). After a request is resolved or dismissed, a new one can be opened. Rate limit: 3 per day per user → `429`. *Amended 2026-12-07 (owner decision):* the open request's own message again (trimmed) is a no-op: `200` with the request as it is, no update, no `ACCESS_REQUESTED` entry, and checked before the rate limit, so it uses none of the day's sends. |
| `GET /api/me/access-request` | The user's latest request: status (`OPEN` / `RESOLVED` / `DISMISSED`), createdAt, updatedAt, decidedAt, and the admin note if any. `404` if the user has never sent one. |
| `GET /api/admin/access-requests` | Admin. Paginated (ADR-0007), filter `status`, sorted by `updatedAt` descending, then `id`. Each item includes the user's name, email and signup date. Index `(status, updated_at, id)`, with committed `EXPLAIN`. |
| `POST /api/admin/access-requests/:id/dismiss { note? }` | Admin. `note`: plain text, 0–500 characters, shown to the user. Only an `OPEN` request → otherwise `409 ACCESS_REQUEST_NOT_OPEN`. *Amended 2026-12-07 (owner decision):* `If-Match` is required, as on the other admin writes: the request's `version` (migration 0019, shown in the admin list and moved by every change: a send that changes the message, a dismissal, a resolution). A missing one → `400 VERSION_REQUIRED`; a stale one (the user changed the message since the list was read) → `409 VERSION_CONFLICT`, checked after `ACCESS_REQUEST_NOT_OPEN`. The response carries the new `ETag`. |

- **Resolution**: assigning a role to a user from the Users screen resolves their open
  request in the same transaction (`ACCESS_REQUEST_RESOLVED`).
- **Deactivation**: deactivating a user with an open request dismisses it in the same
  transaction, with the note "Account deactivated".
- The Users nav item shows an open-request count badge, read from the list's `total`
  with `status=OPEN&pageSize=1`.
- Messages and notes are stored and rendered **as text, never HTML**.

### Admin user management (signed off 2026-10-20)
| Endpoint | Behaviour |
|---|---|
| `GET /api/admin/users` | Paginated (ADR-0007). Filters: `role` (including `NONE` for no-role users), `status`, `q` (case-insensitive text anywhere in the name or email; amended 2026-12-03). Sort: `name`, then `id`. Each item includes `lastLoginAt`. |
| `GET /api/admin/users/:id` | Profile, including `lastLoginAt`, `version`, and open-order counts (draft, pending, approved with open lines). *Amended 2026-11-04:* the open-order counts are deferred to the orders slice (ADR-0019, 2026-11-04). |
| `PATCH /api/admin/users/:id` | `{ roles, isActive }`, both optional. Requires `If-Match`: missing → `400 VERSION_REQUIRED`, stale → `409 VERSION_CONFLICT`. `roles` must be one of the three assignable sets; anything else → `400 VALIDATION_FAILED` (`INVALID_ROLE_SET`). Any other field → `400`. |
| `POST /api/admin/users/:id/reset-password` | Sends the standard reset email (ADR-0017). Returns `202`. *Amended 2026-11-04 (owner decision):* a `DEACTIVATED` user → `409 USER_DEACTIVATED`, after the guards below, and nothing is sent: a deactivated account can't reset its password. |

- **Guards** (checked in this order, after `404`):
  1. Target is the caller → `409 SELF_MODIFICATION`. An admin can't deactivate or change
     themself.
  2. Target holds `ADMIN` → `409 ADMIN_NOT_MODIFIABLE`.
  3. `isActive: true` on an `UNVERIFIED` user → `409 USER_UNVERIFIED`. Admins can't verify
     an email on someone's behalf. They can send a reset email instead, and completing it
     verifies the account.
     *Amended 2026-11-03 (slice 1 US3):* `isActive: false` on an `UNVERIFIED` user is
     refused the same way, since the transitions above have no `UNVERIFIED → DEACTIVATED`;
     a later reactivation would otherwise activate an unverified mailbox.
- **Admins never set or see passwords.**
- A no-op change (same roles, same status) writes nothing: no audit entry and no
  revocation.
- Roles and status changed in one request → one transaction, one audit entry per change.
- **Indexes**: `(name, id)`, `(status, name, id)`, `lower(name) text_pattern_ops` and
  `lower(email) text_pattern_ops` for the prefix search. *Amended 2026-12-03 (owner
  decision): contains search.* `q` matches anywhere in the name or the email ("Shah",
  "@acme.example"), case-insensitive, with `%`, `_` and `\` literal. Migration
  `0018_contains_search` adds GIN trigram indexes on `lower(name)` and `lower(email)` and
  drops the two `text_pattern_ops` indexes: they served only `lower(…) LIKE 'prefix%'`,
  which no query runs any more (a btree can't serve a leading `%`); the regenerated
  admin plans read the trigram indexes where the prefix count and page 100 read these. A 1–2 character `q` is matched with `strpos` and walks the
  name order. `role` is a low-selectivity
  predicate applied on top. The page query and its `COUNT` get committed
  `EXPLAIN (ANALYZE, BUFFERS)` output at a seeded 10,000-user dataset in slice 7, with
  the other load work (amended 2026-11-03, POC scope, owner decision). Slice 1 ships the
  indexes.

### Bootstrap admin
- On startup, if no `ADMIN` exists, a script creates one from `BOOTSTRAP_ADMIN_EMAIL` and
  `BOOTSTRAP_ADMIN_NAME`, with status `ACTIVE` and no password. It prints a one-time
  set-password link (a `RESET` token, ADR-0017) to the log.
- It runs under an advisory lock, so two instances can't both create an admin. It is
  idempotent: once an admin exists it does nothing and never prints a token again.
- It's audited as `ADMIN_CREATED` with actorType `SYSTEM` and `details.source =
  "bootstrap"`.
- If the link expires, the admin uses forgot-password.
- This and the operator CLI's `admin:create` link (below) are the **only two exceptions**
  to "no tokens in logs" (Principle IX). Each is printed once, and the token is single-use
  and expires in 30 minutes.
- If no admin exists and the variables are unset, or the email belongs to an existing
  non-admin user, startup fails with a clear error. An existing user is never promoted.
- Bootstrap runs on first start only. After that, admins are managed with the operator CLI.
- The demo seed (only with `SEED_DEMO_DATA=true`, never in production; ADR-0020) creates
  Buyers and one Approver, never an admin.

### Operator CLI for admin accounts
Admin accounts are managed by an operator with shell access to the server, never over HTTP:
`docker compose exec api npm run admin -- <command>`. Within the API, Admins still can't
modify Admin accounts (`409 ADMIN_NOT_MODIFIABLE`). A deployment can have several admins.

| Command | Behaviour |
|---|---|
| `admin:create --email --name` | Creates an `ACTIVE` `{ADMIN}` user with no password and prints a one-time set-password link (a `RESET` token), like bootstrap. The email may be outside `SIGNUP_ALLOWED_DOMAINS`. An email that belongs to an existing user → error `EMAIL_IN_USE`; a non-admin is never promoted. |
| `admin:deactivate --email` | Deactivates an admin and revokes all their sessions. It refuses to deactivate the last `ACTIVE` admin → error `LAST_ADMIN`. A non-admin email → error `NOT_AN_ADMIN`. *Amended 2026-11-05 (owner decision):* an email no account has → error `USER_NOT_FOUND`, for this command and `admin:reactivate`. |
| `admin:reactivate --email` | Reactivates a deactivated admin. A non-admin email → error `NOT_AN_ADMIN`. |
| `policy:set --tier1 <amount>`, `policy:show` | Approval policy changes and display (ADR-0002) |

- Each command runs in one transaction under the same advisory lock as bootstrap. Two
  concurrent `admin:deactivate` runs therefore can't leave zero active admins.
- Errors print the code and exit non-zero. A no-op (for example reactivating an active
  admin) prints a message, changes nothing and exits zero.
- **Audited** with `actorType` `OPERATOR` and no `actorUserId`. `details` records the OS
  user and host running the command, read by the CLI from the process environment.
  Events: `ADMIN_CREATED`, `USER_DEACTIVATED`, `USER_REACTIVATED` and
  `APPROVAL_POLICY_CHANGED`.
- The printed set-password link goes to the operator's terminal only. If it expires, the
  admin uses forgot-password.

### Audit entry fields
`occurredAt` (DB clock, UTC) · `actorType` (`USER` | `SYSTEM` | `OPERATOR`) ·
`actorUserId` · actor **snapshot** `{ name, email }` · `actingRole` · `action` · entity
`{ type, id }` · `orderId` and PO number (order events) · structured `details` ·
`requestId`.

The snapshot makes past entries immutable even after a rename. `actingRole` records the capacity the user acted in (for example APPROVER when a
dual-role user approves, ADMIN for user management). Self-service events (signup,
verification) have the user as their own actor.

A database `CHECK` ties the actor fields to `actorType`:
- `USER`: requires `actorUserId`, the snapshot and `actingRole`
- `SYSTEM`: none of them
- `OPERATOR`: no `actorUserId`, and `details` must contain `osUser` and `host`

### Event catalogue (before/after in `details`)
| Action | Details |
|---|---|
| `PO_CREATED` | vendor, lines, total |
| `PO_EDITED` | header/vendor before → after; lines added, removed, and changed with field-level before/after |
| `PO_SUBMITTED` | round, total, tiers in chain, policy version, resulting status, vendor snapshot (amended 2026-11-17) |
| `PO_AUTO_APPROVED` | actorType `SYSTEM`, round, threshold, policy version |
| `APPROVAL_STEP_APPROVED` | round, tier, step, version approved |
| `APPROVAL_STEP_REJECTED` | round, tier, step, reason |
| `PO_WITHDRAWN` | round, reason, voided steps (each with any earlier decision) |
| `PO_DRAFT_DELETED` | full contents (vendor, lines, total), reason. *Amended 2026-11-16 (owner decision):* the PO number is the entry's `poNumber` column, as for `PO_CREATED`, not repeated in `details` |
| `PO_CANCELLED` | reason, per line ordered and received. *Amended 2026-11-20 (slice 5 plan)*: actor `USER` acting as `APPROVER`; `details`: `round`, `reason`, `lines` (`lineId`, `position`, `quantity`, `receivedQuantity`) in position order |
| `GOODS_RECEIPT_RECORDED` | line, quantity, `receivedBefore`, `receivedAfter`, `outstandingAfter`. *Amended 2026-11-24 (slice 6 spec)*: also `receivedAt` (the India receipt date) and `recordedAt` (database clock). *Amended 2026-11-24 (slice 6 plan, **owner sign-off** 2026-11-24)*: one entry per receipt row, actor `USER` acting as `BUYER`; `details`: `receiptId`, `lineId`, `position`, `quantity`, `receivedBefore`, `receivedAfter`, `outstandingAfter`, `receivedAt`, `recordedAt`, `note`; written in one statement per command. *Amended 2026-11-25 (receipt document, ADR-0011)*: one entry per receipt line; `receiptId` is the receipt's id, shared by the entries of one receipt; `receivedAt` renamed `receivedOn` |
| `VENDOR_CREATED` / `VENDOR_UPDATED` / `VENDOR_DEACTIVATED` / `VENDOR_REACTIVATED` | before → after(full vendor, contact name, email and phone included; see below) |
| `APPROVAL_POLICY_CHANGED` | actorType `OPERATOR`; policy version and tiers before → after; `osUser`, `host` |
| `USER_SIGNED_UP` | user id, email domain, initial role set |
| `USER_EMAIL_VERIFIED` | how: verification link or completed reset |
| `USER_PROFILE_UPDATED` | name before → after |
| `USER_ROLES_CHANGED` | roles before → after; sessions revoked |
| `USER_DEACTIVATED` / `USER_REACTIVATED` | status before → after; sessions revoked. By an Admin (`USER`) or the operator CLI (`OPERATOR`, with `osUser` and `host`) |
| `USER_PASSWORD_RESET_SENT` | target user (admin-initiated resets only) |
| `ACCESS_REQUESTED` | request id; message (first send and each update) |
| `ACCESS_REQUEST_RESOLVED` | request id; roles assigned; resolving admin |
| `ACCESS_REQUEST_DISMISSED` | request id; note; dismissing admin, or "Account deactivated" |
| `ADMIN_CREATED` | new admin's id, name and email; `details.source`: `cli` (actorType `OPERATOR`, with `osUser` and `host`) or `bootstrap` (actorType `SYSTEM`) |

Authentication events (logins, lockouts, password changes, session revocations) are
**security logs**, not business audit (ADR-0017).

### Integrity
- Written in the same transaction as the change. Triggers require the transaction-local
  actor context.
- Append-only: the app role has `INSERT`/`SELECT` only. There is no foreign key to orders,
  so entries survive draft deletion.

### Retention
- Audit entries are kept for **8 years**, the period the Companies Act 2013 s.128(5)
  requires for books of account and supporting records.
- Any purge of older entries runs under the separate maintenance database role, never the
  app role (ADR-0020).
- Under the DPDP Act 2023, audit actor snapshots (name and email) are kept for that period
  on the **legal-obligation** basis: they are part of the statutory record.
- Session and security-log data has its own 90-day rule (ADR-0017, ADR-0020).
- **Vendor contact details** (amended 2026-11-06, owner decision): a vendor's contact
  name, email and phone are business contact data for a supplier, not a user's personal
  data, so vendor entries keep them in full before → after. That lets a dispute show which
  contact and terms applied. Principle IV's exclusion of unneeded personal data still
  applies to users: no user phone exists, and user entries never carry more than the
  actor snapshot and the changed fields.

### Visibility (paginated, read-only, filtered in SQL)
- **Admin**: any order's timeline, plus an organisation-wide log filterable by actor,
  action, entity type, PO number, vendor and date range. User events appear only here.
  Indexes match each filter and the `(occurredAt, id)` sort.
- **Buyer**: timelines of their own orders, and vendor history.
- **Approver**: timelines of orders they can read (Principle III). No vendor history and no
  organisation-wide log.

## Alternatives
- **Self-signup grants BUYER** (the earlier draft): any employee could raise orders up to
  ₹1,00,000 that auto-approve, with nobody choosing to give them that power. Replaced by
  the no-role account plus an access request.
- **Users managed only by seed or ops scripts** (the earlier decision): no extra Admin
  power, but every hire, leaver and role change needs an operator. Replaced, with sign-off.
- **Admin can assign ADMIN**: one compromised admin could create more. Rejected. Admins
  come only from bootstrap or the operator CLI, which require shell access to the server.
- **Exactly one admin, replaced by an operator-run migration** (the earlier draft): no
  way to add a second admin or recover from a departed one without hand-written SQL.
  Replaced by the operator CLI.
- **Admin management over HTTP** (a super-admin role): a new, more powerful role that has
  to be protected over the network. Rejected.
- **Editable email** (with re-verification): adds a flow, and makes the actor snapshot and
  login identity harder to follow. Not adopted.
- **Hard delete of users**: breaks audit actor references. Rejected.

## Tests
- Profile:
  - `GET /me` returns the listed fields.
  - `PATCH /me` changes the name.
  - `PATCH /me` with email, roles, status or any other field (`phone` included) → 400.
- Roles and status:
  - roles outside the three sets → 400, including `{}` through the admin API
  - a new signup has role set `{}`; the role-set `CHECK` accepts `{}` and rejects other
    unlisted sets
  - removing BUYER blocks create, edit, submit, withdraw and receive (403) and leaves the
    user's orders unchanged
  - removing APPROVER → the next approve is 403, and earlier approved steps stay valid
  - a role change revokes sessions and enforces the new role
  - deactivation → next request 401 and login 401
  - a dual-role user can't self-approve
  - the role-set `CHECK` rejects raw-SQL `{ADMIN, BUYER}`
- Admin endpoints:
  - `ADMIN_NOT_MODIFIABLE`, `SELF_MODIFICATION` and `USER_UNVERIFIED`
  - missing or stale `If-Match`
  - a no-op PATCH writes nothing
  - the reset email is sent
  - list filters (role, status, `q` anywhere in name and email, case-insensitive; amended
    2026-12-03),
    pagination, sort stability; committed `EXPLAIN` for the page and its `COUNT` in
    slice 7
- Bootstrap: creates exactly one admin and prints the link once. A second start prints
  nothing. Two concurrent starts create one admin. An existing non-admin email → startup
  fails.
- Operator CLI:
  - `admin:create` makes a second admin and prints a link
  - an existing non-admin email → `EMAIL_IN_USE`, and nothing changes
  - `admin:deactivate` deactivates one of two admins and revokes their sessions
  - deactivating the last active admin → `LAST_ADMIN`, and nothing changes
  - two concurrent deactivations of the last two admins leave one active
  - `admin:reactivate` works; a non-admin email → `NOT_AN_ADMIN`; an email no account has
    → `USER_NOT_FOUND`
  - each change is audited with `actorType` `OPERATOR`, `osUser` and `host`
  - the audit `CHECK` rejects an `OPERATOR` entry without `osUser` or `host`, and a `USER`
    entry without `actorUserId`
  - no HTTP route reaches these commands (route-table check)
- No-role users: `/me`, password, sessions, logout and the access request work; every
  other endpoint → `403 NO_ROLE_ASSIGNED`.
- Access requests:
  - the first send creates `OPEN`; a second send updates the message, with one row
  - a fourth send in a day → 429
  - a user with a role → 403
  - `GET` shows the status and dates, or 404 if none was ever sent
  - admin list filter and pagination; `EXPLAIN` in slice 7
  - assigning a role resolves the open request in the same transaction
  - dismiss with a note, shown to the user; dismissing a non-open request → 409
    `ACCESS_REQUEST_NOT_OPEN`
  - deactivation dismisses the open request
  - a new request after a dismissal works
  - message HTML is returned verbatim as text and rendered escaped (frontend test)
  - each step is audited
- Retention purge: runs only as the maintenance role (the app role's `DELETE` on audit is
  denied) and removes only entries older than 8 years.
- Every event's payload. Dual-role `actingRole`. `SYSTEM` on auto-approval.
- Renaming a user doesn't change old entries' actor snapshot.
- Audit visibility per role: a Buyer viewing another buyer's timeline → 404; an Approver
  viewing the organisation-wide log → 403.
- Organisation-wide log filters and pagination, with committed `EXPLAIN`.
- UPDATE/DELETE on audit as app role → denied. A rollback leaves no entry.
- Every new endpoint × role cell of the authorization matrix (Principle III).
