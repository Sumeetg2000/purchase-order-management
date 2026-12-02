# Tasks: Slice 8 — Visual polish

Spec: [spec.md](spec.md). Visual only; existing tests are the safety net.

## Format: `- [ ] T### Outcome — files`

## Phase 1: Foundation (stop for screenshots after T006)

- [X] T001 Tokens: spacing, type, radius, shadow, neutral palette + accent, AA — `frontend/src/styles/global.css`
- [X] T002 Controls: Button primary/secondary/danger, small size, field and input styles — `frontend/src/styles/controls.module.css`
- [X] T003 Shared components: PageHeader, Card, FormField, StatusBadge; table styles — `frontend/src/components/`, `frontend/src/styles/table.module.css`
- [X] T004 Shell: brand, nav with active state and counts, user area, 1200px content, responsive — `frontend/src/app/Shell.*`
- [X] T005 Account pages and Access pending as a centred 420px card — `frontend/src/pages/account/*`, `frontend/src/pages/AccessPending.tsx`
- [X] T006 Screenshots of login, Access pending, order list and an order page; owner review

## Phase 1b: Email-first signup (ADR-0017 amended 2026-11-30)

- [X] T014 Backend tests first: signup without password, unverified re-signup sends a new link, verify chooses the password (policy, already-verified, deactivated, order of checks, squatter) — `backend/tests/integration/{accounts,forgot-password,reset-password,security-log}.test.ts`
- [X] T015 Contract and service: `signupBody {name,email}`, `verifyEmailBody {token,newPassword}` → `200 {email}`; drop `email_verification_failed` — `packages/contracts`, `backend/src/accounts`, `backend/src/observability/security-log.ts`, `backend/src/mail/templates.ts`
- [X] T016 Web tests first, then pages: signup without password; "Choose your password" logs in; Confirm password and show/hide on choose, reset and change password — `frontend/tests/*`, `frontend/src/components/NewPasswordFields.tsx`, `frontend/src/pages/account/*`, `frontend/src/pages/profile/PasswordSection.tsx`
- [X] T017 e2e helpers and specs, ADR-0017/0018, walkthrough — `frontend/e2e`, `docs/`
- [X] T019 Owner review (2026-11-30): Choose your password shows the name pre-filled and editable (lookup endpoint, tests first); the two forgot-password tests restored; the skip link's shadow hidden — `backend`, `packages/contracts`, `frontend`, `docs/adr/{0004,0017,0018}`
- [X] T018 PR labelled `breaking` with a "Breaking change:" line; `/security-review` (auth change)
- [X] T020 Owner review (2026-12-02): a new signup logging in before its link is used gets `ACCOUNT_NOT_VERIFIED`, not `PASSWORD_NOT_SET` — `backend/src/auth/service.ts`, `docs/adr/0017`

## Phase 2: Pages (after owner review)

- [X] T007 Order list and order page: summary card, lines, approval steps, timeline — `frontend/src/pages/orders/*`
- [X] T008 Order editor and dialogs — `frontend/src/pages/orders/*`, `frontend/src/components/ConfirmDialog.*`
- [X] T009 Vendors — `frontend/src/pages/vendors/*`
- [X] T010 Approvals, admin users and access requests — `frontend/src/pages/approvals/*`, `frontend/src/pages/admin/*`
- [X] T011 Outstanding report, profile, home, not found, forbidden — remaining pages

## Phase 3: Polish

- [X] T012 360px check on every page; no horizontal page scroll
- [X] T013 Gate (incl. bundle budget), e2e:local (axe), screenshots of the rest
- [X] T021 Owner screenshot review (2026-12-02), frontend only: Home count cards by role; editor in a card with one vendor field, aligned cells, prices to 2 dp, stacked lines at ≤640px; list rows as cards at ≤640px; order and vendor headers kept across tabs; short table dates; profile sessions width; Users actions on one row; vendor history as label/value rows; one cancelled pill; inline select filters; Not found and Forbidden as centred cards; Submit dialog wording — `frontend/src/**`, `frontend/tests/*`, `docs/adr/0018`
