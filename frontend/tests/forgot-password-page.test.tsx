import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { fakeApi, problem } from './support/fake-api';
import { renderApp } from './support/render-app';

// The forgot-password page (ADR-0018 "Account pages"; spec US5 scenarios 1, 4).

afterEach(() => {
  vi.unstubAllGlobals();
});

async function ask(user: ReturnType<typeof renderApp>['user'], email = 'asha@example.local') {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.click(screen.getByRole('button', { name: 'Send reset link' }));
}

describe('[FR-ACC-05] forgot-password page', () => {
  it('[FR-ACC-05] posts the email and says where the link went', async () => {
    const seen = fakeApi({
      'POST /auth/forgot-password': () => new Response(null, { status: 202 }),
    });
    const { user } = renderApp('/forgot-password');
    await ask(user);
    // The page's own outcome, not the toast (whose region is named Notifications).
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent(
      'We sent a password reset link to asha@example.local.',
    );
    expect(await seen.find((r) => r.method === 'POST')?.json()).toEqual({
      email: 'asha@example.local',
    });
    expect(screen.queryByRole('button', { name: 'Send reset link' })).not.toBeInTheDocument();
  });

  it('[FR-ACC-05] an unknown email says so and offers signup', async () => {
    fakeApi({ 'POST /auth/forgot-password': () => problem(404, 'ACCOUNT_NOT_FOUND') });
    const { user, router } = renderApp('/forgot-password');
    await ask(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^No account found with this email\.$/);
    const toast = alert.parentElement;
    if (!toast) throw new Error('the alert is not in a toast');
    await user.click(within(toast).getByRole('button', { name: 'Sign up' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/signup');
    });
  });

  it('[FR-ACC-05] a refusal clears once the email is edited', async () => {
    fakeApi({ 'POST /auth/forgot-password': () => problem(404, 'ACCOUNT_NOT_FOUND') });
    const { user } = renderApp('/forgot-password');
    await ask(user);
    await screen.findByRole('alert');
    await user.type(screen.getByLabelText('Email'), 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('[FR-ACC-05] a deactivated account says so, with its next step', async () => {
    fakeApi({ 'POST /auth/forgot-password': () => problem(401, 'ACCOUNT_DEACTIVATED') });
    const { user } = renderApp('/forgot-password');
    await ask(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account has been deactivated. Contact an admin.',
    );
    expect(screen.queryByRole('link', { name: 'Sign up' })).not.toBeInTheDocument();
  });

  it('[NFR-SEC-08] the rate limit says how many minutes to wait', async () => {
    fakeApi({
      'POST /auth/forgot-password': () =>
        problem(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1500' } }),
    });
    const { user } = renderApp('/forgot-password');
    await ask(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You've made too many requests in a short time. Try again in 25 minutes.",
    );
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeEnabled();
  });

  it('[NFR-FE-01] a field error is said at form level, with no highlighted field to check', async () => {
    fakeApi({
      'POST /auth/forgot-password': () =>
        problem(400, 'VALIDATION_FAILED', {
          details: [{ path: 'body.email', code: 'TOO_LONG' }],
        }),
    });
    const { user } = renderApp('/forgot-password');
    await ask(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some of the details are not valid. Email: This is too long.');
    expect(alert).not.toHaveTextContent(/highlighted/);
  });

  it('[FR-ACC-05] links back to login', async () => {
    fakeApi({});
    renderApp('/forgot-password');
    expect(await screen.findByRole('link', { name: 'Back to log in' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('[NFR-FE-08] has no accessibility violations', async () => {
    fakeApi({});
    renderApp('/forgot-password');
    await screen.findByRole('heading', { level: 1, name: 'Reset your password' });
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
