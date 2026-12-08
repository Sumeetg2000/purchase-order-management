import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, ME, problem } from './support/fake-api';
import { renderApp } from './support/render-app';

// The logged-out pages (login, signup, forgot password) send a user who is already logged
// in on: to the page they were returning to, or Home (ADR-0018). An emailed reset link
// still opens for them: they may have forgotten the password Profile asks for.

afterEach(() => {
  vi.unstubAllGlobals();
});

const emptyPage = { items: [], page: 1, pageSize: 20, total: 0 };

function loggedInApi() {
  return fakeApi({
    'GET /me': () => json(200, ME),
    'GET /orders': () => json(200, emptyPage),
    'GET /reports/outstanding': () => json(200, { ...emptyPage, asOf: '2026-12-02' }),
    'GET /vendors': () => json(200, emptyPage),
    'POST /auth/logout': () => new Response(null, { status: 204 }),
  });
}

describe('[NFR-FE-08] the logged-out pages with a user logged in', () => {
  it.each(['/login', '/signup', '/forgot-password'])('[NFR-FE-08] %s goes Home', async (path) => {
    loggedInApi();
    const { router } = renderApp(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
  });

  it('[NFR-FE-08] an emailed reset link still opens its form', async () => {
    loggedInApi();
    const { router } = renderApp('/reset-password#token=reset-token');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Set a new password' }),
    ).toBeVisible();
    await expect(
      screen.findByRole('heading', { level: 1, name: 'Welcome' }, { timeout: 300 }),
    ).rejects.toThrow();
    expect(router.state.location.pathname).toBe('/reset-password');
  });

  it('[NFR-FE-08] login goes to the safe page to return to', async () => {
    loggedInApi();
    const { router } = renderApp('/login?returnTo=%2Fvendors');
    expect(await screen.findByRole('heading', { level: 1, name: 'Vendors' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/vendors');
  });

  it('[NFR-FE-08] another origin to return to goes Home instead', async () => {
    loggedInApi();
    const { router } = renderApp('/login?returnTo=%2F%2Fevil.example');
    await screen.findByRole('heading', { level: 1, name: 'Welcome' });
    expect(router.state.location.pathname).toBe('/');
  });

  it('[NFR-FE-08] after Log out, the login page shows', async () => {
    loggedInApi();
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  });

  it('[NFR-FE-08] with nobody logged in, the page shows', async () => {
    fakeApi({ 'GET /me': () => problem(401, 'UNAUTHENTICATED') });
    renderApp('/signup');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign up' })).toBeVisible();
  });
});
