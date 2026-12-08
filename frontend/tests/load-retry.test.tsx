import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, ME, problem } from './support/fake-api';
import { renderApp } from './support/render-app';

// A read that fails for a while (offline, 503) says so with Retry, and Retry reads it
// again (ADR-0018): the account behind every page, the access request, Home's counts.
// The query client retries a 503 twice first, so each failure shows after ~3 s.

afterEach(() => {
  vi.unstubAllGlobals();
});

const WAIT = { timeout: 6000 };
const totalPage = (total: number) => ({ items: [], page: 1, pageSize: 1, total });

/** Fails with 503 until `up` is set. */
function flaky<T>(answer: () => T) {
  const state = { up: false };
  return {
    state,
    handler: () => (state.up ? answer() : problem(503, 'SERVICE_UNAVAILABLE')),
  };
}

describe('[NFR-FE-04] Retry on a failed read', () => {
  it('[NFR-FE-04] the account: the error with Retry, which loads the page', async () => {
    const me = flaky(() => json(200, ME));
    fakeApi({
      'GET /me': () => me.handler(),
      'GET /orders': () => json(200, totalPage(0)),
      'GET /reports/outstanding': () => json(200, { ...totalPage(0), asOf: '2026-12-02' }),
    });
    const { user } = renderApp('/');
    const retry = await screen.findByRole('button', { name: 'Retry' }, WAIT);
    me.state.up = true;
    await user.click(retry);
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
  }, 10_000);

  it('[NFR-FE-04] the access request: the error with Retry, which shows the form', async () => {
    const request = flaky(() => problem(404, 'NOT_FOUND'));
    fakeApi({
      'GET /me': () => json(200, { ...ME, roles: [] }),
      'GET /me/access-request': () => request.handler(),
    });
    const { user } = renderApp('/access-pending');
    const retry = await screen.findByRole('button', { name: 'Retry' }, WAIT);
    request.state.up = true;
    await user.click(retry);
    expect(await screen.findByRole('button', { name: 'Send' })).toBeVisible();
  }, 10_000);

  it("[NFR-FE-04] a Home count: says it couldn't load, with Retry, which shows the count", async () => {
    const drafts = flaky(() => json(200, totalPage(2)));
    fakeApi({
      'GET /me': () => json(200, ME),
      'GET /orders': (req) =>
        new URL(req.url).searchParams.get('status') === 'DRAFT'
          ? drafts.handler()
          : json(200, totalPage(3)),
      'GET /reports/outstanding': () => json(200, { ...totalPage(9), asOf: '2026-12-02' }),
    });
    const { user } = renderApp('/');
    const retry = await screen.findByRole('button', { name: 'Retry My drafts' }, WAIT);
    const cards = screen.getByRole('list', { name: 'Overview' });
    expect(within(cards).getByText("Couldn't load")).toBeVisible();
    expect(within(cards).queryByText('—')).toBeNull();
    drafts.state.up = true;
    await user.click(retry);
    const card = await within(cards).findByRole('link', { name: /My drafts/ });
    expect(card).toHaveTextContent('2My drafts');
    expect(card).toHaveAttribute('href', '/orders?status=DRAFT');
  }, 10_000);
});
