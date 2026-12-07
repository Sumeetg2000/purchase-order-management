# ADR-0004: Private orders, visibility, separation of duties and the authorization matrix

- **Status:** Accepted · 2026-10-16 · amended 2026-10-20 (matrix moved here from the
  constitution; no-role users and access requests; `DUPLICATE_APPROVER` removed; approval
  authority and owner transfer **not adopted**) · amended 2026-11-03 (POC scope, owner
  decision: no phone field, ADR-0016) · amended 2026-11-03 (**owner decision**: a route's
  access level is checked before validation, like `NO_ROLE_ASSIGNED`) · amended 2026-11-12
  (slice 3, **owner decision**: deleted-draft timelines, the Buyer+Approver order list,
  the Admin message on order writes) · amended 2026-11-17 (slice 4, **owner decision**:
  the Buyer+Approver order list stays combined; the approval queue holds only orders the
  caller may approve) · amended 2026-11-17 (slice 4 plan, **owner decision**: cells S1–S7,
  role-specific `FORBIDDEN` messages, the acting Approver re-checked under lock) · amended 2026-11-20 (cancel row: a pure Buyer gets route-level `403 FORBIDDEN`; the `SELF_APPROVAL` detail per action; the owner-can't-act marker on approved orders; the canceller's name readable; **owner sign-off**; slice 5) · amended 2026-11-24 (receipt row: a pure Approver gets route-level `403 FORBIDDEN`, checked before the order is looked up; **owner decision**; slice 6) · amended 2026-11-24 (receipt check order; slice 6 plan, **owner sign-off** 2026-11-24) · amended 2026-12-07 (receipt row: a pure Approver's message is "Approvers can't record receipts. The order's Buyer records them.", the owner's 2026-11-25 text the code already uses; **owner decision**)
- **Brief:** §2, §6 · Gaps G3, G18, G22, G24, Q3a, Q3b
- **Principles:** III, X

## Context
§2 lists what each role can do, but not which orders those actions apply to. The prototype
let any buyer edit any draft (lesson 3).

## Decision
- **Identity comes only from the verified token**, never from the body or query. Status and
  roles are loaded on every request (ADR-0017).
- **Deny by default**: every route declares its permission. A route without one fails a
  startup check and CI.
- **No role assigned**: a verified user with an empty role set can use only `GET`/`PATCH
  /me`, change password, their own sessions, logout and their own access request
  (ADR-0016). Every other authenticated endpoint → `403 NO_ROLE_ASSIGNED`.
- **Vendors are shared**: every Buyer reads and maintains all vendors. Approvers and Admins
  read them.
- **Orders are private to their creator**: a Buyer reads and acts only on their own orders,
  lines, receipts and audit entries.
- **Approver** reads `PENDING_APPROVAL`, `APPROVED`, `REJECTED` and `CANCELLED` across all
  buyers, never other buyers' drafts. They approve, reject and cancel any order except their
  own.
- **Procurement Admin** is read-only for orders, across all buyers and states, with no
  override (G18 rejected, because it would contradict §2). Their only write power is user
  management (ADR-0016).
- Every list and report is scoped to what the caller can read.
- `404` when the caller can't read the order. `403 NOT_ORDER_OWNER` when they can read it
  but the action is owner-only.
- **Receipts are owner-only.** Accepted trade-off: receipts wait if the owner is
  unavailable.
- **Separation of duties**: `SELF_APPROVAL` (`403`) means nobody approves, rejects or
  cancels an order they own, even when holding both roles.
  - `DUPLICATE_APPROVER` is removed (ADR-0002).
  - Approver ≠ receiver holds **by construction**: receipts are owner-only and nobody can
    self-approve.
  - Creator ≠ receiver is rejected, because with owner-only receipts nobody could ever
    receive.
- **Interpretation of §2:** §2 lists actions, not their scope. Ownership scoping is
  standard practice, so no sign-off is needed.
- **Approval authority levels: not adopted** (owner decision 2026-10-20). Any Approver
  decides any step.
- **Owner transfer / reassignment: not adopted** (owner decision 2026-10-20). Orders are
  never moved to another owner.
  - Reason: buyers clear their backlog before leaving.
  - Process for anything left open: the Approver rejects pending orders and cancels
    approved ones, and a new order is raised.
  - Accepted consequence: the vendor receives a new PO number for an order that was raised
    again.
- **Check precedence** (deterministic, so tests assert exact codes):
  1. `401`
  2. `403 NO_ROLE_ASSIGNED`: route-level, before validation, because the caller can't use
     the route whatever the input
  3. `403 FORBIDDEN` for the route's access level (amended 2026-11-03): also route-level and
     before validation, for the same reason. A Buyer on `/api/admin/*` gets `403`, never
     `400`, whatever the body.
  4. `400`: shape
  5. `404`: can't read
  6. `403` order-level: the role in context, ownership, separation of duties
  7. `409`: state, version, business rule
- Authorization is checked in the service layer against the order loaded **under lock** in
  the command's transaction.
- **Receipts** (amended 2026-11-24, slice 6 plan, **owner sign-off** 2026-11-24): `401` → `403 NO_ROLE_ASSIGNED` →
  `403 FORBIDDEN` by role → `400` shape (`DATE_IN_FUTURE` included, from the injected
  clock) → `409 IDEMPOTENCY_KEY_REUSED` or a replay → `404` → `403 NOT_ORDER_OWNER` →
  the caller re-checked under lock (`401 ACCOUNT_DEACTIVATED`, `403 FORBIDDEN`) →
  `409 ORDER_NOT_RECEIVABLE` → `400 LINE_NOT_FOUND`, then `400 DATE_BEFORE_APPROVAL` →
  `409 RECEIPT_EXCEEDS_OUTSTANDING`. The two `400`s after a `409` are an exception to
  the order above: which lines exist and the approval date are order data, read under
  the lock, and a draft or pending order has no approval date.

## Authorization matrix
Every cell is tested, for each order state, and for unauthenticated callers. Changing a
cell changes a permission, so it needs sign-off (Principle X).

| Action | Owner Buyer | Other Buyer | Approver | Admin | No role |
|---|---|---|---|---|---|
| Read or maintain vendors | read and write | read and write | read | read | 403 `NO_ROLE_ASSIGNED` |
| Create order | ✓ | ✓ | 403 | 403 `FORBIDDEN`, "Admins can view orders but not change them." | 403 `NO_ROLE_ASSIGNED` |
| Read `DRAFT` order | ✓ | 404 | 404 | ✓ | 403 `NO_ROLE_ASSIGNED` |
| Read non-draft order | ✓ | 404 | ✓ | ✓ | 403 `NO_ROLE_ASSIGNED` |
| Edit, submit, withdraw, delete | ✓ (state rules apply) | 404; a Buyer+Approver on another buyer's non-draft order: 403 `NOT_ORDER_OWNER` | 403 `FORBIDDEN`, "Approvers can review orders but not change them." (route level) | 403 `FORBIDDEN`, "Admins can view orders but not change them." | 403 `NO_ROLE_ASSIGNED` |
| Approve or reject | pure Buyer: 403 `FORBIDDEN`, "Only Approvers can approve or reject orders."; Buyer+Approver: 403 `SELF_APPROVAL` | pure Buyer: 403 `FORBIDDEN`, "Only Approvers can approve or reject orders."; Buyer+Approver: 404 on a draft, ✓ on a pending order | ✓ | 403 `FORBIDDEN`, "Admins can view orders but not change them." | 403 `NO_ROLE_ASSIGNED` |
| Cancel approved order | pure Buyer: 403 `FORBIDDEN`, "Only Approvers can cancel orders."; Buyer+Approver: 403 `SELF_APPROVAL` | pure Buyer: 403 `FORBIDDEN`, "Only Approvers can cancel orders."; Buyer+Approver: 404 on a draft, ✓ on an approved order | ✓ | 403 `FORBIDDEN`, "Admins can view orders but not change them." | 403 `NO_ROLE_ASSIGNED` |
| Record receipt | ✓ | 404; a Buyer+Approver on another buyer's approved order: 403 `NOT_ORDER_OWNER` | 403 `FORBIDDEN`, "Approvers can't record receipts. The order's Buyer records them." (route level, before the order is looked up, so nothing about the order leaks; amended 2026-11-24; message amended 2026-12-07 to the one decided 2026-11-25) | 403 `FORBIDDEN`, "Admins can view orders but not change them." | 403 `NO_ROLE_ASSIGNED` |
| Outstanding report and order lists | own orders | — | readable orders | all | 403 `NO_ROLE_ASSIGNED` |
| Order audit timeline | own orders | 404 | readable orders | all | 403 `NO_ROLE_ASSIGNED` |
| Timeline of a deleted draft (by order id) | 404 (former owner) | 404 | 404 | ✓ | 403 `NO_ROLE_ASSIGNED` |
| Vendor history | ✓ | ✓ | 403 | ✓ | 403 `NO_ROLE_ASSIGNED` |
| Read approval policy | ✓ | ✓ | ✓ | ✓ | 403 `NO_ROLE_ASSIGNED` |
| Pending-approvals count (approval queue `total`) | 403 | 403 | ✓ (others' pending orders only) | 403 | 403 `NO_ROLE_ASSIGNED` |
| Approval queue (list) | 403 `FORBIDDEN` | 403 `FORBIDDEN` | ✓ (others' pending orders only) | 403 `FORBIDDEN` | 403 `NO_ROLE_ASSIGNED` |
| Organisation-wide audit log | 403 | 403 | 403 | ✓ | 403 `NO_ROLE_ASSIGNED` |
| `GET /me`, `PATCH /me` (name only) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Change password; list and revoke own sessions (another user's session → 404) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Own access request: `GET`, `POST /api/me/access-request` | 403 | 403 | 403 | 403 | ✓ |
| `GET /api/admin/users`, `GET /api/admin/users/:id` | 403 | 403 | 403 | ✓ | 403 `NO_ROLE_ASSIGNED` |
| `PATCH /api/admin/users/:id`, send reset email | 403 | 403 | 403 | ✓ (except on an Admin or themself → 409) | 403 `NO_ROLE_ASSIGNED` |
| `GET /api/admin/access-requests`, dismiss | 403 | 403 | 403 | ✓ | 403 `NO_ROLE_ASSIGNED` |

- **Cells added 2026-11-12** (slice 3, owner decision):
  - **Deleted drafts**: the order row is gone, so only an Admin can still read its
    timeline, by the order's id; the former owner gets `404` like everyone else. The
    delete dialog warns the owner of this.
  - **Buyer+Approver order list**: one list holding their own orders (any state) and every
    non-draft order. Slice 4 revisits it together with the approval queue.
  - **Admin on an order write** (create, edit, delete, and later submit and withdraw):
    `403 FORBIDDEN` at route level, before validation, never `NOT_ORDER_OWNER`; the
    problem's `detail` and the web app's message say "Admins can view orders but not
    change them." Clients still branch on `code`.
- **Approval queue** (amended 2026-11-17, slice 4, owner decision): the Buyer+Approver
  order list stays one combined list. The approval queue, and the nav's pending-approvals
  count read from its `total`, hold only `PENDING_APPROVAL` orders the caller may approve:
  never their own, so a Buyer+Approver's own pending orders appear in their order list
  but not in their queue or count.
- **Cells added 2026-11-17** (slice 4 plan, owner decision; research R9 of
  `specs/005-submit-approve`):
  - **S1 Approval queue (list)**: the row above; same scope as the count.
  - **S2 Approver on edit, submit, withdraw, delete**: a pure Approver is refused at route
    level (`403 FORBIDDEN`, before validation) with "Approvers can review orders but not change them."
    `NOT_ORDER_OWNER` is for a Buyer+Approver on another buyer's non-draft order; on
    another buyer's draft, `404`.
  - **S3 Buyer on approve or reject**: a pure Buyer is refused at route level (`403
    FORBIDDEN`) with "Only Approvers can approve or reject orders." A Buyer+Approver gets `SELF_APPROVAL` on their own order and
    `404` on another buyer's draft.
  - **S4 Admin on submit, withdraw, approve, reject**: `403 FORBIDDEN` at route level with
    "Admins can view orders but not change them."
  - **S5 `ownerCanAct`**: a boolean on order reads and queue rows, for everyone who can read
    the order. It says the owner can't act, never whether they were deactivated or lost
    BUYER.
  - **S5 extended 2026-11-20** (slice 5, owner sign-off): an `APPROVED` order whose owner
    can't act shows a marker to everyone who can read it: "Its owner can no longer act on
    it, so receipts can't be recorded." An Approver who may cancel it also sees "To close
    it, cancel it, and a buyer can raise a new order if the goods are still needed."
    Lists and the queue don't change.
  - **S6 Deciders' names**: each approval step's decider is shown by name to everyone who
    can read the order, as the audit timeline already does.
  - **S7 Withdrawn orders**: a withdrawn order is a draft, so an Approver (even one who
    decided an earlier step) gets `404` on it and its timeline until it is resubmitted.
  - **Role-specific `FORBIDDEN` messages**: one shared constant each, used for the API
    problem's `detail` and the web app's message; clients still branch on `code`.
    Admin on any order write: "Admins can view orders but not change them." Pure Approver on edit, submit, withdraw or delete:
    "Approvers can review orders but not change them." Pure Buyer on approve or reject: "Only Approvers can approve or reject orders."
  - **The acting Approver re-checked under lock**: approve and reject lock the owner's and
    the Approver's `users` rows `FOR SHARE` (last in ADR-0006's lock order, in id order)
    and refuse if the Approver has meanwhile been deactivated (`401
    ACCOUNT_DEACTIVATED`) or lost APPROVER (`403 FORBIDDEN`), the same codes the
    request-level check gives. So no decision commits after the decider lost the right
    to make it.
- **Cancel cells amended 2026-11-20** (slice 5 spec, owner decision; `specs/006-lock-cancel`):
  a pure Buyer, owner or other, is refused at route level (`403 FORBIDDEN`, before
  validation and before any order lookup, so nothing about the order leaks) with "Only
  Approvers can cancel orders.", one shared constant as for the other role messages. The
  earlier "Other Buyer: 404" contradicted the check precedence. `404` still applies to a
  caller holding APPROVER who can't read the order (another buyer's draft). An Admin gets
  "Admins can view orders but not change them."
- **Cells added 2026-11-20** (slice 5 plan, owner sign-off; research R10 of
  `specs/006-lock-cancel`):
  - **`SELF_APPROVAL` detail per action**: approve and reject keep "You can't approve or
    reject an order you raised."; cancel says "You can't cancel an order you raised." The
    code stays `SELF_APPROVAL`; one shared constant each.
  - **The canceller's name**: a cancelled order's canceller is shown by name, with the
    time and reason, to everyone who can read the order, as deciders' names are (S6).
  - **Cancel's under-lock re-check**: cancel locks the acting Approver's `users` row
    `FOR SHARE` after the order and refuses if they have meanwhile been deactivated
    (`401 ACCOUNT_DEACTIVATED`) or lost APPROVER (`403 FORBIDDEN`), as approve and reject
    do. The owner isn't checked: cancel is how an order whose owner can't act is closed.
- **Public endpoints** (no session): login, signup, verify-email, its lookup
  (`POST /auth/verify-email/lookup`, added 2026-11-30, owner decision: ADR-0017),
  resend-verification, forgot-password and reset-password. Refresh, logout and logout-all are authenticated by
  the refresh cookie.
- The operator CLI (ADR-0016) is not an HTTP surface and isn't in the matrix.

## Tests
- Buyer B gets 404 on Buyer A's orders and receipts.
- Approver and Admin see all buyers' orders. Admin order mutations → 403.
- An Approver sees and cancels an auto-approved order.
- A Buyer+Approver who approved A's order gets 403 `NOT_ORDER_OWNER` when receiving on it.
- A no-role user gets `403 NO_ROLE_ASSIGNED` on every gated route, even with an invalid
  body (precedence), and can use `/me`, password, sessions and the access request.
- The full matrix × state × unauthenticated, generated from the route table.
