import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME } from './support/fake-api';
import { renderApp } from './support/render-app';

// Home: a count card per thing that needs attention, by role, each linking to the list it
// counts. Every count is a list's own total, read as a page of one.

afterEach(() => {
  vi.unstubAllGlobals();
});

const totalPage = (total: number) => ({ items: [], page: 1, pageSize: 1, total });

/** Answers each list with a total chosen by its filter. */
function countsApi(roles: string[]) {
  const orders: Record<string, number> = { DRAFT: 2, PENDING_APPROVAL: 3 };
  const bands: Record<string, number> = { OVER_30: 7 };
  return fakeApi({
    'GET /me': () => json(200, { ...ME, roles }),
    'GET /orders': (request) => {
      const status = new URL(request.url).searchParams.get('status') ?? '';
      return json(200, totalPage(orders[status] ?? 0));
    },
    'GET /approvals': () => json(200, totalPage(5)),
    'GET /reports/outstanding': (request) => {
      const band = new URL(request.url).searchParams.get('ageBucket');
      return json(200, {
        ...totalPage(band === null ? 9 : (bands[band] ?? 0)),
        asOf: '2026-12-02',
      });
    },
  });
}

/** Each card as "count label" with where it links. */
async function cards() {
  const list = await screen.findByRole('list', { name: 'Overview' });
  // Counts show once every read has answered.
  await within(list).findAllByText(/^\d+$/);
  return within(list)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

describe('[NFR-FE-08] home counts', () => {
  it('[NFR-FE-08] a Buyer sees their drafts, pending orders and what is still to be delivered', async () => {
    countsApi(['BUYER']);
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    await screen.findByText('7');
    expect(await cards()).toEqual([
      ['2My drafts', '/orders?status=DRAFT'],
      ['3My orders pending approval', '/orders?status=PENDING_APPROVAL'],
      ['9Awaiting delivery', '/reports/outstanding'],
      ['7Outstanding over 30 days', '/reports/outstanding?ageBucket=OVER_30'],
    ]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-08] an Approver sees the orders waiting for them, not drafts', async () => {
    const seen = countsApi(['APPROVER']);
    renderApp('/');
    await screen.findByText('7');
    expect(await cards()).toEqual([
      ['5Waiting for your approval', '/approvals'],
      ['9Awaiting delivery', '/reports/outstanding'],
      ['7Outstanding over 30 days', '/reports/outstanding?ageBucket=OVER_30'],
    ]);
    expect(seen.some((r) => new URL(r.url).pathname.endsWith('/orders'))).toBe(false);
    // Over 30 days is one read of the report's own OVER_30 filter, the list the card opens.
    const bandsRead = seen
      .map((r) => new URL(r.url).searchParams.get('ageBucket'))
      .filter((band) => band !== null);
    expect(bandsRead).toEqual(['OVER_30']);
  });

  it('[NFR-FE-08] an Admin sees every pending order', async () => {
    countsApi(['ADMIN']);
    renderApp('/');
    await screen.findByText('7');
    expect(await cards()).toEqual([
      ['3Pending approval', '/orders?status=PENDING_APPROVAL'],
      ['9Awaiting delivery', '/reports/outstanding'],
      ['7Outstanding over 30 days', '/reports/outstanding?ageBucket=OVER_30'],
    ]);
  });
});
