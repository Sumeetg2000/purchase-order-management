import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page, TestInfo } from '@playwright/test';
import { loggedInAdmin } from './support/accounts';
import { assignRole, chooseRadio, logInAs, signUpAndVerify } from './support/signup';
import { expect, test } from './support/test';
import { settled } from './support/axe';

// Search and filters end to end: the vendor picker and the PO-number search match any part
// of the text; the vendor filter sets vendorId; the dates read dd/mm/yyyy and the URL keeps
// ISO. A Buyer's own vendor and order, made here, keep the results to one row.

test.describe.configure({ mode: 'serial' });

let buyer: Page;
let admin: Page;
let poNumber = '';
const run = String(Date.now());
const vendorName = `Search ${run} Lantern Goods`;

async function newPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const { baseURL, ignoreHTTPSErrors } = testInfo.project.use;
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(ignoreHTTPSErrors === undefined ? {} : { ignoreHTTPSErrors }),
  });
  return context.newPage();
}

async function axe(page: Page): Promise<string[]> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.help}`);
}

/** Today in India, as the date fields show it and as the URL keeps it. */
function indiaToday(): { shown: string; iso: string } {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return { iso, shown: iso.split('-').reverse().join('/') };
}

test.beforeAll(async ({ browser }, testInfo) => {
  testInfo.setTimeout(120_000);
  admin = await newPage(browser, testInfo);
  await loggedInAdmin(admin);
  buyer = await newPage(browser, testInfo);
  const user = await signUpAndVerify(buyer, `Search Buyer ${run}`);
  await assignRole(admin, user, 'Buyer');
  await logInAs(buyer, user.email, 'Welcome');
  await buyer.goto('/vendors/new');
  await buyer.getByLabel('Vendor name').fill(vendorName);
  await buyer.getByLabel('Contact name').fill('Ravi Shah');
  await buyer.getByLabel('Contact email').fill('ravi@lantern.example');
  await chooseRadio(buyer.getByRole('radiogroup', { name: 'Payment terms' }), 'Net');
  await buyer.getByLabel('Net days').fill('30');
  await buyer.getByRole('button', { name: 'Add vendor' }).click();
  await expect(buyer.getByRole('heading', { level: 1, name: vendorName })).toBeVisible();
});

test.afterAll(async () => {
  await Promise.all([buyer, admin].map((page) => page.context().close()));
});

test.describe('[NFR-FE-04] search and filters end to end', () => {
  test('[FR-PO-07] the order editor finds a vendor by a word in the middle of its name', async () => {
    await buyer.goto('/orders/new');
    await buyer.getByRole('combobox', { name: 'Vendor' }).fill('Lantern');
    await buyer.getByRole('option', { name: vendorName, exact: true }).click();
    await buyer.getByLabel('Description, line 1', { exact: true }).fill('Lamp oil');
    await buyer.getByLabel('Quantity, line 1', { exact: true }).fill('2');
    await buyer.getByLabel('Unit price, line 1', { exact: true }).fill('10');
    await buyer.getByRole('button', { name: 'Create order' }).click();
    const heading = buyer.getByRole('heading', { level: 1, name: /^PO-\d{4}-\d{2}-\d{6,}$/ });
    await expect(heading).toBeVisible();
    poNumber = (await heading.textContent()) ?? '';
  });

  test('[FR-PO-01] the orders list finds the order by the last six digits of its PO number', async () => {
    await buyer.goto('/orders');
    await buyer.getByLabel('PO number', { exact: true }).fill(poNumber.slice(-6));
    await expect(buyer).toHaveURL(new RegExp(`poNumber=${poNumber.slice(-6)}`));
    await expect(buyer.getByRole('link', { name: poNumber })).toBeVisible();
  });

  test('[NFR-FE-04] the vendor filter sets vendorId, shows the name, and clears', async () => {
    await buyer.goto('/orders');
    const box = buyer.getByRole('combobox', { name: 'Vendor' });
    await box.fill('Lantern');
    await buyer.getByRole('option', { name: vendorName, exact: true }).click();
    await expect(buyer).toHaveURL(/vendorId=[0-9a-f-]{36}/);
    const rows = buyer.getByRole('table').getByRole('row');
    await expect(rows).toHaveCount(2);
    await expect(buyer.getByRole('link', { name: poNumber })).toBeVisible();
    expect(await axe(buyer), '/orders filtered by vendor').toEqual([]);

    // A link with that vendorId shows the vendor's name in the box.
    const filtered = buyer.url();
    await buyer.goto('/orders');
    await buyer.goto(filtered);
    await expect(box).toHaveValue(vendorName);

    await buyer.getByRole('button', { name: 'Clear vendor' }).click();
    await expect(buyer).not.toHaveURL(/vendorId=/);
    await expect(box).toHaveValue('');
  });

  test('[NFR-FE-04] the created-from date reads dd/mm/yyyy and the URL keeps ISO', async () => {
    const today = indiaToday();
    await buyer.goto('/orders');
    const from = buyer.getByRole('group', { name: 'Created from' });
    await from.getByRole('spinbutton', { name: /^day/ }).click();
    await buyer.keyboard.type(today.shown.replaceAll('/', ''));
    await expect(from).toContainText(today.shown);
    await expect(buyer).toHaveURL(new RegExp(`createdFrom=${today.iso}`));
    await expect(buyer.getByRole('link', { name: poNumber })).toBeVisible();
  });
});
