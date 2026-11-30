import { describe, expect, it } from 'vitest';
import { indiaDate, receiptBody, receiptsHarness } from '../support/receipts.js';

// API responses are never cached, and never answered 304 (ADR-0007, amended 2026-11-26).
// An order's ETag is its version, the If-Match token for writes; a receipt changes the
// order without changing its version, so a browser revalidating with If-None-Match must
// still get the new body. Firefox did, and showed a stale order after a receipt.

describe('[NFR-FE-07] API responses are never cached', () => {
  it('[NFR-FE-07] after a receipt, a revalidating read of the order gets the new quantities, not 304', async () => {
    const h = await receiptsHarness();
    const jar = await h.setClock(new Date());
    const order = await h.approvedOrder([10]);
    const first = await h.get(`/orders/${order.id}`, jar);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    const etag = String(first.headers.etag);
    await h.recordReceipt(
      order.id,
      receiptBody(indiaDate(new Date()), [{ lineId: order.lineIds[0] ?? '', quantity: 4 }]),
    );
    const again = await h.get(`/orders/${order.id}`, jar).set('If-None-Match', etag);
    expect(again.status).toBe(200);
    expect(again.headers.etag).toBe(etag);
    expect(
      (again.body as { lines: { receivedQuantity: number }[] }).lines[0]?.receivedQuantity,
    ).toBe(4);
  });

  it('[NFR-CON-03] the ETag is still the version, and still what If-Match takes', async () => {
    const h = await receiptsHarness();
    const jar = await h.setClock(new Date());
    const order = await h.approvedOrder([10]);
    const read = await h.get(`/orders/${order.id}`, jar);
    const version = (read.body as { version: number }).version;
    expect(read.headers.etag).toBe(`"${String(version)}"`);
    await h.recordReceipt(
      order.id,
      receiptBody(indiaDate(new Date()), [{ lineId: order.lineIds[0] ?? '', quantity: 4 }]),
    );
    const approver = await h.approver();
    // A stale version is still refused; the one the ETag carries is accepted.
    const stale = await h.cancelOrder(order.id, version - 1, approver.jar, { reason: 'Too late' });
    expect(stale.status).toBe(409);
    expect((stale.body as { code: string }).code).toBe('VERSION_CONFLICT');
    const cancelled = await h.send(
      'post',
      `/orders/${order.id}/cancel`,
      approver.jar,
      { reason: 'Supplier closed' },
      {
        'If-Match': String(read.headers.etag),
      },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.headers.etag).toBe(`"${String(version + 1)}"`);
  });

  it('[NFR-FE-07] every response says no-store, lists included', async () => {
    const h = await receiptsHarness();
    const jar = await h.setClock(new Date());
    for (const path of ['/orders', '/vendors', '/me', '/reports/outstanding']) {
      const res = await h.get(path, jar);
      expect(res.status, path).toBe(200);
      expect(res.headers['cache-control'], path).toBe('no-store');
    }
  });
});
