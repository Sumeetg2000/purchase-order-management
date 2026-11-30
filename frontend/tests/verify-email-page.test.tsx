import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME, problem } from './support/fake-api';
import { renderApp } from './support/render-app';

// The verification link's page: the mailbox owner chooses the password (ADR-0017
// "Squatting", amended 2026-11-30; ADR-0018).

const TOKEN = 'B'.repeat(43);
const PASSWORD = 'the chosen passphrase';
const EMAIL = 'ravi@example.local';

const NO_ROLE = { ...ME, roles: [], email: EMAIL };

async function choose(user: UserEvent, password: string, confirm = password) {
  await user.type(await screen.findByLabelText('Password'), password);
  await user.type(screen.getByLabelText('Confirm password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Set password' }));
}

const verified = () => json(200, { email: EMAIL });

beforeEach(() => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('[NFR-FE-08] choose-your-password page', () => {
  it('[FR-ACC-02] asks for a password twice with the rule, clears the token from the address bar, and posts nothing until sent', async () => {
    const seen = fakeApi({});
    renderApp(`/verify-email#token=${TOKEN}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Choose your password' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'password');
    expect(
      screen.getByText('Use 12 to 128 characters. Common passwords are refused.'),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(seen).toHaveLength(0);
  });

  it('[FR-ACC-02] different passwords are refused on the page, sending nothing', async () => {
    const seen = fakeApi({});
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD, 'another passphrase');
    expect(await screen.findByText("The passwords don't match.")).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('aria-invalid', 'true');
    expect(seen).toHaveLength(0);
  });

  it('[FR-ACC-02] show and hide reveal both fields, and hide them again', async () => {
    fakeApi({});
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Show passwords' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide passwords' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'password');
  });

  it('[FR-ACC-02] posts the token and the password, then logs in and goes on as after login', async () => {
    const seen = fakeApi({
      'POST /auth/verify-email': verified,
      'POST /auth/login': () => json(200, NO_ROLE),
      'GET /me': () => json(200, NO_ROLE),
      'GET /me/access-request': () => problem(404, 'NOT_FOUND'),
    });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Access pending' }),
    ).toBeInTheDocument();
    const posts = seen.filter((request) => request.method === 'POST');
    expect(await posts[0]?.json()).toEqual({ token: TOKEN, newPassword: PASSWORD });
    expect(await posts[1]?.json()).toEqual({ email: EMAIL, password: PASSWORD });
  });

  it('[FR-ACC-02] if the login after it fails, says the password is set and offers login', async () => {
    fakeApi({
      'POST /auth/verify-email': verified,
      'POST /auth/login': () => problem(429, 'RATE_LIMITED', { headers: { 'Retry-After': '60' } }),
    });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your email is confirmed and your password is set.',
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });

  it('[FR-ACC-04] a refused password is shown on the field, and the user can try again', async () => {
    fakeApi({
      'POST /auth/verify-email': () =>
        problem(400, 'VALIDATION_FAILED', {
          details: [{ path: 'body.newPassword', code: 'PASSWORD_TOO_COMMON' }],
        }),
    });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, 'password1234');
    expect(
      await screen.findByText('This password is too common. Choose another.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Set password' })).toBeEnabled();
  });

  it('[FR-ACC-02] a link for an account already verified says so, and offers login', async () => {
    fakeApi({ 'POST /auth/verify-email': () => problem(409, 'ACCOUNT_ALREADY_VERIFIED') });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /This account is already verified\./,
    );
  });

  it.each([
    ['TOKEN_USED', 'This link has already been used.'],
    ['TOKEN_SUPERSEDED', 'A newer link was sent. Use the latest email.'],
    ['INVALID_TOKEN', "This link isn't valid."],
  ])('[FR-ACC-03] %s shows its own message', async (code, message) => {
    fakeApi({ 'POST /auth/verify-email': () => problem(400, code) });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('[NFR-FE-01] a refused resend email is named at form level', async () => {
    fakeApi({
      'POST /auth/verify-email': () => problem(400, 'TOKEN_EXPIRED'),
      'POST /auth/resend-verification': () =>
        problem(400, 'VALIDATION_FAILED', {
          details: [{ path: 'body.email', code: 'INVALID_FORMAT' }],
        }),
    });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    await user.type(await screen.findByLabelText('Work email'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Send a new link' }));
    expect(
      await screen.findByText(
        'Some of the details are not valid. Work email: This is not in the expected format. Correct them and try again.',
      ),
    ).toBeInTheDocument();
  });

  it('[FR-ACC-02] an expired link offers a new one, sent to the address given', async () => {
    const seen = fakeApi({
      'POST /auth/verify-email': () => problem(400, 'TOKEN_EXPIRED'),
      'POST /auth/resend-verification': () => new Response(null, { status: 202 }),
    });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    await choose(user, PASSWORD);
    // The form below is the next step, so the message leaves out its own.
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This link has expired\.$/);
    await user.type(screen.getByLabelText('Work email'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Send a new link' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'We sent a new verification link to ravi@example.local.',
    );
    expect(await seen[1]?.json()).toEqual({ email: EMAIL });
  });

  it('[NFR-FE-08] without a token in the link, says the link is invalid', async () => {
    window.history.replaceState(null, '', '/verify-email');
    fakeApi({});
    renderApp('/verify-email');
    expect(await screen.findByRole('alert')).toHaveTextContent("This link isn't valid.");
  });

  it('[NFR-FE-08] has no accessibility violations', async () => {
    fakeApi({ 'POST /auth/verify-email': () => problem(400, 'TOKEN_EXPIRED') });
    const { user } = renderApp(`/verify-email#token=${TOKEN}`);
    expect(await axeViolations(document.body)).toEqual([]);
    await choose(user, PASSWORD, 'not the same passphrase');
    await screen.findByText("The passwords don't match.");
    expect(await axeViolations(document.body)).toEqual([]);
    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Set password' }));
    await screen.findByRole('alert');
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
