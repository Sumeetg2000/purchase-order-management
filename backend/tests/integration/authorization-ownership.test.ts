import {
  AGE_BUCKETS,
  ORDER_ADMIN_READ_ONLY_MESSAGE,
  ORDER_APPROVER_READ_ONLY_MESSAGE,
  ORDER_RECEIPT_APPROVER_MESSAGE,
  ORDER_STATUSES,
  PAGE_SIZE_MAX,
} from '@po/contracts';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CookieJar } from '../support/accounts.js';
import { lineBody } from '../support/orders.js';
import {
  indiaHalfPastMidnight,
  receiptBody,
  receiptsHarness,
  type ReceiptsHarness,
} from '../support/receipts.js';

// ADR-0004's ownership and visibility rows, with real orders in every state: the cells the
// route matrix (authorization-matrix.test.ts) can't reach with a placeholder id. Buyer A
// owns one order per state, built through the API; Buyer B, Approver P, Buyer+Approver C,
// no-role N and the Admin each log in through the real login.

type Res = { status: number; body: unknown; text: string };

interface World {
  h: ReceiptsHarness;
  a: CookieJar;
  b: CookieJar;
  p: CookieJar;
  c: CookieJar;
  n: CookieJar;
  admin: CookieJar;
  aName: string;
  /** A's orders by state; `received` is approved and partly received, with one receipt. */
  orders: Record<OrderState, { id: string; poNumber: string; lineId: string }>;
  receiptId: string;
  approvedOn: string;
  bOrderIds: string[];
  bOwn: { id: string; poNumber: string };
}

type OrderState = 'draft' | 'pending' | 'received' | 'rejected' | 'cancelled';
const STATES: OrderState[] = ['draft', 'pending', 'received', 'rejected', 'cancelled'];

let w: World;

async function poNumberOf(h: ReceiptsHarness, id: string) {
  const [row] = await h.query<{ po_number: string }>(
    'SELECT po_number FROM purchase_orders WHERE id = $1',
    [id],
  );
  return row?.po_number ?? '';
}

/** A's orders in every state and the other callers, in a fresh database. */
async function build(): Promise<World> {
  const h = await receiptsHarness();
  const pUser = await h.seedUser({ roles: '{APPROVER}', name: 'Priya Approver' });
  let p = await h.loggedIn(pUser);
  const ifMatch2 = 2;

  // A's orders, through the API: a draft, a pending order (above the seeded tier), one
  // rejected and one cancelled by P, and an approved one received in part.
  const draft = await h.draftAt('10');
  const pending = await h.draftAt('200000');
  await h.submitOrder(pending.id, 1);
  const rejected = await h.draftAt('200000');
  await h.submitOrder(rejected.id, 1);
  expect((await h.rejectOrder(rejected.id, ifMatch2, p, { reason: 'Too dear' })).status).toBe(200);
  const cancelled = await h.approvedOrder([5], h.jar);
  expect((await h.cancelOrder(cancelled.id, ifMatch2, p, { reason: 'Not needed' })).status).toBe(
    200,
  );
  const received = await h.approvedOrder([10], h.jar);

  // Receipts are dated in India time on or after approval: the clock moves to 00:30 that
  // day, and everyone logs in again at the new time.
  const a = await h.setClock(indiaHalfPastMidnight(received.approvedOn));
  const receipt = await h.recordReceipt(
    received.id,
    receiptBody(received.approvedOn, [{ lineId: received.lineIds[0] ?? '', quantity: 3 }]),
    { as: a },
  );
  expect(receipt.status).toBe(201);
  p = await h.loggedIn(pUser);
  const b = await h.loggedIn(await h.seedUser({ roles: '{BUYER}', name: 'Bea Buyer' }));
  const c = await h.loggedIn(await h.seedUser({ roles: '{BUYER,APPROVER}', name: 'Chen Both' }));
  const n = await h.loggedIn(await h.seedUser({ roles: '{}', name: 'Nia Norole' }));
  const admin = await h.loggedIn(await h.seedUser({ roles: '{ADMIN}', name: 'Ada Admin' }));

  // B's own orders: a draft and an approved one, so B's lists and reports aren't empty.
  const bDraft = await h.draftAt('10', b);
  const bApproved = await h.approvedOrder([4], b);

  const lineOf = async (id: string) => {
    const [row] = await h.query<{ id: string }>(
      'SELECT id FROM order_lines WHERE order_id = $1 ORDER BY position LIMIT 1',
      [id],
    );
    return row?.id ?? '';
  };
  const entry = async (id: string) => ({
    id,
    poNumber: await poNumberOf(h, id),
    lineId: await lineOf(id),
  });
  return {
    h,
    a,
    b,
    p,
    c,
    n,
    admin,
    aName: h.buyer.name,
    orders: {
      draft: await entry(draft.id),
      pending: await entry(pending.id),
      received: await entry(received.id),
      rejected: await entry(rejected.id),
      cancelled: await entry(cancelled.id),
    },
    receiptId: (receipt.body as { id: string }).id,
    approvedOn: received.approvedOn,
    bOrderIds: [bDraft.id, bApproved.id],
    bOwn: { id: bApproved.id, poNumber: await poNumberOf(h, bApproved.id) },
  };
}

/** Each test gets its own database (checked and dropped after it), built afresh. */
function withWorld() {
  beforeEach(async () => {
    w = await build();
  }, 120_000);
}

/** A problem body without its per-request correlation id. */
function stable(res: Res) {
  const rest = { ...(res.body as Record<string, unknown>) };
  delete rest['correlationId'];
  return rest;
}

/** The order's actions B may try, each answered for a given order id. */
function actions(id: string): [string, (as: CookieJar) => Promise<Res>][] {
  const { h } = w;
  const order = w.orders.received;
  const receipt = receiptBody(w.approvedOn, [{ lineId: order.lineId, quantity: 1 }]);
  return [
    ['GET', (as) => h.getOrder(id, as)],
    ['PATCH', (as) => h.editOrder(id, h.orderBody(), 1, as)],
    ['submit', (as) => h.submitOrder(id, 1, as)],
    ['withdraw', (as) => h.withdrawOrder(id, 1, as, { reason: 'Changed my mind' })],
    ['delete', (as) => h.deleteOrder(id, 1, undefined, as)],
    ['record receipt', (as) => h.recordReceipt(id, receipt, { as })],
    ['timeline', (as) => h.get(`/orders/${id}/timeline`, as)],
    ['receipts list', (as) => h.listReceipts(id, as)],
    ['receipt detail', (as) => h.getReceipt(id, w.receiptId, as)],
  ];
}

/** What a refusal must not give away about A's order. */
function expectNothingLeaked(res: Res, state: OrderState) {
  const { poNumber, id } = w.orders[state];
  expect(res.text).not.toContain(poNumber);
  expect(res.text).not.toContain(w.aName);
  expect(res.text).not.toMatch(/PENDING_APPROVAL|APPROVED|REJECTED|CANCELLED|DRAFT/);
  expect(res.text).not.toContain(id);
}

describe('[FR-OWN-01] ADR-0004 "Other Buyer" column: 404, the same as an order that does not exist', () => {
  withWorld();

  it('[FR-OWN-01] B on each of A orders, every state × every action: 404 with the body of a random id', async () => {
    const random = randomUUID();
    const unknown = new Map<string, Res>();
    for (const [name, call] of actions(random)) unknown.set(name, await call(w.b));
    for (const state of STATES) {
      for (const [name, call] of actions(w.orders[state].id)) {
        const res = await call(w.b);
        const label = `${state} ${name}`;
        expect(res.status, label).toBe(404);
        expect(stable(res), label).toEqual(stable(unknown.get(name) as Res));
        expectNothingLeaked(res, state);
      }
    }
    // None of it changed A's orders or receipts.
    const rows = await w.h.query<{ status: string; version: number }>(
      'SELECT status, version FROM purchase_orders WHERE id = ANY($1::uuid[])',
      [STATES.map((s) => w.orders[s].id)],
    );
    expect(rows.map((r) => `${r.status} ${String(r.version)}`).sort()).toEqual(
      ['APPROVED 2', 'CANCELLED 3', 'DRAFT 1', 'PENDING_APPROVAL 2', 'REJECTED 3'].sort(),
    );
    expect(await w.h.receiptCounts(w.orders.received.id)).toEqual({ receipts: 1, lines: 1 });
  });

  it('[FR-OWN-01] B own order id with A receipt id is 404, the same as a random receipt id', async () => {
    const mixed = (await w.h.getReceipt(w.bOwn.id, w.receiptId, w.b)) as Res;
    const unknown = (await w.h.getReceipt(w.bOwn.id, randomUUID(), w.b)) as Res;
    expect(mixed.status).toBe(404);
    expect(stable(mixed)).toEqual(stable(unknown));
    expectNothingLeaked(mixed, 'received');
  });
});

describe('[FR-OWN-01] ADR-0004 "Outstanding report and order lists": filters never widen what B sees', () => {
  withWorld();

  const aIds = () => STATES.map((s) => w.orders[s].id);

  async function itemsOf(path: string) {
    const res = await w.h.get(path, w.b);
    expect(res.status, path).toBe(200);
    return res.body as { items: { id?: string; poNumber?: string }[]; total: number };
  }

  it('[FR-OWN-01] /orders with any status, vendorId, A exact PO number, dates, page or pageSize', async () => {
    const today = w.approvedOn;
    const queries = [
      ...ORDER_STATUSES.map((s) => `status=${s}`),
      `vendorId=${w.h.vendorId}`,
      ...STATES.map((s) => `poNumber=${w.orders[s].poNumber}`),
      `createdFrom=2000-01-01&createdTo=2999-12-31`,
      `createdFrom=${today}&createdTo=${today}`,
      ...[1, 2, 3, 4, 5, 6, 7].map((page) => `page=${String(page)}&pageSize=1`),
      `pageSize=${String(PAGE_SIZE_MAX)}`,
      `status=APPROVED&vendorId=${w.h.vendorId}&poNumber=${w.orders.received.poNumber}`,
    ];
    for (const query of queries) {
      const { items, total } = await itemsOf(`/orders?${query}`);
      for (const item of items) expect(w.bOrderIds, query).toContain(item.id);
      expect(total, query).toBeLessThanOrEqual(w.bOrderIds.length);
      for (const id of aIds())
        expect(
          items.map((i) => i.id),
          query,
        ).not.toContain(id);
    }
  });

  it('[FR-RPT-01] both outstanding reports, with every filter and page: only B orders', async () => {
    const queries = [
      '',
      `vendorId=${w.h.vendorId}`,
      ...AGE_BUCKETS.map((bucket) => `ageBucket=${bucket}`),
      'page=1&pageSize=1',
      'page=2&pageSize=1',
      `pageSize=${String(PAGE_SIZE_MAX)}`,
    ];
    for (const query of queries) {
      const { items, total } = await itemsOf(`/reports/outstanding?${query}`);
      for (const item of items) expect(item.poNumber, query).toBe(w.bOwn.poNumber);
      // A's partly received order is outstanding too, at the same vendor and age: B's
      // order is the only one B may see.
      expect(total, query).toBe(
        query.startsWith('ageBucket=') && !query.endsWith('DAYS_0_30') ? 0 : 1,
      );
    }
    for (const query of ['', 'page=1&pageSize=1', `pageSize=${String(PAGE_SIZE_MAX)}`]) {
      const res = await w.h.get(`/reports/outstanding/vendors?${query}`, w.b);
      expect(res.status).toBe(200);
      // One vendor, counting B's one order: A's order at the same vendor would make it 2.
      const { items } = res.body as { items: { orderCount: number }[] };
      expect(
        items.map((v) => v.orderCount),
        query,
      ).toEqual([1]);
    }
  });
});

describe('[FR-OWN-01] ADR-0004 Buyer+Approver on another buyer order', () => {
  withWorld();

  it('[FR-OWN-01] C on A non-draft orders: edit, submit, withdraw and receipt are 403 NOT_ORDER_OWNER', async () => {
    const { h } = w;
    for (const state of ['pending', 'received', 'rejected', 'cancelled'] as const) {
      const { id, lineId } = w.orders[state];
      const calls: [string, Promise<Res>][] = [
        ['edit', h.editOrder(id, h.orderBody(), 1, w.c)],
        ['submit', h.submitOrder(id, 1, w.c)],
        ['withdraw', h.withdrawOrder(id, 1, w.c, { reason: 'x' })],
        [
          'receipt',
          h.recordReceipt(id, receiptBody(w.approvedOn, [{ lineId, quantity: 1 }]), {
            as: w.c,
          }),
        ],
      ];
      for (const [name, call] of calls) {
        const res = await call;
        expect(res.status, `${state} ${name}`).toBe(403);
        expect(res.body, `${state} ${name}`).toMatchObject({ code: 'NOT_ORDER_OWNER' });
      }
    }
  });

  it('[FR-OWN-01] C on A draft: every action is 404, the same as a random id', async () => {
    const random = randomUUID();
    const real = actions(w.orders.draft.id);
    const fake = actions(random);
    for (const [i, [name, call]] of real.entries()) {
      const res = await call(w.c);
      const unknown = await (fake[i]?.[1] as (as: CookieJar) => Promise<Res>)(w.c);
      expect(res.status, name).toBe(404);
      expect(stable(res), name).toEqual(stable(unknown));
      expectNothingLeaked(res, 'draft');
    }
  });
});

describe('[FR-ACT-01] ADR-0004 "Approver" column on order writes: decided before the order is looked up', () => {
  withWorld();

  it('[FR-ACT-01] P editing, submitting, withdrawing, deleting or receiving: 403 FORBIDDEN, the same body as a random id', async () => {
    const { h } = w;
    const random = randomUUID();
    const body = receiptBody(w.approvedOn, [{ lineId: w.orders.received.lineId, quantity: 1 }]);
    const calls = (id: string): [string, () => Promise<Res>, string][] => [
      ['edit', () => h.editOrder(id, h.orderBody(), 1, w.p), ORDER_APPROVER_READ_ONLY_MESSAGE],
      ['submit', () => h.submitOrder(id, 1, w.p), ORDER_APPROVER_READ_ONLY_MESSAGE],
      [
        'withdraw',
        () => h.withdrawOrder(id, 1, w.p, { reason: 'x' }),
        ORDER_APPROVER_READ_ONLY_MESSAGE,
      ],
      ['delete', () => h.deleteOrder(id, 1, undefined, w.p), ORDER_APPROVER_READ_ONLY_MESSAGE],
      ['receipt', () => h.recordReceipt(id, body, { as: w.p }), ORDER_RECEIPT_APPROVER_MESSAGE],
    ];
    for (const state of STATES) {
      const real = calls(w.orders[state].id);
      const fake = calls(random);
      for (const [i, [name, call, detail]] of real.entries()) {
        const res = await call();
        const label = `${state} ${name}`;
        expect(res.status, label).toBe(403);
        expect(res.body, label).toMatchObject({ code: 'FORBIDDEN', detail });
        expect(stable(res), label).toEqual(stable(await (fake[i]?.[1] as () => Promise<Res>)()));
      }
    }
  });
});

describe('[FR-ACT-01] ADR-0004 "Admin" column on an approved, partly received order', () => {
  withWorld();

  it('[FR-ACT-01] the Admin reads it, its timeline and its receipts; every write is 403 FORBIDDEN', async () => {
    const { h } = w;
    const { id, lineId } = w.orders.received;
    expect((await h.getOrder(id, w.admin)).status).toBe(200);
    expect((await h.get(`/orders/${id}/timeline`, w.admin)).status).toBe(200);
    expect((await h.listReceipts(id, w.admin)).status).toBe(200);
    expect((await h.getReceipt(id, w.receiptId, w.admin)).status).toBe(200);
    const writes: [string, Promise<Res>][] = [
      ['create', h.createOrder(h.orderBody(), { as: w.admin })],
      ['edit', h.editOrder(id, h.orderBody(), 3, w.admin)],
      ['submit', h.submitOrder(id, 3, w.admin)],
      ['withdraw', h.withdrawOrder(id, 3, w.admin, { reason: 'x' })],
      ['delete', h.deleteOrder(id, 3, undefined, w.admin)],
      ['approve', h.approveOrder(id, 3, w.admin)],
      ['reject', h.rejectOrder(id, 3, w.admin, { reason: 'x' })],
      ['cancel', h.cancelOrder(id, 3, w.admin, { reason: 'x' })],
      [
        'receipt',
        h.recordReceipt(id, receiptBody(w.approvedOn, [{ lineId, quantity: 1 }]), {
          as: w.admin,
        }),
      ],
    ];
    for (const [name, call] of writes) {
      const res = await call;
      expect(res.status, name).toBe(403);
      expect(res.body, name).toMatchObject({
        code: 'FORBIDDEN',
        detail: ORDER_ADMIN_READ_ONLY_MESSAGE,
      });
    }
    expect(await h.receiptCounts(id)).toEqual({ receipts: 1, lines: 1 });
  });
});

describe('[NFR-VAL-01] owner, state and derived fields in a body are refused, and nothing changes', () => {
  withWorld();

  // ADR-0007: an order body (create, PATCH) refuses any field of the order response as
  // READ_ONLY_FIELD; any other field no body defines, and any extra field in an action's
  // body (submit, withdraw, receipt), is UNKNOWN_FIELD.
  const FIELDS: Record<string, unknown> = {
    ownerId: randomUUID(),
    status: 'APPROVED',
    total: '1.00',
    poNumber: 'PO-2026-01-000001',
    version: 9,
    createdBy: randomUUID(),
  };

  async function orderRow(id: string) {
    const [row] = await w.h.query(
      `SELECT owner_id::text, status, total::text, po_number, version
         FROM purchase_orders WHERE id = $1`,
      [id],
    );
    return row;
  }

  function codeFor(res: Res, field: string) {
    const details = (res.body as { details?: { path: string; code: string }[] }).details ?? [];
    return details.find((d) => d.path.endsWith(field))?.code;
  }

  it('[NFR-VAL-01] create, PATCH, submit, withdraw and receipt bodies each refuse every one of them', async () => {
    const { h } = w;
    const draft = w.orders.draft;
    const pending = w.orders.pending;
    const received = w.orders.received;
    const before = {
      orders: await h.count('purchase_orders'),
      draft: await orderRow(draft.id),
      pending: await orderRow(pending.id),
      received: await orderRow(received.id),
      receipts: await h.receiptCounts(received.id),
    };
    const seen: Record<string, Record<string, string | undefined>> = {};
    for (const [field, value] of Object.entries(FIELDS)) {
      const extra = { [field]: value };
      const calls: [string, Promise<Res>][] = [
        ['create', h.createOrder(h.orderBody(undefined, extra), { as: w.a })],
        [
          'PATCH',
          h.editOrder(
            draft.id,
            h.orderBody([lineBody({ quantity: 2, unitPrice: '10' })], extra),
            1,
            w.a,
          ),
        ],
        ['submit', h.submitOrder(draft.id, 1, w.a, extra)],
        ['withdraw', h.withdrawOrder(pending.id, 2, w.a, { reason: 'x', ...extra })],
        [
          'receipt',
          h.recordReceipt(
            received.id,
            receiptBody(w.approvedOn, [{ lineId: received.lineId, quantity: 1 }], extra),
            { as: w.a },
          ),
        ],
      ];
      for (const [name, call] of calls) {
        const res = await call;
        expect(res.status, `${name} ${field}`).toBe(400);
        (seen[name] ??= {})[field] = codeFor(res, field);
      }
    }
    const orderBody = {
      ownerId: 'READ_ONLY_FIELD',
      status: 'READ_ONLY_FIELD',
      total: 'READ_ONLY_FIELD',
      poNumber: 'READ_ONLY_FIELD',
      version: 'READ_ONLY_FIELD',
      createdBy: 'UNKNOWN_FIELD',
    };
    const actionBody = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, 'UNKNOWN_FIELD']));
    expect(seen).toEqual({
      create: orderBody,
      PATCH: orderBody,
      submit: actionBody,
      withdraw: actionBody,
      receipt: actionBody,
    });
    expect({
      orders: await h.count('purchase_orders'),
      draft: await orderRow(draft.id),
      pending: await orderRow(pending.id),
      received: await orderRow(received.id),
      receipts: await h.receiptCounts(received.id),
    }).toEqual(before);
  });
});

describe('[NFR-SEC-03] after the Admin changes or ends B access, B existing tokens', () => {
  async function withB() {
    const h = await receiptsHarness();
    const admin = await h.loggedIn(await h.seedUser({ roles: '{ADMIN}', name: 'Ada Admin' }));
    const bUser = await h.seedUser({ roles: '{BUYER}', name: 'Bea Buyer' });
    const b = await h.loggedIn(bUser);
    const patch = (body: unknown) =>
      h.send('patch', `/admin/users/${bUser.id}`, admin, body, { 'If-Match': '"1"' });
    return { h, b, patch };
  }

  it('[NFR-SEC-03] a role change: the access token and the refresh are both 401 SESSION_REVOKED, ROLES_CHANGED', async () => {
    const { h, b, patch } = await withB();
    expect((await patch({ roles: ['APPROVER'] })).status).toBe(200);
    const access = await h.get('/orders', b);
    expect(access.status).toBe(401);
    expect(access.body).toMatchObject({ code: 'SESSION_REVOKED', reason: 'ROLES_CHANGED' });
    const refresh = await h.withRefresh('/auth/refresh', b);
    expect(refresh.status).toBe(401);
    expect(refresh.body).toMatchObject({ code: 'SESSION_REVOKED', reason: 'ROLES_CHANGED' });
  });

  it('[NFR-SEC-03] a deactivation: the access token and the refresh are both 401 ACCOUNT_DEACTIVATED', async () => {
    const { h, b, patch } = await withB();
    expect((await patch({ isActive: false })).status).toBe(200);
    const access = await h.get('/orders', b);
    expect(access.status).toBe(401);
    expect(access.body).toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
    const refresh = await h.withRefresh('/auth/refresh', b);
    expect(refresh.status).toBe(401);
    expect(refresh.body).toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
  });

  it('[NFR-SEC-03] the Admin cannot remove every role: an empty role set is 400 INVALID_ROLE_SET', async () => {
    const { h, b, patch } = await withB();
    const res = await patch({ roles: [] });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('INVALID_ROLE_SET');
    expect((await h.get('/orders', b)).status).toBe(200);
  });
});
