import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page, TestInfo } from '@playwright/test';
import { expect, test } from './support/test';
import { loggedInAdmin } from './support/accounts';
import { assignRole, logInAs, signUpAndVerify } from './support/signup';
import { settled } from './support/axe';

// Tables at 360px (ADR-0018): no table scrolls sideways; each row is a card, its title
// first, then one "label  value" row per column, numbers and money on the right. Axe on
// the whole page. One partly received order (auto-approved, below the seeded tier) gives
// the order page, its receipt lines and the Outstanding report something to show.

test.describe.configure({ mode: 'serial' });

let buyer: Page;
const run = String(Date.now());

async function newPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const { baseURL, ignoreHTTPSErrors } = testInfo.project.use;
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(ignoreHTTPSErrors === undefined ? {} : { ignoreHTTPSErrors }),
  });
  return context.newPage();
}

const cell = (page: Page, label: string, line: number) =>
  page.getByLabel(`${label}, line ${String(line)}`, { exact: true });

let orderPath = '';
let poNumber = '';

test.beforeAll(async ({ browser }, testInfo) => {
  testInfo.setTimeout(120_000);
  const admin = await newPage(browser, testInfo);
  await loggedInAdmin(admin);
  buyer = await newPage(browser, testInfo);
  const user = await signUpAndVerify(buyer, `Narrow Buyer ${run}`);
  await assignRole(admin, user, 'Buyer');
  await admin.context().close();
  await logInAs(buyer, user.email, 'Welcome');

  // A one-line order below the tier: approved on submit, then received in part.
  await buyer.goto('/orders/new');
  await buyer.getByRole('combobox', { name: 'Vendor' }).fill('Acme');
  await buyer.getByRole('option', { name: 'Acme Supplies', exact: true }).click();
  await cell(buyer, 'Description', 1).fill('Galvanised steel shelving units, heavy duty');
  await cell(buyer, 'Quantity', 1).fill('10');
  await cell(buyer, 'Unit price', 1).fill('4500');
  await buyer.getByRole('button', { name: 'Create order' }).click();
  const heading = buyer.getByRole('heading', { level: 1, name: /^PO-\d{4}-\d{2}-\d{6,}$/ });
  await expect(heading).toBeVisible();
  poNumber = (await heading.textContent()) ?? '';
  orderPath = new URL(buyer.url()).pathname;
  await buyer.getByRole('button', { name: 'Submit', exact: true }).click();
  await buyer
    .getByRole('alertdialog', { name: `Submit ${poNumber}?` })
    .getByRole('button', { name: /^Submit( order)?$/ })
    .click();
  await buyer.getByRole('button', { name: 'Record receipt', exact: true }).click();
  const form = buyer.getByRole('form', { name: 'Record receipt' });
  await form.getByLabel(/^Line 1, .*: quantity received/).fill('3');
  await form.getByRole('button', { name: 'Continue' }).click();
  await buyer
    .getByRole('alertdialog', { name: `Record receipt for ${poNumber}?` })
    .getByRole('button', { name: 'Record receipt' })
    .click();
  await expect(buyer.getByRole('region', { name: 'Receipts' })).toContainText('Received on');
  await buyer.setViewportSize({ width: 360, height: 740 });
});

test.afterAll(async () => {
  await buyer.context().close();
});

/** Everything on the page that scrolls sideways, and whether the page itself does. */
async function sideways(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const found = [...document.querySelectorAll('*')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX))
      .map((el) => el.querySelector('table')?.getAttribute('aria-label') ?? el.tagName);
    return root.scrollWidth > root.clientWidth ? [...found, 'the page'] : found;
  });
}

async function axe(page: Page): Promise<string[]> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.help}`);
}

/** A card's rows as "label value", read as the eye reads them (CSS labels included). */
async function cardRows(page: Page, table: string): Promise<string[]> {
  return page
    .getByRole('table', { name: table })
    .locator('tbody tr')
    .first()
    .locator('td')
    .evaluateAll((cells) =>
      cells.map((td) => {
        const label = td.getAttribute('data-label') ?? '';
        const value = td.textContent.trim();
        return label === '' ? value : `${label} ${value}`;
      }),
    );
}

test.describe('[NFR-FE-05] tables at 360px', () => {
  test('[NFR-FE-05] the order page: each line a card, description first, money on the right; nothing scrolls sideways', async () => {
    await buyer.goto(orderPath);
    await buyer.getByRole('button', { name: 'Show lines' }).click();
    await expect(buyer.getByRole('table', { name: 'Receipt lines' })).toBeVisible();
    expect(await sideways(buyer)).toEqual([]);
    expect(await axe(buyer), 'order page at 360px').toEqual([]);

    expect(await cardRows(buyer, 'Lines')).toEqual([
      'Galvanised steel shelving units, heavy duty',
      'Quantity 10',
      'Unit price ₹4,500.00',
      'Line total ₹45,000.00',
      'Received 3',
      'Outstanding 7',
    ]);
    // Money on the right of its card, under the line total's label row.
    const unitPrice = buyer
      .getByRole('table', { name: 'Lines' })
      .locator('tbody tr')
      .first()
      .locator('td')
      .nth(2);
    expect(
      await unitPrice.evaluate((td) => {
        const card = td.closest('tr')?.getBoundingClientRect();
        const value = document.createRange();
        value.selectNodeContents(td);
        const box = value.getBoundingClientRect();
        return card ? Math.round(card.right - box.right) : -1;
      }),
    ).toBeLessThan(40);
    expect(await cardRows(buyer, 'Receipt lines')).toEqual([
      'Line 1',
      'Description Galvanised steel shelving units, heavy duty',
      'Quantity 3',
    ]);
  });

  test('[NFR-FE-05] the Outstanding report, its lines and its by-vendor view: nothing scrolls sideways', async () => {
    await buyer.goto('/reports/outstanding');
    await buyer.getByRole('button', { name: `Show lines of ${poNumber}` }).click();
    await expect(buyer.getByRole('table', { name: `Lines of ${poNumber}` })).toBeVisible();
    expect(await sideways(buyer)).toEqual([]);
    expect(await axe(buyer), 'outstanding report at 360px').toEqual([]);

    await buyer.goto('/reports/outstanding/vendors');
    await expect(buyer.getByRole('cell', { name: /Acme Supplies/ }).first()).toBeVisible();
    expect(await sideways(buyer)).toEqual([]);
    expect(await axe(buyer), 'outstanding by vendor at 360px').toEqual([]);
  });

  test('[NFR-FE-05] the Profile sessions table: nothing scrolls sideways', async () => {
    await buyer.goto('/profile');
    await expect(buyer.getByRole('button', { name: /^Revoke / }).first()).toBeVisible();
    expect(await sideways(buyer)).toEqual([]);
    expect(await axe(buyer), 'profile at 360px').toEqual([]);
  });
});
