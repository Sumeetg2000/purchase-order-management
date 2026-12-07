import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_DEBOUNCE_MS } from '../src/components/SearchField';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME, type Handler } from './support/fake-api';
import { queueItem } from './support/orders';
import { renderApp } from './support/render-app';
import { ACME_ID, page, vendor } from './support/vendors';

// The vendor filter on the Orders list, the Approvals queue and the Outstanding report: a
// combo box searching every vendor (active and inactive) by any part of the name, setting
// the vendorId the URL already carries; a link with a vendorId shows that vendor's name.

afterEach(() => {
  vi.unstubAllGlobals();
});

const OFFICE_ID = '0192e4a0-0000-7000-8000-0000000000b2';
const HUB_ID = '0192e4a0-0000-7000-8000-0000000000b3';
const office = vendor({ id: OFFICE_ID, name: 'Bright Office Goods' });
const hub = vendor({ id: HUB_ID, name: 'Office Hub', status: 'INACTIVE' });

function api(roles: string[], handlers: Record<string, Handler> = {}) {
  return fakeApi({
    'GET /me': () => json(200, { ...ME, roles }),
    'GET /orders': () => json(200, page([])),
    'GET /approvals': () => json(200, page([queueItem()])),
    'GET /reports/outstanding': () => json(200, { ...page([]), asOf: '2026-11-26' }),
    'GET /vendors': () => json(200, page([office, hub])),
    [`GET /vendors/${ACME_ID}`]: () => json(200, vendor()),
    ...handlers,
  });
}

const callsTo = (seen: Request[], path: string) =>
  seen
    .filter((r) => r.method === 'GET' && new URL(r.url).pathname.endsWith(path))
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));

describe('[NFR-FE-04] the vendor filter', () => {
  it('[NFR-FE-04] searches every vendor by part of the name, and a pick sets vendorId', async () => {
    const seen = api(['BUYER']);
    const { user, router } = renderApp('/orders?status=DRAFT');
    const box = await screen.findByRole('combobox', { name: 'Vendor' });
    expect(box).toHaveAttribute('placeholder', 'All vendors');
    // Nothing is asked of the vendors API until the box is used.
    expect(callsTo(seen, '/vendors')).toEqual([]);
    await user.type(box, 'Office');
    await waitFor(() => {
      expect(callsTo(seen, '/vendors').at(-1)).toEqual({ status: 'ALL', q: 'Office' });
    });
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'Bright Office Goods' })).toBeVisible();
    expect(within(listbox).getByRole('option', { name: 'Office Hub (inactive)' })).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(within(listbox).getByRole('option', { name: 'Office Hub (inactive)' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?status=DRAFT&vendorId=${HUB_ID}`);
    });
    expect(box).toHaveValue('Office Hub');
    await waitFor(() => {
      expect(callsTo(seen, '/orders').at(-1)).toEqual({ status: 'DRAFT', vendorId: HUB_ID });
    });
  });

  it('[NFR-FE-04] Clear vendor, or emptying the box, removes vendorId', async () => {
    api(['BUYER']);
    const { user, router } = renderApp(`/orders?vendorId=${ACME_ID}&status=DRAFT`);
    const box = await screen.findByRole('combobox', { name: 'Vendor' });
    await waitFor(() => {
      expect(box).toHaveValue('Acme Supplies');
    });
    await user.click(screen.getByRole('button', { name: 'Clear vendor' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=DRAFT');
    });
    expect(box).toHaveValue('');
    await router.navigate(`/orders?vendorId=${ACME_ID}`);
    await waitFor(() => {
      expect(box).toHaveValue('Acme Supplies');
    });
    await user.clear(box);
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
  });

  it('[NFR-FE-04] a link to the Approvals queue with a vendorId shows that vendor by name', async () => {
    const seen = api(['APPROVER']);
    renderApp(`/approvals?vendorId=${ACME_ID}`);
    const box = await screen.findByRole('combobox', { name: 'Vendor' });
    await waitFor(() => {
      expect(box).toHaveValue('Acme Supplies');
    });
    expect(callsTo(seen, '/approvals').at(-1)).toEqual({ vendorId: ACME_ID });
    expect(screen.getByLabelText('PO number')).toHaveValue('');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[FR-RPT-01] on the Outstanding report a pick sets vendorId and keeps the age band', async () => {
    const seen = api(['ADMIN']);
    const { user, router } = renderApp('/reports/outstanding?ageBucket=OVER_90');
    const box = await screen.findByRole('combobox', { name: 'Vendor' });
    await user.type(box, 'right off');
    await user.click(await screen.findByRole('option', { name: 'Bright Office Goods' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?vendorId=${OFFICE_ID}&ageBucket=OVER_90`);
    });
    await waitFor(() => {
      expect(callsTo(seen, '/reports/outstanding').at(-1)).toMatchObject({
        ageBucket: 'OVER_90',
        vendorId: OFFICE_ID,
      });
    });
  });

  it('[NFR-FE-04] no vendor matching says so', async () => {
    api(['BUYER'], { 'GET /vendors': () => json(200, page([])) });
    const { user } = renderApp('/orders');
    await user.type(await screen.findByRole('combobox', { name: 'Vendor' }), 'zz');
    expect(await screen.findByText('No vendor matches.')).toBeVisible();
  });

  it('[NFR-FE-04] a press that spans the search for the typed text still picks the vendor', async () => {
    // The pattern of the order editor's picker (nightly 2026-12-04): the options shown stay
    // while the next search loads, and a late answer changes neither the pick nor the box.
    let release: (() => void) | undefined;
    api(['BUYER'], {
      'GET /vendors': (request) =>
        new URL(request.url).searchParams.has('q')
          ? new Promise((resolve) => {
              release = () => {
                resolve(json(200, page([])));
              };
            })
          : json(200, page([office, hub])),
    });
    const { user, router } = renderApp('/orders?status=DRAFT');
    const box = await screen.findByRole('combobox', { name: 'Vendor' });
    await user.type(box, 'Office');
    const option = await screen.findByRole('option', { name: 'Office Hub (inactive)' });
    await user.pointer({ keys: '[MouseLeft>]', target: option });
    await act(() => new Promise((resolve) => setTimeout(resolve, SEARCH_DEBOUNCE_MS + 50)));
    expect(release).toBeDefined();
    await user.pointer({ keys: '[/MouseLeft]', target: option });
    await act(async () => {
      release?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?status=DRAFT&vendorId=${HUB_ID}`);
    });
    expect(box).toHaveValue('Office Hub');
  });
});
