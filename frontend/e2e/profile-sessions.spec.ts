import type { Browser, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { E2E_PASSWORD, logIn, loggedInAdmin } from './support/accounts';
import { successToast, alertToast } from './support/toasts';

// Spec US4's independent test (FR-036): edit the name, change the password from one
// browser and see the other logged out with the reason, revoke another session.

const NEW_PASSWORD = 'another e2e passphrase';

/** The same user logged in from a second browser. */
async function secondBrowser(browser: Browser, email: string, password = E2E_PASSWORD) {
  const page = await (await browser.newContext()).newPage();
  await logIn(page, email, password);
  return page;
}

function otherSessionRow(page: Page) {
  return page
    .getByRole('table', { name: 'Sessions' })
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: /^Revoke / }) })
    .filter({ hasNotText: 'This device' });
}

test.describe('[FR-ACC-06] profile and sessions', () => {
  test('[FR-USR-01] the name saves with no dialog and shows in the header', async ({ page }) => {
    await loggedInAdmin(page);
    await page.goto('/profile');
    const name = page.getByLabel('Name');
    await name.fill('Renamed E2E Admin');
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(successToast(page)).toHaveText(/^Name saved as /);
    await expect(page.getByRole('banner')).toContainText('Renamed E2E Admin');
    // Top right, below the header: it never covers the menu or the user button.
    const banner = await page.getByRole('banner').boundingBox();
    const toast = await successToast(page).boundingBox();
    expect(banner && toast).toBeTruthy();
    if (banner && toast) {
      expect(toast.y).toBeGreaterThanOrEqual(banner.y + banner.height);
      expect(toast.x + toast.width).toBeGreaterThan((page.viewportSize()?.width ?? 0) / 2);
    }
    await page.reload();
    await expect(page.getByLabel('Name')).toHaveValue('Renamed E2E Admin');
  });

  test('[NFR-FE-09] Save name is disabled until the name differs, and again once undone', async ({
    page,
  }) => {
    await loggedInAdmin(page);
    await page.goto('/profile');
    const name = page.getByLabel('Name');
    const save = page.getByRole('button', { name: 'Save name' });
    await expect(name).not.toHaveValue('');
    const loaded = await name.inputValue();
    await expect(save).toBeDisabled();
    await name.fill(`${loaded} Jr`);
    await expect(save).toBeEnabled();
    await name.fill(loaded);
    await expect(save).toBeDisabled();
  });

  test('[FR-ACC-06] a revoked session is sent to login: "You\'ve been logged out."', async ({
    page,
    browser,
  }) => {
    const admin = await loggedInAdmin(page);
    const other = await secondBrowser(browser, admin.email);
    await page.goto('/profile');
    await otherSessionRow(page)
      .getByRole('button', { name: /^Revoke / })
      .click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke session' }).click();
    await expect(successToast(page)).toHaveText(/^Session on .+ revoked$/);
    await expect(otherSessionRow(page)).toHaveCount(0);

    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
    await expect(alertToast(other, "You've been logged out. Please log in again.")).toBeVisible();
  });

  test('[FR-ACC-04] a password change logs the other browser out with the reason', async ({
    page,
    browser,
  }) => {
    const admin = await loggedInAdmin(page);
    const other = await secondBrowser(browser, admin.email);
    await page.goto('/profile');
    await page.getByLabel('Current password').fill(E2E_PASSWORD);
    await page.getByLabel('New password').fill(NEW_PASSWORD);
    await page.getByLabel('Confirm password').fill(NEW_PASSWORD);
    // No confirmation dialog: the hint under the form says what changing it does.
    await expect(page.getByText('Changing it logs out your other sessions.')).toBeVisible();
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(successToast(page)).toHaveText(
      'Password changed. Your other sessions were logged out',
    );

    await other.reload();
    await expect(
      alertToast(
        other,
        'You were logged out because your password was changed. Please log in again.',
      ),
    ).toBeVisible();
    await logIn(other, admin.email, NEW_PASSWORD);
    // This browser kept its session.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  });

  test('[NFR-SEC-03] log out everywhere ends this browser and the other one', async ({
    page,
    browser,
  }) => {
    const admin = await loggedInAdmin(page);
    const other = await secondBrowser(browser, admin.email);
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Log out everywhere' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Log out everywhere?' });
    await dialog.getByRole('button', { name: 'Log out everywhere' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await other.reload();
    await expect(alertToast(other, "You've been logged out. Please log in again.")).toBeVisible();
  });
});
