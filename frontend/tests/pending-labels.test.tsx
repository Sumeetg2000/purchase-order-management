import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, ME, problem, type Handler } from './support/fake-api';
import { renderApp } from './support/render-app';

// While a form's request runs, its primary button is disabled and says what is happening
// ("Saving…"), as a confirmation dialog's does (ADR-0018). One shared button.

afterEach(() => {
  vi.unstubAllGlobals();
});

const emptyPage = { items: [], page: 1, pageSize: 20, total: 0 };

/** A handler that answers only once released. */
function held(answer: () => Response) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const handler: Handler = async () => {
    await gate;
    return answer();
  };
  return { handler, release };
}

function profileApi(handlers: Record<string, Handler>) {
  return fakeApi({
    'GET /me': () => json(200, ME),
    'GET /auth/sessions': () => json(200, { ...emptyPage, items: [] }),
    ...handlers,
  });
}

describe('[NFR-FE-04] pending labels', () => {
  it('[NFR-FE-04] Save name says "Saving…" and is disabled while it saves', async () => {
    const patch = held(() => json(200, { ...ME, name: 'Asha R. Rao' }));
    profileApi({ 'PATCH /me': patch.handler });
    const { user } = renderApp('/profile');
    await user.type(await screen.findByLabelText('Name'), ' Jr');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    patch.release();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save name' })).toBeInTheDocument();
    });
  });

  it('[NFR-FE-04] Change password says "Changing…" and is disabled while it runs', async () => {
    const change = held(() => new Response(null, { status: 204 }));
    profileApi({ 'POST /auth/change-password': change.handler });
    const { user } = renderApp('/profile');
    await user.type(await screen.findByLabelText('Current password'), 'old passphrase 1');
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase');
    await user.type(screen.getByLabelText('Confirm password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.getByRole('button', { name: 'Changing…' })).toBeDisabled();
    change.release();
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeEnabled();
  });

  it('[NFR-FE-04] Log in says "Logging in…" and is disabled while it runs', async () => {
    const login = held(() => problem(401, 'INCORRECT_PASSWORD'));
    fakeApi({
      'GET /me': () => problem(401, 'UNAUTHENTICATED'),
      'POST /auth/login': login.handler,
    });
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'asha@example.local');
    await user.type(screen.getByLabelText('Password'), 'not the password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByRole('button', { name: 'Logging in…' })).toBeDisabled();
    login.release();
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('[NFR-FE-04] Log out says "Logging out…" and is disabled while it runs', async () => {
    const logout = held(() => new Response(null, { status: 204 }));
    fakeApi({
      'GET /me': () => json(200, ME),
      'GET /orders': () => json(200, emptyPage),
      'GET /reports/outstanding': () => json(200, { ...emptyPage, asOf: '2026-12-02' }),
      'POST /auth/logout': logout.handler,
    });
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(screen.getByRole('button', { name: 'Logging out…' })).toBeDisabled();
    logout.release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  });
});
