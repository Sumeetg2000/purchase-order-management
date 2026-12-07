import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME } from './support/fake-api';
import { order, ORDER_ID, policy } from './support/orders';
import { renderApp } from './support/render-app';
import { ACME_ID, page, vendor } from './support/vendors';

// Back links (ADR-0018, 2026-12-03): sub-pages have a "← Label" link above the title. An
// order goes back to where the user came from, and a list comes back with the filters and
// page it had; an editor's back link goes through the unsaved-changes guard.

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const PO = 'PO-2026-27-000123';

function api() {
  return fakeApi({
    'GET /me': () => json(200, { ...ME, roles: ['BUYER', 'APPROVER'] }),
    'GET /orders': () => json(200, page([])),
    'GET /approvals': () => json(200, page([])),
    'GET /reports/outstanding': () => json(200, { ...page([]), asOf: '2026-12-02' }),
    'GET /approval-policy': () => json(200, policy()),
    'GET /vendors': () => json(200, page([vendor()])),
    [`GET /vendors/${ACME_ID}`]: () => json(200, vendor(), { ETag: '"1"' }),
    [`GET /vendors/${ACME_ID}/history`]: () => json(200, page([])),
    [`GET /orders/${ORDER_ID}`]: () => json(200, order(), { ETag: '"1"' }),
    [`GET /orders/${ORDER_ID}/timeline`]: () => json(200, page([])),
    [`GET /orders/${ORDER_ID}/receipts`]: () => json(200, page([])),
  });
}

const back = (label: string) => screen.findByRole('link', { name: `Back to ${label}` });

/** Opens `to` from the page at `from`, as a link on that page would. */
async function openFrom(from: string, to: string, heading: string | RegExp) {
  api();
  const app = renderApp(from);
  await screen.findByRole('heading', { level: 1, name: heading });
  await app.router.navigate(to);
  return app;
}

describe('[NFR-FE-04] back links on order pages', () => {
  it('[NFR-FE-04] an order opened from Orders goes back to the same filtered page', async () => {
    const { user, router } = await openFrom(
      '/orders?status=DRAFT&page=2',
      `/orders/${ORDER_ID}`,
      'Orders',
    );
    const link = await back('Orders');
    expect(link).toHaveTextContent('← Orders');
    expect(link).toHaveAttribute('href', '/orders?status=DRAFT&page=2');
    // Above the page title.
    const title = screen.getByRole('heading', { level: 1, name: PO });
    expect(link.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/orders');
    });
    expect(router.state.location.search).toBe('?status=DRAFT&page=2');
  });

  it.each([
    ['/approvals', 'Approvals', '/approvals'],
    ['/reports/outstanding', 'Outstanding', '/reports/outstanding'],
    ['/', 'Home', '/'],
  ])('[NFR-FE-04] an order opened from %s goes back there', async (from, label, href) => {
    await openFrom(from, `/orders/${ORDER_ID}`, /.+/);
    expect(await back(label)).toHaveAttribute('href', href);
  });

  it('[NFR-FE-04] an order opened directly goes back to Orders', async () => {
    api();
    renderApp(`/orders/${ORDER_ID}`);
    expect(await back('Orders')).toHaveAttribute('href', '/orders');
  });

  it("[NFR-FE-04] the Timeline tab keeps the order's origin", async () => {
    const { router } = await openFrom('/approvals', `/orders/${ORDER_ID}`, 'Approvals');
    await back('Approvals');
    await router.navigate(`/orders/${ORDER_ID}/timeline`);
    await screen.findByText('No entries yet');
    expect(await back('Approvals')).toHaveAttribute('href', '/approvals');
  });

  it('[NFR-FE-04] Edit order goes back to the order; New order to Orders', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(768);
    const { router } = await openFrom('/orders?status=DRAFT', `/orders/${ORDER_ID}/edit`, 'Orders');
    expect(await back(PO)).toHaveAttribute('href', `/orders/${ORDER_ID}`);
    await router.navigate('/orders/new');
    expect(await back('Orders')).toHaveAttribute('href', '/orders?status=DRAFT');
  });
});

describe('[NFR-FE-09] back links on editors', () => {
  it('[NFR-FE-09] leaving an edited order by its back link asks to discard the changes', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(768);
    api();
    const { user, router } = renderApp(`/orders/${ORDER_ID}/edit`);
    const quantity = await screen.findByLabelText('Quantity, line 1');
    await user.clear(quantity);
    await user.type(quantity, '4');
    await user.click(await back(PO));
    expect(
      await screen.findByRole('alertdialog', { name: 'Discard your unsaved changes?' }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(`/orders/${ORDER_ID}/edit`);
  });
});

describe('[NFR-FE-04] back links on vendor pages', () => {
  it('[NFR-FE-04] vendor detail and its history go back to the same Vendors page', async () => {
    const { router } = await openFrom('/vendors?q=ac', `/vendors/${ACME_ID}`, 'Vendors');
    expect(await back('Vendors')).toHaveAttribute('href', '/vendors?q=ac');
    await router.navigate(`/vendors/${ACME_ID}/history`);
    await screen.findByText('No history yet');
    expect(await back('Vendors')).toHaveAttribute('href', '/vendors?q=ac');
  });

  it('[NFR-FE-04] Add vendor goes back to Vendors; Edit vendor to the vendor', async () => {
    const { router } = await openFrom('/vendors', '/vendors/new', 'Vendors');
    expect(await back('Vendors')).toHaveAttribute('href', '/vendors');
    await router.navigate(`/vendors/${ACME_ID}/edit`);
    expect(await back('Acme Supplies')).toHaveAttribute('href', `/vendors/${ACME_ID}`);
  });

  it('[NFR-FE-04] top-level pages have no back link', async () => {
    api();
    renderApp('/orders');
    await screen.findByRole('heading', { level: 1, name: 'Orders' });
    expect(screen.queryByRole('link', { name: /^Back to/ })).toBeNull();
  });
});

describe('[NFR-FE-08] back links on account pages', () => {
  it.each(['/signup', '/verify-email', '/reset-password', '/forgot-password'])(
    '[NFR-FE-08] %s goes back to log in, above its title',
    async (path) => {
      fakeApi({});
      renderApp(path);
      const link = await screen.findByRole('link', { name: 'Back to log in' });
      expect(link).toHaveTextContent('← Back to log in');
      expect(link).toHaveAttribute('href', '/login');
      const title = screen.getByRole('heading', { level: 1 });
      expect(link.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );
});
