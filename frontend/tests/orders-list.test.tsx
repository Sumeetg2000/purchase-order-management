import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorMessages } from '../src/errors/messages';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME, problem, type Handler } from './support/fake-api';
import { order, ORDER_ID } from './support/orders';
import { renderApp } from './support/render-app';
import { ACME_ID, page, vendor } from './support/vendors';

// The orders list (contracts/ui.md; spec US5): filters and page in the URL, the PO-number
// search debounced, totals in rupees, and the states of an empty or failed list.

afterEach(() => {
  vi.unstubAllGlobals();
});

const item = (extra: Record<string, unknown> = {}) => {
  const rest = Object.fromEntries(
    Object.entries(order()).filter(([key]) => !['lines', 'version', 'updatedAt'].includes(key)),
  );
  return { ...rest, vendor: { id: ACME_ID, name: 'Acme Supplies' }, ...extra };
};

function listApi(handlers: Record<string, Handler> = {}, roles = ['BUYER']) {
  return fakeApi({
    'GET /me': () => json(200, { ...ME, roles }),
    'GET /orders': () => json(200, page([item()])),
    'GET /vendors': () => json(200, page([vendor()])),
    [`GET /vendors/${ACME_ID}`]: () => json(200, vendor()),
    ...handlers,
  });
}

const listCalls = (seen: Request[]) =>
  seen
    .filter((r) => r.method === 'GET' && new URL(r.url).pathname.endsWith('/orders'))
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));

describe('[FR-PO-01] the orders list', () => {
  it('[NFR-FE-03] shows each order with its PO number, vendor, status, lines, total in rupees and date', async () => {
    listApi();
    renderApp('/orders');
    expect(await screen.findByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    expect(
      within(rows[1] as HTMLElement).getByRole('link', { name: 'PO-2026-27-000123' }),
    ).toHaveAttribute('href', `/orders/${ORDER_ID}`);
    expect(rows[1]).toHaveTextContent('Acme Supplies');
    expect(rows[1]).toHaveTextContent('Draft');
    expect(rows[1]).toHaveTextContent('₹0.3875');
    expect(screen.getByRole('link', { name: 'New order' })).toHaveAttribute('href', '/orders/new');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-04] filters and the page live in the URL and are sent to the API', async () => {
    const seen = listApi();
    const { router } = renderApp(
      `/orders?status=DRAFT&vendorId=${ACME_ID}&poNumber=PO-2026&createdFrom=2026-04-01&createdTo=2026-04-30&page=2`,
    );
    await screen.findByRole('table');
    expect(listCalls(seen).at(-1)).toEqual({
      status: 'DRAFT',
      vendorId: ACME_ID,
      poNumber: 'PO-2026',
      createdFrom: '2026-04-01',
      createdTo: '2026-04-30',
      page: '2',
    });
    expect(screen.getByLabelText('Status')).toHaveValue('DRAFT');
    expect(screen.getByLabelText('PO number')).toHaveValue('PO-2026');
    // Dates read dd/mm/yyyy (en-IN); the URL and the API keep ISO.
    expect(screen.getByRole('group', { name: 'Created from' })).toHaveTextContent('01/04/2026');
    expect(screen.getByRole('group', { name: 'Created to' })).toHaveTextContent('30/04/2026');
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Vendor' })).toHaveValue('Acme Supplies');
    });
    expect(screen.getByText('Sorted by PO number, newest first.')).toBeVisible();
    await router.navigate('/orders?status=APPROVED');
    await waitFor(() => {
      expect(listCalls(seen).at(-1)).toEqual({ status: 'APPROVED' });
    });
    await router.navigate(-1);
    await waitFor(() => {
      expect(screen.getByLabelText('Status')).toHaveValue('DRAFT');
    });
  });

  it('[NFR-FE-04] changing a filter writes it to the URL and starts from page 1', async () => {
    listApi();
    const { user, router } = renderApp('/orders?page=3');
    await user.selectOptions(await screen.findByLabelText('Status'), 'DRAFT');
    expect(router.state.location.search).toBe('?status=DRAFT');
    const createdTo = screen.getByRole('group', { name: 'Created to' });
    await user.click(within(createdTo).getByRole('spinbutton', { name: /^day/ }));
    await user.keyboard('31052026');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=DRAFT&createdTo=2026-05-31');
    });
  });

  it('[NFR-FE-04] the PO-number search sends one request once typing stops', async () => {
    const seen = listApi();
    const { user, router } = renderApp('/orders');
    await screen.findByRole('table');
    const before = listCalls(seen).length;
    await user.type(screen.getByLabelText('PO number'), 'po-2026-27-00');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?poNumber=po-2026-27-00');
    });
    await waitFor(() => {
      expect(listCalls(seen).length).toBe(before + 1);
    });
    expect(listCalls(seen).at(-1)).toEqual({ poNumber: 'po-2026-27-00' });
  });

  it('[NFR-FE-04] a reversed date range is said at the date filters, and nothing is asked', async () => {
    const seen = listApi();
    renderApp('/orders?createdFrom=2026-12-01&createdTo=2026-01-01');
    const message = await screen.findByText('The start date is after the end date.');
    expect(message).toBeVisible();
    for (const label of ['Created from', 'Created to']) {
      const group = screen.getByRole('group', { name: label });
      for (const segment of within(group).getAllByRole('spinbutton')) {
        expect(segment).toHaveAttribute('aria-invalid', 'true');
        expect(segment).toHaveAccessibleDescription(/The start date is after the end date\./);
      }
    }
    expect(screen.queryByText('No orders match')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(listCalls(seen)).toEqual([]);
  });

  it('[NFR-FE-04] a link with another filter the API would refuse says so and offers Clear filters', async () => {
    for (const search of [
      'vendorId=abc',
      'poNumber=PO%2F1',
      `poNumber=${'P'.repeat(31)}`,
      'createdFrom=2026-13-01',
    ]) {
      vi.unstubAllGlobals();
      const seen = listApi();
      const { user, router } = renderApp(`/orders?status=DRAFT&${search}`);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent("This link has a filter that isn't valid.");
      expect(screen.queryByText('No orders match')).toBeNull();
      expect(listCalls(seen)).toEqual([]);
      await user.click(within(alert).getByRole('button', { name: 'Clear filters' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('');
      });
      expect(await screen.findByRole('table')).toBeVisible();
      expect(listCalls(seen)).toEqual([{}]);
      cleanup();
    }
  });

  it('[NFR-FE-03] a Buyer with no orders is told how to raise one; a failure says so', async () => {
    listApi({ 'GET /orders': () => json(200, page([])) });
    renderApp('/orders');
    expect(await screen.findByText('No orders yet')).toBeVisible();
    vi.unstubAllGlobals();
    listApi({ 'GET /orders': () => problem(500, 'INTERNAL_ERROR') });
    renderApp('/orders');
    expect(await screen.findByText(errorMessages.INTERNAL_ERROR.message)).toBeVisible();
  });
});

describe('[FR-OWN-01] the orders list by role', () => {
  it('[FR-OWN-01] an Approver sees why the list is empty, and no New order', async () => {
    listApi({ 'GET /orders': () => json(200, page([])) }, ['APPROVER']);
    renderApp('/orders');
    expect(await screen.findByText('Orders appear here once buyers submit them.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'New order' })).toBeNull();
  });

  it('[FR-OWN-01] an Approver lists submitted orders with their status, and no New order', async () => {
    listApi(
      {
        'GET /orders': () =>
          json(
            200,
            page([
              item({ status: 'PENDING_APPROVAL' }),
              item({
                id: '0192e4a0-0000-7000-8000-0000000000b2',
                poNumber: 'PO-2026-27-000124',
                status: 'APPROVED',
              }),
            ]),
          ),
      },
      ['APPROVER'],
    );
    renderApp('/orders');
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'PO-2026-27-000123' })).toBeVisible();
    expect(within(table).getByRole('link', { name: 'PO-2026-27-000124' })).toBeVisible();
    expect(within(table).getByText('Pending approval')).toBeVisible();
    expect(within(table).getByText('Approved')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'New order' })).toBeNull();
  });

  it('[FR-RCV-01] each row shows its receipt badge after the status, in words', async () => {
    const rows = [
      item({
        id: '0192e4a0-0000-7000-8000-0000000000e1',
        poNumber: 'PO-2026-27-000201',
        status: 'APPROVED',
        receiptProgress: 'PARTIALLY_RECEIVED',
      }),
      item({
        id: '0192e4a0-0000-7000-8000-0000000000e2',
        poNumber: 'PO-2026-27-000202',
        status: 'APPROVED',
        receiptProgress: 'FULLY_RECEIVED',
      }),
      item({
        id: '0192e4a0-0000-7000-8000-0000000000e3',
        poNumber: 'PO-2026-27-000203',
        status: 'CANCELLED',
        receiptProgress: 'PARTIALLY_RECEIVED',
      }),
      item({
        id: '0192e4a0-0000-7000-8000-0000000000e4',
        poNumber: 'PO-2026-27-000204',
        status: 'APPROVED',
        receiptProgress: 'NOT_RECEIVED',
      }),
    ];
    listApi({ 'GET /orders': () => json(200, page(rows)) }, ['APPROVER']);
    renderApp('/orders');
    const table = await screen.findByRole('table');
    const statusOf = (poNumber: string) => {
      const row = within(table).getByText(poNumber).closest('tr') as HTMLElement;
      const cells = within(row).getAllByRole('cell');
      return cells.map((c) => c.textContent).find((t) => /Approved|Cancelled/.test(t));
    };
    expect(statusOf('PO-2026-27-000201')).toBe('Approved · Partly received');
    expect(statusOf('PO-2026-27-000202')).toBe('Approved · Fully received');
    expect(statusOf('PO-2026-27-000203')).toBe('Cancelled · partly received');
    expect(statusOf('PO-2026-27-000204')).toBe('Approved');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-08] the status filter offers Cancelled; a cancelled row says so', async () => {
    const seen = listApi(
      { 'GET /orders': () => json(200, page([item({ status: 'CANCELLED' })])) },
      ['APPROVER'],
    );
    const { user, router } = renderApp('/orders');
    const status = await screen.findByLabelText('Status');
    expect(within(status).getByRole('option', { name: 'Cancelled' })).toHaveValue('CANCELLED');
    await user.selectOptions(status, 'CANCELLED');
    expect(router.state.location.search).toBe('?status=CANCELLED');
    await waitFor(() => {
      expect(listCalls(seen).at(-1)).toMatchObject({ status: 'CANCELLED' });
    });
    expect(within(await screen.findByRole('table')).getByText('Cancelled')).toBeVisible();
  });

  it('[FR-OWN-01] an Admin lists every order read-only: no New order, no Edit', async () => {
    listApi({ [`GET /orders/${ORDER_ID}`]: () => json(200, order(), { ETag: '"1"' }) }, ['ADMIN']);
    const { user } = renderApp('/orders');
    await screen.findByRole('table');
    expect(screen.queryByRole('link', { name: 'New order' })).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Orders' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'PO-2026-27-000123' }));
    await screen.findByRole('heading', { level: 1, name: 'PO-2026-27-000123' });
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  });
});
