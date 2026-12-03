import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from './support/axe';
import { expectDialog } from './support/dialogs';
import { fakeApi, json, ME, problem } from './support/fake-api';
import { approvedOrder, order, orderLine, ORDER_ID } from './support/orders';
import { renderApp } from './support/render-app';
import { page } from './support/vendors';

// Record receipt (contracts/ui.md; spec FR-019, US1, US2): the owner of an approved order
// with something outstanding opens a form over the lines still to come, enters what
// arrived, and confirms in a dialog that says, per line, what the receipt does. One
// Idempotency-Key per opened dialog, reused on retry; one request on a double click.

afterEach(() => {
  vi.unstubAllGlobals();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OWNER = { ...ME, id: order().owner.id, roles: ['BUYER'] };
const LINE_B = '0192e4a0-0000-7000-8000-0000000000c2';
const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

/** Washers 40 of 100 received; Bolts 7 of 7 (nothing outstanding). */
const partly = () =>
  approvedOrder({
    lines: [
      orderLine({ quantity: 100, receivedQuantity: 40 }),
      orderLine({ id: LINE_B, description: 'Bolts', quantity: 7, receivedQuantity: 7 }),
    ],
    receiptProgress: 'PARTIALLY_RECEIVED',
  });

const recorded = {
  id: '0192e4a0-0000-7000-8000-0000000000d1',
  receivedOn: TODAY,
  recordedAt: '2026-11-25T04:00:00.000Z',
  note: null,
  receiptProgress: 'FULLY_RECEIVED',
  lines: [
    {
      lineId: orderLine().id,
      position: 0,
      quantity: 60,
      receivedBefore: 40,
      receivedAfter: 100,
      outstandingAfter: 0,
    },
  ],
};

function show(
  shown: Record<string, unknown>,
  {
    user = OWNER,
    post = () => json(201, recorded),
  }: { user?: Record<string, unknown>; post?: () => Response } = {},
) {
  const seen = fakeApi({
    'GET /me': () => json(200, user),
    [`GET /orders/${ORDER_ID}`]: () => json(200, shown, { ETag: '"3"' }),
    [`GET /orders/${ORDER_ID}/receipts`]: () => json(200, page([])),
    [`POST /orders/${ORDER_ID}/receipts`]: post,
    'GET /approvals': () => json(200, page([])),
    'GET /orders': () => json(200, page([])),
  });
  return { ...renderApp(`/orders/${ORDER_ID}`), seen };
}

const heading = () => screen.findByRole('heading', { level: 1, name: 'PO-2026-27-000123' });
const posts = (seen: Request[]) =>
  seen.filter((r) => r.method === 'POST' && new URL(r.url).pathname.endsWith('/receipts'));

async function openForm() {
  const app = show(partly());
  await heading();
  await app.user.click(screen.getByRole('button', { name: 'Record receipt' }));
  return { ...app, form: screen.getByRole('form', { name: 'Record receipt' }) };
}

/** The receipt dialog's table, as rows of cell text, the header first. */
const rowsOf = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent.trim()));

/** The success toast's live region. */
const notifications = () => screen.getByRole('status', { name: 'Notifications' });

describe('[FR-RCV-01] who is offered Record receipt', () => {
  it('[FR-RCV-01] the owner of an approved order with something outstanding, no one else', async () => {
    const cases: [string, Record<string, unknown>, Record<string, unknown>, boolean][] = [
      ['owner, partly received', partly(), OWNER, true],
      ['owner, nothing received', approvedOrder(), OWNER, true],
      [
        'owner, fully received',
        approvedOrder({
          lines: [orderLine({ receivedQuantity: 3 })],
          receiptProgress: 'FULLY_RECEIVED',
        }),
        OWNER,
        false,
      ],
      ['owner, draft', order(), OWNER, false],
      [
        'an Approver',
        partly(),
        { ...ME, id: '0192e4a0-0000-7000-8000-00000000aaaa', roles: ['APPROVER'] },
        false,
      ],
      [
        'another Buyer',
        partly(),
        { ...ME, id: '0192e4a0-0000-7000-8000-00000000bbbb', roles: ['BUYER'] },
        false,
      ],
    ];
    for (const [name, shown, user, offered] of cases) {
      show(shown, { user });
      await heading();
      expect(!!screen.queryByRole('button', { name: 'Record receipt' }), name).toBe(offered);
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe('[FR-RCV-01] the receipt form', () => {
  it('[FR-RCV-01] one quantity per line still to come, labelled by line; the date today in India, between approval and today', async () => {
    const { form } = await openForm();
    const quantities = within(form).getAllByRole('spinbutton', { name: /quantity received/ });
    expect(quantities).toHaveLength(1);
    expect(quantities[0]).toHaveAccessibleName(
      'Line 1, Washers: quantity received (60 outstanding)',
    );
    // The date reads dd/mm/yyyy (en-IN); the API gets ISO (below).
    const date = within(form).getByRole('group', { name: 'Receipt date' });
    expect(date).toHaveTextContent(TODAY.split('-').reverse().join('/'));
    expect(within(form).getByLabelText('Note (optional)')).toHaveAttribute('maxlength', '500');
    const continueButton = within(form).getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeEnabled();
    expect(continueButton).toHaveAttribute('type', 'submit');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[FR-RCV-01] the receipt date is typed dd/mm/yyyy, refused before approval, and sent as ISO', async () => {
    const { user, form, seen } = await openForm();
    const date = within(form).getByRole('group', { name: 'Receipt date' });
    const day = within(date).getByRole('spinbutton', { name: /^day/ });
    await user.click(day);
    await user.keyboard('17112026');
    expect(day).toHaveAttribute('aria-invalid', 'true');
    await user.click(day);
    await user.keyboard('18112026');
    expect(date).toHaveTextContent('18/11/2026');
    expect(day).not.toHaveAttribute('aria-invalid');
    await user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '5');
    await user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
    await waitFor(() => {
      expect(posts(seen)).toHaveLength(1);
    });
    expect(await posts(seen)[0]?.clone().json()).toMatchObject({ receivedOn: '2026-11-18' });
  });

  it('[NFR-FE-09] Enter in a quantity submits the form and opens the dialog', async () => {
    const { user, form } = await openForm();
    await user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '5{Enter}');
    expect(rowsOf(await screen.findByRole('alertdialog'))).toEqual([
      ['Line', 'Receiving', 'Outstanding after'],
      ['1 · Washers', '5', '55'],
    ]);
  });

  it('[NFR-FE-09] every line blank: the message is tied to the lines and focus moves to the first', async () => {
    const { user, form, seen } = await openForm();
    await user.click(within(form).getByRole('button', { name: 'Continue' }));
    const message = within(form).getByText('Enter a quantity for at least one line.');
    const first = within(form).getAllByRole('spinbutton')[0] as HTMLElement;
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-describedby', message.id);
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(posts(seen)).toHaveLength(0);
    // Entering a quantity clears it.
    await user.type(first, '1');
    expect(
      within(form).queryByText('Enter a quantity for at least one line.'),
    ).not.toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[FR-RCV-01] the dialog tables each line received and what stays, marks a full line, and says once that receipts are final', async () => {
    const { user, form } = await openForm();
    await user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '60');
    await user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    expectDialog(dialog, {
      title: 'Record receipt for PO-2026-27-000123?',
      summary: [
        'Order: PO-2026-27-000123',
        'Vendor: Acme Supplies (as submitted)',
        'Total: ₹1,50,000.00',
      ],
      says: ["Receipts can't be changed."],
      confirm: 'Record receipt',
      cancel: 'Cancel',
      danger: false,
    });
    expect(rowsOf(dialog)).toEqual([
      ['Line', 'Receiving', 'Outstanding after'],
      ['1 · Washers', '60', '0 Fully received'],
    ]);
    expect(dialog).toHaveTextContent(/Received on \d{1,2} \w+ \d{4}\. Receipts can't be changed\./);
    // Said once, in the footer: no per-line repeat.
    expect(dialog.textContent.match(/can't be changed/g)).toHaveLength(1);
    expect(dialog).not.toHaveTextContent('This marks line 1');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-CON-01] confirming sends one request with an Idempotency-Key, then reloads and says so', async () => {
    const { user, form, seen } = await openForm();
    await user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '60');
    await user.type(within(form).getByLabelText('Note (optional)'), 'Second van');
    await user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.dblClick(within(dialog).getByRole('button', { name: 'Record receipt' }));
    expect(
      await within(notifications()).findByText('Receipt recorded on PO-2026-27-000123'),
    ).toBeInTheDocument();
    const sent = posts(seen);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.headers.get('Idempotency-Key')).toMatch(UUID);
    expect(await sent[0]?.clone().json()).toEqual({
      receivedOn: TODAY,
      note: 'Second van',
      lines: [{ lineId: orderLine().id, quantity: 60 }],
    });
    expect(screen.queryByRole('form', { name: 'Record receipt' })).not.toBeInTheDocument();
    const orderReads = seen.filter(
      (r) => r.method === 'GET' && new URL(r.url).pathname.endsWith(ORDER_ID),
    );
    expect(orderReads.length).toBeGreaterThan(1);
  });

  it('[NFR-CON-01] a retry from the same dialog reuses its Idempotency-Key', async () => {
    let calls = 0;
    const app = show(partly(), {
      post: () => {
        calls += 1;
        return calls === 1 ? problem(503, 'SERVICE_UNAVAILABLE') : json(201, recorded);
      },
    });
    await heading();
    await app.user.click(screen.getByRole('button', { name: 'Record receipt' }));
    const form = screen.getByRole('form', { name: 'Record receipt' });
    await app.user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '5');
    await app.user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
    await within(dialog).findByRole('alert');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
    await within(notifications()).findByText('Receipt recorded on PO-2026-27-000123');
    const keys = posts(app.seen).map((r) => r.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('[FR-RCV-02] an over-receipt is shown inside the dialog, every line named; Reload order; the inputs marked', async () => {
    const app = show(partly(), {
      post: () =>
        problem(409, 'RECEIPT_EXCEEDS_OUTSTANDING', {
          detail: 'Nothing was recorded. Line 1 has only 50 outstanding; you entered 60.',
          lines: [{ lineId: orderLine().id, position: 0, outstanding: 50, requested: 60 }],
        }),
    });
    await heading();
    await app.user.click(screen.getByRole('button', { name: 'Record receipt' }));
    const form = screen.getByRole('form', { name: 'Record receipt' });
    await app.user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '60');
    await app.user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Nothing was recorded.');
    expect(alert).toHaveTextContent('Line 1 has only 50 outstanding; you entered 60.');
    expect(within(dialog).getByRole('button', { name: 'Reload order' })).toBeInTheDocument();
    // The modal hides the form behind it from the accessibility tree while it is open.
    expect(within(form).getAllByRole('spinbutton', { hidden: true })[0]).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('[FR-RCV-01] a receipt date before approval is refused inside the dialog with the approval date', async () => {
    const app = show(partly(), {
      post: () =>
        problem(400, 'VALIDATION_FAILED', {
          details: [{ path: 'body.receivedOn', code: 'DATE_BEFORE_APPROVAL' }],
        }),
    });
    await heading();
    await app.user.click(screen.getByRole('button', { name: 'Record receipt' }));
    const form = screen.getByRole('form', { name: 'Record receipt' });
    await app.user.type(within(form).getAllByRole('spinbutton')[0] as HTMLElement, '1');
    await app.user.click(within(form).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('alertdialog');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(
      /Receipt date: Enter a date on or after the order's approval \(\d{1,2} [A-Z][a-z]+ \d{4}\)\./,
    );
  });

  it('[FR-RCV-02] after an over-receipt the page settles, and a corrected quantity is no longer marked', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const app = show(partly(), {
        post: () =>
          problem(409, 'RECEIPT_EXCEEDS_OUTSTANDING', {
            detail: 'Nothing was recorded. Line 1 has only 50 outstanding; you entered 60.',
            lines: [{ lineId: orderLine().id, position: 0, outstanding: 50, requested: 60 }],
          }),
      });
      await heading();
      await app.user.click(screen.getByRole('button', { name: 'Record receipt' }));
      const form = screen.getByRole('form', { name: 'Record receipt' });
      const quantity = within(form).getAllByRole('spinbutton')[0] as HTMLElement;
      await app.user.type(quantity, '60');
      await app.user.click(within(form).getByRole('button', { name: 'Continue' }));
      const dialog = await screen.findByRole('alertdialog');
      await app.user.click(within(dialog).getByRole('button', { name: 'Record receipt' }));
      await within(dialog).findByRole('alert');
      // Rendering stops: no update loop between the dialog and the form.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(errors.mock.calls.flat().join(' ')).not.toMatch(/Maximum update depth/);
      await app.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await app.user.clear(quantity);
      await app.user.type(quantity, '50');
      expect(quantity).not.toHaveAttribute('aria-invalid');
    } finally {
      errors.mockRestore();
    }
  });
});
