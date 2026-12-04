import type { Browser, Page, TestInfo } from '@playwright/test';
import { expect, test } from './support/test';
import { loggedInAdmin } from './support/accounts';
import { assignRole, logInAs, signUpAndVerify } from './support/signup';

// Back links in the production build (ADR-0018, 2026-12-03): an order's back link returns
// to the list as the user left it, filters and page included, and an editor's back link
// goes through the unsaved-changes guard.

test.describe.configure({ mode: 'serial' });

let buyer: Page;
let admin: Page;
const run = String(Date.now());

async function newPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const { baseURL, ignoreHTTPSErrors } = testInfo.project.use;
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(ignoreHTTPSErrors === undefined ? {} : { ignoreHTTPSErrors }),
  });
  return context.newPage();
}

test.beforeAll(async ({ browser }, testInfo) => {
  testInfo.setTimeout(120_000);
  admin = await newPage(browser, testInfo);
  await loggedInAdmin(admin);
  buyer = await newPage(browser, testInfo);
  const user = await signUpAndVerify(buyer, `Back Link Buyer ${run}`);
  await assignRole(admin, user, 'Buyer');
  await logInAs(buyer, user.email, 'Welcome');
});

test.afterAll(async () => {
  await Promise.all([buyer, admin].map((page) => page.context().close()));
});

const cell = (page: Page, label: string, line: number) =>
  page.getByLabel(`${label}, line ${String(line)}`, { exact: true });

/** A one-line draft from Acme Supplies; returns its path and PO number. */
async function createDraft(page: Page) {
  await page.goto('/orders/new');
  await page.getByRole('combobox', { name: 'Vendor' }).fill('Acme');
  await page.getByRole('option', { name: 'Acme Supplies', exact: true }).click();
  await cell(page, 'Description', 1).fill('Shelving');
  await cell(page, 'Quantity', 1).fill('2');
  await cell(page, 'Unit price', 1).fill('100');
  await page.getByRole('button', { name: 'Create order' }).click();
  const heading = page.getByRole('heading', { level: 1, name: /^PO-\d{4}-\d{2}-\d{6,}$/ });
  await expect(heading).toBeVisible();
  return { path: new URL(page.url()).pathname, poNumber: (await heading.textContent()) ?? '' };
}

test.describe('[NFR-FE-04] back links', () => {
  test('[NFR-FE-04] back from an order shows the Orders page as it was filtered', async () => {
    const { poNumber } = await createDraft(buyer);
    await buyer.goto('/orders?status=DRAFT');
    await buyer.getByRole('link', { name: poNumber, exact: true }).click();
    await expect(buyer.getByRole('heading', { level: 1, name: poNumber })).toBeVisible();

    await buyer.getByRole('link', { name: 'Back to Orders' }).click();
    await expect(buyer.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
    const url = new URL(buyer.url());
    expect(url.pathname).toBe('/orders');
    expect(url.searchParams.get('status')).toBe('DRAFT');
  });
});

test.describe('[NFR-FE-09] back links on editors', () => {
  test('[NFR-FE-09] the back link from an edited draft asks to discard the changes', async () => {
    const { path, poNumber } = await createDraft(buyer);
    await buyer.goto(`${path}/edit`);
    await cell(buyer, 'Quantity', 1).fill('3');

    await buyer.getByRole('link', { name: `Back to ${poNumber}` }).click();
    const dialog = buyer.getByRole('alertdialog', { name: 'Discard your unsaved changes?' });
    await expect(dialog).toBeVisible();
    expect(new URL(buyer.url()).pathname).toBe(`${path}/edit`);
  });
});
