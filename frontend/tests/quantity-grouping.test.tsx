import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, ME } from './support/fake-api';
import { approvedOrder, orderLine, ORDER_ID } from './support/orders';
import { renderApp } from './support/render-app';
import { ACME_ID, page } from './support/vendors';

// Quantities and list totals read with Indian grouping wherever they show (ADR-0018):
// 150000 is "1,50,000", as ₹1,50,000.00 is.

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('[NFR-FE-08] quantities and counts with Indian grouping', () => {
  it('[NFR-FE-08] the order page: ordered, received and outstanding', async () => {
    fakeApi({
      'GET /me': () => json(200, ME),
      [`GET /orders/${ORDER_ID}`]: () =>
        json(
          200,
          approvedOrder({
            lines: [orderLine({ quantity: 150000, receivedQuantity: 25000 })],
            receiptProgress: 'PARTIALLY_RECEIVED',
          }),
          { ETag: '"3"' },
        ),
      [`GET /orders/${ORDER_ID}/receipts`]: () => json(200, page([])),
    });
    renderApp(`/orders/${ORDER_ID}`);
    const table = await screen.findByRole('table', { name: 'Lines' });
    const [, line] = within(table).getAllByRole('row');
    expect(line).toHaveTextContent('1,50,000');
    expect(line).toHaveTextContent('25,000');
    expect(line).toHaveTextContent('1,25,000');
  });

  it("[NFR-FE-08] the outstanding report: a row's outstanding quantity and the list total", async () => {
    fakeApi({
      'GET /me': () => json(200, { ...ME, roles: ['ADMIN'] }),
      'GET /reports/outstanding': () =>
        json(200, {
          items: [
            {
              id: ORDER_ID,
              poNumber: 'PO-2026-27-000123',
              vendor: { id: ACME_ID, name: 'Acme Supplies', status: 'ACTIVE' },
              owner: { id: '0192e4a0-0000-7000-8000-0000000000a9', name: 'Bea Buyer' },
              createdAt: '2026-09-01T04:30:00.000Z',
              approvedAt: '2026-09-01T06:30:00.000Z',
              approvedOn: '2026-09-01',
              ageDays: 86,
              ageBucket: 'DAYS_61_90',
              lineCount: 5,
              openLineCount: 2,
              outstandingQuantity: 120000,
            },
          ],
          page: 1,
          pageSize: 20,
          total: 1500,
          asOf: '2026-11-26',
        }),
    });
    renderApp('/reports/outstanding');
    expect(await screen.findByText('1,500 outstanding orders')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '1,20,000' })).toBeInTheDocument();
  });
});
