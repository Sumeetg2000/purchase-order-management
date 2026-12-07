import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../src/app/providers';
import { buildRoutes } from '../src/app/router';
import { axeViolations } from './support/axe';
import { fakeApi, problem } from './support/fake-api';

// The reset / set-password page (ADR-0017 links, ADR-0018; spec US1 scenario 11).

const TOKEN = 'A'.repeat(43);

beforeEach(() => {
  // The link's fragment, as the browser holds it.
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPage() {
  const router = createMemoryRouter(buildRoutes({ includeDemo: false }), {
    initialEntries: [`/reset-password#token=${TOKEN}`],
  });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { user: userEvent.setup(), router };
}

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  password: string,
  confirm = password,
) {
  await user.type(await screen.findByLabelText('New password'), password);
  await user.type(screen.getByLabelText('Confirm password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Set password' }));
}

describe('[NFR-FE-08] reset-password page', () => {
  it('[NFR-FE-08] removes the token from the address bar as soon as it is read', async () => {
    fakeApi({});
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Set a new password' });
    expect(window.location.hash).toBe('');
  });

  it('[NFR-FE-08] posts the token with the new password, then offers login', async () => {
    const seen = fakeApi({
      'POST /auth/reset-password': () => new Response(null, { status: 204 }),
    });
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase');
    // The page's own outcome, not the toast (whose region is named Notifications).
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent(
      'Your password is set.',
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
    expect(await seen.find((r) => r.method === 'POST')?.json()).toEqual({
      token: TOKEN,
      newPassword: 'a brand new passphrase',
    });
  });

  it("[FR-ACC-05] a confirmation that doesn't match is refused on the page, sending nothing", async () => {
    const seen = fakeApi({});
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase', 'another passphrase');
    expect(await screen.findByText("The passwords don't match.")).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('aria-invalid', 'true');
    // The form posts nothing (the page's own check of who is logged in aside).
    expect(seen.filter((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('[FR-ACC-05] show and hide reveal both fields', async () => {
    fakeApi({});
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Show passwords' }));
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide passwords' }));
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'password');
  });

  it('[NFR-FE-08] states the password rule', async () => {
    fakeApi({});
    renderPage();
    expect(
      await screen.findByText('Use 12 to 128 characters. Common passwords are refused.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['TOKEN_EXPIRED', 'This link has expired.'],
    ['TOKEN_USED', 'This link has already been used.'],
    ['TOKEN_SUPERSEDED', 'A newer link was sent. Use the latest email.'],
    ['INVALID_TOKEN', "This link isn't valid."],
  ])('[FR-ACC-03] %s shows its own message', async (code, message) => {
    fakeApi({ 'POST /auth/reset-password': () => problem(400, code) });
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it.each(['TOKEN_EXPIRED', 'INVALID_TOKEN'])(
    '[FR-ACC-05] %s offers forgot-password for a new link',
    async (code) => {
      fakeApi({ 'POST /auth/reset-password': () => problem(400, code) });
      const { user, router } = renderPage();
      await choose(user, 'a brand new passphrase');
      // The toast's action is the next step: the message doesn't also say to request one.
      const alert = await screen.findByRole('alert');
      expect(alert).not.toHaveTextContent('Request a new one.');
      const toast = alert.parentElement;
      if (!toast) throw new Error('the alert is not in a toast');
      await user.click(within(toast).getByRole('button', { name: 'Request a new link' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/forgot-password');
      });
    },
  );

  it('[FR-ACC-05] a superseded link points to the latest email, not to a new link', async () => {
    fakeApi({ 'POST /auth/reset-password': () => problem(400, 'TOKEN_SUPERSEDED') });
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase');
    await screen.findByRole('alert');
    expect(screen.queryByRole('link', { name: 'Request a new link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request a new link' })).not.toBeInTheDocument();
  });

  it('[FR-ACC-05] a link for a deactivated account says so, with its next step', async () => {
    fakeApi({ 'POST /auth/reset-password': () => problem(401, 'ACCOUNT_DEACTIVATED') });
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account has been deactivated. Contact an admin.',
    );
  });

  it('[FR-ACC-04] a refused password shows the field message from its code', async () => {
    fakeApi({
      'POST /auth/reset-password': () =>
        problem(400, 'VALIDATION_FAILED', {
          details: [{ path: 'body.newPassword', code: 'PASSWORD_TOO_COMMON' }],
        }),
    });
    const { user } = renderPage();
    await choose(user, 'password1234');
    expect(
      await screen.findByText('This password is too common. Choose another.'),
    ).toBeInTheDocument();
  });

  it('[NFR-FE-08] without a token in the link, says the link is invalid', async () => {
    window.history.replaceState(null, '', '/reset-password');
    fakeApi({});
    const router = createMemoryRouter(buildRoutes({ includeDemo: false }), {
      initialEntries: ['/reset-password'],
    });
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent("This link isn't valid.");
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('[NFR-FE-01] an unreachable API says so, and the form can be sent again', async () => {
    fakeApi({
      'POST /auth/reset-password': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const { user } = renderPage();
    await choose(user, 'a brand new passphrase');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable.',
    );
    expect(screen.getByRole('button', { name: 'Set password' })).toBeEnabled();
  });

  it('[NFR-FE-08] has no accessibility violations', async () => {
    fakeApi({});
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Set a new password' });
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
