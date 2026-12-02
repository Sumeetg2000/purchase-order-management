import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME } from './support/fake-api';
import { renderApp } from './support/render-app';

// The main navigation on narrow screens: a Menu button discloses it (CSS shows the button
// and hides the closed list at that width); it closes on navigation and on Escape.

afterEach(() => {
  vi.unstubAllGlobals();
});

const emptyPage = { items: [], page: 1, pageSize: 1, total: 0 };

function shellApi() {
  return fakeApi({
    'GET /me': () => json(200, { ...ME, roles: ['BUYER'] }),
    'GET /orders': () => json(200, emptyPage),
    'GET /reports/outstanding': () => json(200, { ...emptyPage, asOf: '2026-12-02' }),
  });
}

describe('[NFR-FE-05] the navigation menu on narrow screens', () => {
  it('[NFR-FE-05] the Menu button discloses the navigation and says whether it is open', async () => {
    shellApi();
    const { user } = renderApp('/');
    const menu = await screen.findByRole('button', { name: 'Menu' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveAttribute('aria-controls', nav.id);
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveAttribute('data-open');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-05] opens from the keyboard and closes when a link is followed', async () => {
    shellApi();
    const { user, router } = renderApp('/');
    const menu = await screen.findByRole('button', { name: 'Menu' });
    menu.focus();
    await user.keyboard('{Enter}');
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await user.click(within(nav).getByRole('link', { name: 'Orders' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/orders');
    });
    // The router's state changes before the page renders it: wait for the render.
    await waitFor(() => {
      expect(menu).toHaveAttribute('aria-expanded', 'false');
    });
    expect(nav).not.toHaveAttribute('data-open');
  });

  it('[NFR-FE-05] Escape closes it and returns focus to the Menu button', async () => {
    shellApi();
    const { user } = renderApp('/');
    const menu = await screen.findByRole('button', { name: 'Menu' });
    await user.click(menu);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    within(nav).getByRole('link', { name: 'Home' }).focus();
    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
  });
});
