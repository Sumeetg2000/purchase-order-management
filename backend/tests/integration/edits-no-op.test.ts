import { describe, expect, it } from 'vitest';
import { accountsHarness } from '../support/accounts.js';
import { lineBody, ordersHarness } from '../support/orders.js';
import { vendorBody, vendorsHarness } from '../support/vendors.js';

// A save that changes nothing is a no-op on every edit endpoint: 200 with the current
// resource, and in the database the same version, the same updated_at and no audit entry.
// The web app disables Save until something changed; these hold for any other client.

type Row = { version: number; updated_at: Date };

async function rowOf(
  h: {
    query: <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
  },
  table: 'vendors' | 'purchase_orders' | 'users',
  id: string,
) {
  const [row] = await h.query<Row>(`SELECT version, updated_at FROM ${table} WHERE id = $1`, [id]);
  return row;
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('[FR-VEN-01] vendor edit with nothing changed', () => {
  it('[FR-VEN-01] PUT /vendors/:id with the current values: 200, same version and updatedAt, no entry', async () => {
    const h = await vendorsHarness();
    const created = await h.createVendor(vendorBody());
    const { id } = created.body as { id: string };
    const before = await rowOf(h, 'vendors', id);
    await wait();
    // The same values, as a form would send them after a round trip (spaces trimmed).
    const res = await h.updateVendor(id, vendorBody({ name: '  Acme Supplies ' }), 1);
    expect(res.status).toBe(200);
    expect(res.get('ETag')).toBe('"1"');
    expect(res.body).toMatchObject({ id, version: 1, name: 'Acme Supplies' });
    expect(await rowOf(h, 'vendors', id)).toEqual(before);
    expect((await h.vendorAudit()).map((e) => e.action)).toEqual(['VENDOR_CREATED']);
  });
});

describe('[FR-PO-06] order edit with nothing changed', () => {
  it('[FR-PO-06] PATCH /orders/:id with the current vendor and lines: 200, same version and updatedAt, no entry', async () => {
    const h = await ordersHarness();
    const order = await h.draftAt('12.50');
    const before = await rowOf(h, 'purchase_orders', order.id);
    await wait();
    const res = await h.editOrder(
      order.id,
      h.orderBody([lineBody({ id: order.lines[0]?.id, quantity: 1, unitPrice: '12.5' })]),
      1,
    );
    expect(res.status).toBe(200);
    expect(res.get('ETag')).toBe('"1"');
    expect(await rowOf(h, 'purchase_orders', order.id)).toEqual(before);
    expect((await h.orderAudit()).map((e) => e.action)).toEqual(['PO_CREATED']);
  });
});

describe('[FR-USR-01] profile edit with nothing changed', () => {
  it('[FR-USR-01] PATCH /me with the current name: 200, same version and updatedAt, no entry', async () => {
    const h = await accountsHarness();
    const user = await h.seedUser({ roles: '{BUYER}', name: 'Asha Rao' });
    const jar = await h.loggedIn(user);
    const before = await rowOf(h, 'users', user.id);
    await wait();
    const res = await h.send('patch', '/me', jar, { name: ' Asha Rao ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Asha Rao' });
    expect(await rowOf(h, 'users', user.id)).toEqual(before);
    expect(await h.query('SELECT action FROM audit_entries')).toEqual([]);
  });
});

describe('[FR-ADM-02] admin user edit with nothing changed', () => {
  it('[FR-ADM-02] PATCH /admin/users/:id with the current roles and status: 200, same version and updatedAt, no entry', async () => {
    const h = await accountsHarness();
    const admin = await h.seedUser({ roles: '{ADMIN}', name: 'Ada Admin' });
    const jar = await h.loggedIn(admin);
    const bea = await h.seedUser({ roles: '{BUYER}', name: 'Bea Buyer' });
    const before = await rowOf(h, 'users', bea.id);
    await wait();
    const res = await h.send(
      'patch',
      `/admin/users/${bea.id}`,
      jar,
      { roles: ['BUYER'], isActive: true },
      { 'If-Match': '"1"' },
    );
    expect(res.status).toBe(200);
    expect(res.get('ETag')).toBe('"1"');
    expect(await rowOf(h, 'users', bea.id)).toEqual(before);
    expect(
      await h.query('SELECT action FROM audit_entries WHERE entity_id = $1', [bea.id]),
    ).toEqual([]);
  });
});
