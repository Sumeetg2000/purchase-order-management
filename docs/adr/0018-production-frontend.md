# ADR-0018: Production-grade frontend

- **Status:** Accepted · 2026-10-16 · amended 2026-10-20 (account pages, profile, admin
  users, pending count; Access pending screen and access requests; confirmation dialogs;
  unsaved-changes guard) · amended 2026-10-23 (browser support and test matrix; component
  library chosen in the slice-0 plan) · amended 2026-11-02 (POC: clear, specific error
  messages over anti-enumeration: refresh only on `ACCESS_TOKEN_EXPIRED`; the
  session-expired message; account pages show the specific outcome; ADR-0017) · amended
  2026-11-03 (the revoke reason in the logged-out message; the one-time-link codes) ·
  amended 2026-11-03 (POC scope, owner decision: refresh once per tab, no cross-tab
  coordination; no phone on the profile; a generic logged-out message unless the revoke
  reason is public) · amended 2026-11-03 (**owner decision**: only a refresh refused for
  the session ends it; a network failure or server error keeps it; SESSION_REVOKED or
  SESSION_EXPIRED from any call ends it) · amended 2026-11-24 (the cancel dialog's received
  summary counts complete and partly received lines; owner decision; slice 6) · amended
  2026-12-07 (**owner decision**: end-to-end tests run on Chromium only, in CI and nightly;
  the Firefox and WebKit runs are dropped) · amended 2026-12-07 (**owner decision**: toasts
  top right below the header, newest on top; an edit form's Save waits for a change) ·
  amended 2026-12-07 (**owner decision**: route-change focus and scroll, account pages
  for a logged-in user, pending labels, Retry on failed reads, focus on a refused field,
  Indian grouping of counts, field limits from the contract)
- **Brief:** stack (React frontend), §6
- **Principles:** XIII, VI, VII, IX

## Decision

### Foundation
- **Stack**: React + TypeScript `strict`, Vite, React Router (data router, for navigation
  blocking), TanStack Query.
  - The client and types are generated from the committed OpenAPI (ADR-0008).
  - Forms use the shared Zod schemas.
  - There is exactly one component library: **React Aria Components**, chosen in the
    slice-0 plan by accessibility support and virtualised-table fit. It provides
    `alertdialog` semantics with focus trap and return, and pairs with TanStack Virtual
    for the 500-line editor. Styling uses CSS Modules, so no runtime style injection
    conflicts with the strict CSP.
  - Look (amended 2026-12-02, slice 8): design tokens in `styles/global.css`; shared
    pieces `PageHeader`, `Card`, `StatusBadge` (a coloured pill whose words always say the
    status), `Timeline` and `FormField`; table and page styles in `styles/table.module.css`
    and `styles/page.module.css`, which the area modules reuse by `composes`. Tables sit in
    a card that scrolls sideways on its own, with numbers and money right-aligned. Links in
    tables and navigation have no underline until hover (they keep a heavier weight, so
    axe's link-in-text-block still passes); links in prose keep it.
    At 640px and below, the Orders, Approvals, Vendors and Users lists show each row as a
    card (title and status on top, secondary text and amount below), and editor lines
    stack. *Amended 2026-12-04 (owner decision):* no table scrolls sideways there. The
    order's lines, a receipt's lines, both Outstanding report views (and a report row's
    lines) and the Profile sessions table show each row as a card whose columns stay
    rows of their own (`.stack`): the title first, then "label  value", values and money
    on the right. Tables show short dates ("2 Dec 2026, 10:45"); detail pages keep long ones. An
    order's and a vendor's header (pills and actions) is the same on every tab. Home shows
    role-aware counts, each a list's own `total` read as a page of one (no count endpoint).
    At 640px and below the main navigation sits behind a three-bar button named "Menu" (a disclosure:
    `aria-expanded` and `aria-controls`), which closes on following a link and on Escape,
    returning focus to the button.
- **Auth flow**:
  - A `401 ACCESS_TOKEN_EXPIRED` from any request triggers one refresh. No other `401`
    does: a login failure or `UNAUTHENTICATED` is shown or sent to login as it is. The
    refresh is single-flight within a tab. Tabs are not coordinated (amended 2026-11-03,
    POC scope, owner decision): each tab refreshes on its own, and ADR-0017's 10-second
    sibling window lets those concurrent refreshes all succeed.
  - Queued requests then retry, each once. A refresh that fails with `SESSION_EXPIRED` or
    `SESSION_REVOKED` shows "Your session has expired. Please log in again." and goes to
    `/login?returnTo=…`, keeping the page to return to. For `SESSION_REVOKED` the message
    is "You were logged out because <reason>. Please log in again." when the problem has
    a `reason`, and "You've been logged out. Please log in again." when it doesn't
    (amended 2026-11-03).
  - Only a refresh refused with `SESSION_EXPIRED`, `SESSION_REVOKED`, `ACCOUNT_DEACTIVATED`
    or `UNAUTHENTICATED` ends the session (amended 2026-11-03, owner decision). A network
    failure or a server error (5xx) keeps it: the waiting calls fail with that error, and
    the next call tries again.
  - `401 ACCOUNT_DEACTIVATED`, `SESSION_REVOKED` or `SESSION_EXPIRED` from any request
    goes to login and shows its message (ADR-0017 checks the session on every request,
    amended 2026-11-03).
  - The CSRF token is read from its cookie and sent as `X-CSRF-Token`.
  - Role-based routes only hide what the user can't use.
  - A user with no role is routed to the Access pending screen. A `403 NO_ROLE_ASSIGNED`
    from any request does the same.
- **Errors**:
  - One mapping from `code` to user messages and actions.
  - `VERSION_CONFLICT` offers a reload of the latest version. `503` offers a retry.
  - Error boundaries wrap each route, and error screens show the `requestId`.
- **Toasts** *(added 2026-12-03, owner decision)*: one toast stack, above the routes, so a
  toast survives navigation and the account pages have it too. At most 3 at a time; an
  error or warning is never pushed out by a success.
  - **Success**: a short confirmation of an action that names what it acted on
    ("PO-2026-27-000004 approved"). Polite (`role="status"`), with a close button. It
    stays at least 6 seconds, longer while the pointer or focus is on it. A newer success
    replaces it.
  - **Error and warning**: a failure of an action or form submit that isn't tied to one
    field: login refusals, the session-ended reason on Login, permission denied, a rate
    limit with its wait, network and server failures. An alert (`role="alert"`) with its
    own colour and icon, and an optional action (Reload, Resend, Sign up…). It stays
    until dismissed or the action is retried. Messages come from the one code mapping.
  - **Stays inline**: field validation; a server error tied to one field, on that field
    (email in use, duplicate vendor name, inactive vendor); whole-page states (load
    failed, not found, forbidden, empty, Access pending, banners); the account outcome
    pages that are the result with a next step (Signup "check your email", Forgot sent,
    Verify and Reset done).
  - Errors from an action confirmed in a dialog stay in the dialog (below), except a
    version conflict.
  - **Placement** *(amended 2026-12-07, owner decision)*: top right, just below the app
    header (the shell publishes its height as `--app-header-height`), so a toast never
    covers the navigation, the menu or the user button; on the account pages, which have
    no header, at the top. Newest on top. At 640px wide or less, full width across the
    top. Timing, roles, hover pause and dismiss are unchanged.
- **Navigation and forms** *(added 2026-12-07, owner decision)*:
  - A new path starts at the top (React Router's `ScrollRestoration`; back and forward
    restore the position) with focus on `<main>`. A change of the query alone (a filter,
    a list's page) moves neither.
  - Login, signup and forgot password send a logged-in user on, to the safe page to
    return to or Home; not right after a logout. The emailed links, verify-email and
    reset-password, are left alone: the link may be for another account, and a
    logged-in user who forgot the password Profile asks for (or is on a shared browser)
    must still be able to reset it (amended 2026-12-08).
  - A form's primary button (`SubmitButton`) is disabled while its request runs and says
    so: "Saving…", "Creating…", "Changing…", "Logging in…"; Log out says "Logging out…".
  - A failed read the user can retry (offline, `503`) offers Retry: the account behind
    every page, the access request, and each Home count (which says "Couldn't load"
    instead of a dash).
  - After a save the API refused, focus moves to the first field marked invalid
    (`useFocusFirstError`): vendor form, signup, change password, verify-email.
  - Quantities, counts and list totals use Indian grouping (`formatCount`, 1,00,000), as
    money does.
  - Email (254), name (100) and new-password (128) fields stop at the contract's limits.
- **Money**: a branded `DecimalString` type, with lint banning arithmetic or `Number()` on
  it. Formatted with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR',
  minimumFractionDigits: 2, maximumFractionDigits: 4 })`.
- **Lists**: page numbers matching the API envelope. Filters, sort and page are kept in the
  URL query, so views are shareable and survive a reload. Search is debounced (300 ms).
- **UX safety**:
  - Every view has loading, empty and error states.
  - Submit buttons are disabled while a request is pending.
  - A UUID `Idempotency-Key` is generated per create attempt and reused on retry.
- **500-line order editor**: a virtualised table with row-level validation from the Zod
  schema. The array order is the line order (ADR-0009).
- **Accessibility and security**:
  - WCAG 2.1 AA, with axe in the component and end-to-end tests.
  - CSP `default-src 'self'` with no inline scripts (served by nginx).
  - Lint bans `dangerouslySetInnerHTML`. All user-supplied text (access-request messages,
    notes, reasons) renders as text.
  - Dependency audit in CI.
- **Browser support**: the latest 2 versions of Chrome, Edge, Firefox and Safari, which
  is also the build target. Playwright runs Chromium on every pull request, on `main` and
  nightly.
  - *Amended 2026-12-07 (owner decision):* the Firefox and WebKit runs on `main` and
    nightly are dropped: only Chrome is needed, so the other browsers are no longer
    tested. The build target is unchanged. `E2E_BROWSERS` can still name `firefox` or
    `webkit` for a local run.
- **Performance**: route-level code splitting. Budgets and editor targets are in ADR-0012.

### Confirmation dialogs
**Rule: confirm any action that can't be undone, ends something, or changes what another
person can do.** Reversible saves are **not** confirmed: saving a draft, editing the
profile, editing vendor details, reactivating a vendor. People who see too many dialogs
learn to click "OK" without reading, so each dialog has to be worth reading.

Dialogs are a frontend safeguard. They rely on `GET /api/approval-policy` (ADR-0002) and
the multi-line receipt command (ADR-0011). The server enforces every rule regardless.

**One shared `ConfirmDialog` component:**
- **Wording**:
  - The title names the action and the object ("Cancel order PO-2026-27-000123?").
  - The body states the consequence in plain words, plus the key facts.
  - The confirm button is labelled with the action ("Cancel order"), never "OK" or "Yes".
    Destructive actions use the danger style.
- **Focus and closing**:
  - Initial focus goes to the safe button, not the confirm button.
  - Escape, the safe button and clicking outside all close the dialog.
- **Accessibility**: `role="alertdialog"`, labelled and described by its title and body,
  focus trapped inside, and returned to the trigger afterwards.
- **Reasons**: when a reason is required, the field is inside the dialog, and confirm is
  disabled until the reason is valid.
- **While the request runs**: confirm is disabled and shows progress, so a double click
  can't send twice. A retry reuses the same `Idempotency-Key` where the endpoint takes one.
- **Server errors** (`ORDER_FULLY_RECEIVED`, a rate limit, permission denied, …) are shown
  **inside** the dialog, with what to do next, and a reason typed there is kept so confirm
  can be retried. A failure meaning the order moved on offers "Reload order". *Amended
  2026-12-03 (owner decision):* a `409 VERSION_CONFLICT` can't succeed on retry, so it
  closes the dialog and shows an error toast with "Reload" ("Reload order" for orders).

**Where (dialog content in brackets):**

Buyer:
- **Submit order** [the saved total; "Will be auto-approved" or "Will go to the Approver
  for approval", worked out from `GET /api/approval-policy`; "You can't edit it after
  submitting; you can withdraw it while it's pending". The dialog says the outcome is
  *expected*: the server's result is what counts, and the page shows the actual outcome
  afterwards.]
- **Withdraw pending order** [required reason; "It returns to Draft, and approval starts
  again when you resubmit"]
- **Delete draft** [PO number, vendor, line count, total; "This permanently deletes the
  draft"]
- **Record receipt** [for each line in the command: receiving N, received so far R,
  outstanding after M. When a line becomes fully received: "This marks line X as fully
  received. Receipts can't be changed or undone."]
- **Deactivate vendor** [how many of the caller's draft orders use it; "Orders using it
  can't be submitted or approved until it's reactivated"]
- Reactivate vendor: no dialog, because it's reversible.

Approver:
- **Approve** [PO number, buyer, vendor, total; "The buyer can then receive goods; the
  order can't be edited"]
- **Reject** [required reason; "Rejection is final; the buyer must raise a new order"]
- **Cancel approved order** [required reason; per-line ordered and received, summarised
  as, for example, "2 of 5 lines complete, 1 partly received" (amended 2026-11-24, the
  same wording as ADR-0011's display); "Cancelling is final; no further
  receipts can be recorded"]

Admin:
- (Amended 2026-11-04: the open-order counts in the change-role and deactivate dialogs
  arrive with orders, ADR-0019.)
- **Change role** [old → new role set; the user's open-order counts; "Their sessions will
  end and they'll need to log in again"]
  - Assigning a first role to a no-role user also says it resolves their access request.
  - Assigning Buyer + Approver to the only Approver warns that their own orders above the
    threshold can't be approved (ADR-0002).
- **Deactivate user** [open-order counts; "They'll be logged out everywhere and can't log
  in"]
- **Reactivate user** [a short confirm]
- **Send password reset** [the user's email; "Their current password keeps working until
  they complete the reset"]
- **Dismiss access request** [an optional note, shown to the user]

Everyone:
- **Log out everywhere** ["Every device, including this one, will be logged out"]
- **Revoke a session** [device, last used. Revoking the current session says it logs you
  out.]
- **Change password** ["Your other sessions will be logged out"]
- **Leaving a page with unsaved edits** (draft order form, profile, vendor form) ["Discard
  your unsaved changes?"]. It uses the router's navigation blocker for in-app navigation,
  and `beforeunload` for reloads and tab closes. The browser shows its own text there.
  *Amended 2026-12-07 (owner decision):* on an edit form (vendor, draft order, profile
  name; the admin role dialog already works so) Save stays disabled until a value differs
  from what was loaded, compared trimmed; undoing the edit disables it again. The guard
  and the button use the one check (`forms/changed.ts`). Create forms are unchanged.

*Amended 2026-12-03, owner decision: one layout and shorter wording.* Where this and the
lists above differ, this wins.
- **Layout**: the title is a question naming the subject ("Submit PO-…?"). Below it, a light
  inset summary block with the values in bold: an order's PO number, vendor (as submitted,
  once submitted) and total; a user's name and email; a vendor's name; a session's device
  and last use. Then one short consequence line, never repeating the summary. A warning
  sits in a warning box, not plain text. About 440px wide; at 360px, the full width less
  the gutters.
- **Buttons**: the primary names the action: "Submit order", "Approve order", "Reject
  order", "Withdraw order", "Record receipt", "Delete draft", "Deactivate vendor".
  Destructive actions keep the danger style. The safe button is "Cancel" everywhere,
  except Cancel order ("Keep order") and unsaved changes ("Keep editing"). The page
  buttons that open the dialogs keep their labels.
- **Submit order**: "Approved automatically: at or below ₹<lowest threshold>." or "Goes to
  approval. You can withdraw it while it's pending."; until the policy is read, or when it
  can't be, "Approval is decided when you submit." No "expected" wording.
- **Approve**: "The buyer can then record deliveries."
- **Delete draft**: "This permanently deletes the draft and its history." (no line count).
- **Record receipt**: a table (Line · Receiving · Outstanding after) with a "Fully
  received" pill on each line the receipt completes, and one footer: "Received on <date>.
  Receipts can't be changed." No per-line warning.
- **Cancel approved order**: the summary, what was received, then "Cancelling is final. No
  more goods can be received."
- **Deactivate vendor**: when the draft count can't be read, its line is left out.
- **Change role**: the user, old → new, the open-order counts, and the only-Approver
  warning in the warning box; "Their sessions will end…" only once a different role set
  is chosen.
- **Change password**: no dialog. A hint under the form says "Changing it logs out your
  other sessions."; a field's error shows at the field and any other failure in an error
  toast.
- The other dialogs keep their wording in the new layout.

### Screens
- **Account pages** (public): signup, verify-email, forgot-password and reset-password.
  - Signup asks for name and work email only. The verification link opens "Choose your
    password", with the name pre-filled and editable and a refused link said on arrival;
    setting it confirms the email and logs the user in, landing where login
    does (Access pending for a new account). *Amended 2026-11-30 (owner decision,
    ADR-0017).*
  - Every set-password form (choose, reset or set from a link, change password) has
    Confirm password, checked on the page ("The passwords don't match."), and one
    Show passwords / Hide passwords toggle for its new-password fields.
  - Each shows the specific outcome: a confirmation when the email is sent, otherwise the
    message for the API's code (`EMAIL_IN_USE`, `ACCOUNT_NOT_FOUND`,
    `ACCOUNT_ALREADY_VERIFIED`, `ACCOUNT_DEACTIVATED`, `TOKEN_EXPIRED`, `TOKEN_USED`,
    `TOKEN_SUPERSEDED`, `INVALID_TOKEN`), with its next step
    (ADR-0017, amended 2026-11-02).
  - Password fields show the policy, and field errors come from the API field codes.
  - Pages that receive a token post it once and then remove it from the URL (history
    replace).
- **Access pending** (verified user with no role):
  - "Your account is active, but an administrator hasn't assigned you a role yet. You
    can't raise or approve orders until then."
  - Shows the date they signed up.
  - A "Message the administrator" form (plain text, 1–500 characters). Once sent, the
    screen shows "Request sent on …". It shows the admin's note if the request was
    dismissed, and the user can send another.
  - Links to profile and logout. After a role is assigned, the user's session ends and the
    next login lands on the role's home screen.
- **Profile** (`/profile`, every user, with or without a role):
  - edit the name
  - email, roles and status shown read-only
  - a change-password form
  - active sessions (device from user agent, IP, last used, "this device"), with
    revoke-one and log-out-everywhere
- **Admin Users screen**:
  - a paginated list with role (including "No role"), status and name/email search filters
    held in the URL
  - a role dropdown (Buyer / Approver / Buyer + Approver)
  - deactivate and reactivate; send a reset email
  - Admin rows are read-only, and the admin's own row offers no actions.
  - An **Access requests** tab: a paginated list with a status filter, showing the user,
    message, dates and actions "Assign role" (opens the role dialog) and "Dismiss".
- **Nav**:
  - Approvers see a pending-approvals count, read from the approval queue's `total` with
    `pageSize=1`.
  - Admins see an open access-request count badge on Users (`status=OPEN&pageSize=1`).
  - Both refresh every 60 s, on window focus and after each related action.
- **Back links** (amended 2026-12-03, owner decision): sub-pages show one shared "← Label"
  link above the title, small and muted; top-level nav pages have none. An order (both
  tabs) goes back to the list it was opened from (Orders, Approvals, Outstanding, Home;
  Orders by default); Edit order to its PO; New order to Orders; vendor pages, Add vendor
  to Vendors; Edit vendor to the vendor; signup, verify-email, reset-password and
  forgot-password to log in. A list comes back with the query it was left with (filters,
  page), remembered by the logged-in layout. An editor's back link goes through the
  unsaved-changes guard.
- **All screens**: login, signup, verify-email, forgot-password, reset-password, access
  pending, profile, my orders, order editor, order detail with audit timeline, approver
  queue, vendors, outstanding report, admin audit log, admin users (with access requests).

## Tests
- Vitest + Testing Library for units and components, with MSW handlers generated from the
  OpenAPI.
- **ConfirmDialog**:
  - a component test per dialog: content and facts, initial focus on the safe button,
    Escape and outside-click close, confirm disabled while pending (a double click sends
    one request), reason validation, server error shown inside with its next step
  - axe on every dialog
  - no dialog on the reversible saves listed above
- Playwright against the docker compose stack:
  - login and silent refresh (an expired access token is refreshed transparently)
  - create → submit (dialog shows the expected outcome) → approve → partial receipt
  - receipt that fully receives a line (dialog shows the fully-received wording)
  - cancel with reason
  - delete draft
  - editing a locked order shows the `ORDER_LOCKED` message
  - 404/403 visibility between buyers and roles
  - `VERSION_CONFLICT`: a stale edit shows the conflict toast with Reload (amended 2026-12-03)
  - toasts: creating an order confirms it on the order page; a wrong password shows an
    error toast that stays (added 2026-12-03)
  - logout and logout-all
  - signup → verification email (via Mailpit) → choose the password → Access pending → send an
    access request → admin assigns a role from the request → user logs in to the Buyer home
  - an admin dismisses a request with a note, and the user sees it
  - forgot-password → reset email → reset → old sessions logged out
  - profile edit, change password, revoke another session (that session is sent to login on
    its next refresh)
  - an admin changes a user's role (that user is sent to login, and the new role applies
    afterwards) and deactivates a user
  - unsaved-changes guard on the draft form (in-app navigation blocked; confirm discards)
  - the pending-approvals count and the access-request badge update after an action
- axe checks on every screen. A bundle-budget check. The editor interaction benchmark.
