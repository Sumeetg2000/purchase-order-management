import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, ME } from './support/fake-api';
import { renderApp } from './support/render-app';
import { scrollTo } from './support/scroll';

// A route change (ADR-0018): the new page starts at the top, and focus moves to main so a
// screen reader starts there too. Back and forward restore the scroll position; a change
// of the address's query (a filter, a page of a list) moves neither.

afterEach(() => {
  vi.unstubAllGlobals();
  scrollTo.mockClear();
});

const emptyPage = { items: [], page: 1, pageSize: 20, total: 0 };

function shellApi() {
  return fakeApi({
    'GET /me': () => json(200, ME),
    'GET /orders': () => json(200, emptyPage),
    'GET /reports/outstanding': () => json(200, { ...emptyPage, asOf: '2026-12-02' }),
    'GET /vendors': () => json(200, emptyPage),
  });
}

describe('[NFR-FE-05] a route change', () => {
  it('[NFR-FE-05] following a link scrolls to the top and moves focus to main', async () => {
    shellApi();
    const { user } = renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Welcome' });
    scrollTo.mockClear();
    await user.click(screen.getByRole('link', { name: 'Vendors' }));
    await screen.findByRole('heading', { level: 1, name: 'Vendors' });
    expect(screen.getByRole('main')).toHaveFocus();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('[NFR-FE-05] a filter that changes only the query keeps focus where it is', async () => {
    shellApi();
    const { user } = renderApp('/vendors');
    const search = await screen.findByRole('searchbox');
    await user.type(search, 'acme');
    expect(search).toHaveFocus();
  });
});
