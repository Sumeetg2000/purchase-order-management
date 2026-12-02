# Feature Specification: Slice 8 — Visual polish

**Feature Branch**: `009-visual-polish`

**Created**: 2026-11-30

**Status**: Draft

**Input**: Owner, 2026-11-30: "Visual polish. Nothing fancy, but it must look clean and
professional to an experienced developer. Visual only: behaviour, routes, API and copy
unchanged. Keep CSS Modules (no new UI library)." It is a POC: simple, but good looking.

## Context

Slices 0–7 built a correct, accessible frontend with almost no visual design: one set of
colour variables, a plain header, and page-local styles. To a developer it reads as
unfinished. This slice gives it a small, consistent visual system. It adds no feature and
changes no role's rights (Principle X is not engaged), so no ADR records a decision beyond
ADR-0018's existing "CSS Modules, one component library" rule, which it keeps.

## Scope

- **Tokens** (`frontend/src/styles/global.css`): a spacing scale, a type scale (page
  title, section title, body, small), radii, shadows, a neutral palette and one accent.
  Every text and control colour pair meets WCAG 2.1 AA.
- **Layout**: page content max ~1200px, centred; forms ~640px; the account pages (login,
  signup, verify email, forgot and reset password) and Access pending are a centred
  ~420px card.
- **Shared pieces**, used on every page: PageHeader (title, optional description, actions
  on the right), Card, Button (primary, secondary, danger; sizes), FormField (label,
  hint, inline error), StatusBadge (colour plus text, never colour alone), and table
  styles (header, row hover, right-aligned numbers and money, empty/loading/error states).
- **Top navigation**: brand, links with a clear active state, the approval and
  access-request counts, and a user area (name, Profile, Log out).
- **Order page**: a summary card first, then the lines, then approval steps and the
  timeline.
- **Responsive** down to 360px wide: no horizontal page scroll; wide tables scroll inside
  their own container.

## Also in this slice: email-first signup (owner, 2026-11-30)

A behaviour and API change, recorded in ADR-0017 (amended 2026-11-30) and ADR-0018; the
"visual only" constraints below apply to the polish, not to this.

- Signup asks only for name and work email. The verification link opens "Choose your
  password" (Name, pre-filled and editable, + Password + Confirm password); submitting it
  verifies the email and sets the name and password, so only the mailbox owner ever sets
  them, then logs the user in (Access pending for a new account). A read-only
  `POST /auth/verify-email/lookup` gives the page the name and refuses a bad link on
  arrival (a new public endpoint: ADR-0004, ADR-0017).
- Verify-email no longer takes the signup password. An expired link still offers a new
  one; `EMAIL_IN_USE` stays for an active or deactivated address, and an unverified one
  just gets a new link.
- Every set-password form (choose, reset or set from a link, change password) has Confirm
  password ("The passwords don't match.") and a show/hide toggle.
- Breaking contract change (`POST /auth/verify-email` takes `name` and `newPassword`): the PR carries the `breaking`
  label and a "Breaking change:" line (ADR-0008).
- Requirements: FR-ACC-01, FR-ACC-02, FR-ACC-04, FR-ACC-05 (existing IDs).

## Constraints

- Visual only. Routes, API calls, behaviour, accessible names and on-screen copy are
  unchanged, so the existing unit, component and e2e tests pass unedited. (A test may
  change only where it asserts a class or a DOM wrapper, never a behaviour.)
- CSS Modules only; no new runtime dependency. No inline `style` attributes (strict CSP).
- The user area keeps Log out as a visible button: a dropdown menu would add a click and
  change behaviour.
- axe (WCAG 2.1 AA) stays clean on every page the e2e suite checks; the bundle budget
  (ADR-0012: 200 KB initial, 150 KB per lazy chunk, gzip) holds.
- Kept simple: a handful of shared components a mid-level React developer would write; no
  theming engine, no animation beyond the existing spinner, no dark mode.

## Requirements

Existing IDs only; this slice adds none.

- **NFR-FE-05** (accessibility): axe clean, AA contrast, visible focus on every control.
- **NFR-FE-07** (shell and pages): every page renders in the shell with the same layout.

## Success criteria

- Screenshots of login, Access pending, the order list and an order page, reviewed by the
  owner before the rest of the pages are converted.
- No page scrolls horizontally at 360px.
- `npm run gate` and `npm run e2e:local` green, unedited apart from class-level asserts.

## Out of scope

Dark mode, a design-system package, icons library, charts, new screens (a dashboard is a
new feature: ADR-0019 rules apply).
