import AxeBuilder from '@axe-core/playwright';
import { createAdmin, setPassword } from './support/accounts';
import { expect, test } from './support/test';
import { alertToast } from './support/toasts';
import { settled } from './support/axe';

// Toasts in the production build (ADR-0018): an error toast is an alert that stays until
// dismissed, past the time a success would close itself; at 360px it leaves the page's
// primary action uncovered. The success and conflict toasts are in orders.spec.ts.

/** The success toast's time on screen (TOAST_TIMEOUT_MS), and a margin. */
const PAST_SUCCESS_TIMEOUT_MS = 6000 + 1500;

test.describe('[NFR-FE-05] toasts', () => {
  test('[NFR-FE-05] a wrong password shows an error toast that stays until dismissed', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const admin = createAdmin();
    await setPassword(page, admin);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/login');
    await page.getByLabel('Email').fill(admin.email);
    await page.getByLabel('Password').fill('not the password at all');
    await page.getByRole('button', { name: 'Log in' }).click();
    const toast = alertToast(page, 'Incorrect password.');
    await expect(toast).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forgot your password?' })).toBeVisible();
    await settled(page);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
      ).violations.map((v) => `${v.id}: ${v.help}`),
    ).toEqual([]);

    // At 360px the toast doesn't cover the primary action.
    const login = await page.getByRole('button', { name: 'Log in' }).boundingBox();
    const shown = await toast.locator('xpath=../..').boundingBox();
    expect(login && shown).toBeTruthy();
    if (login && shown) {
      const overlaps =
        login.x < shown.x + shown.width &&
        shown.x < login.x + login.width &&
        login.y < shown.y + shown.height &&
        shown.y < login.y + login.height;
      expect(overlaps, 'the toast covers Log in').toBe(false);
    }

    // The toast must outlast the time a success stays.
    await page.waitForTimeout(PAST_SUCCESS_TIMEOUT_MS);
    await expect(toast).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(toast).toBeHidden();
  });
});
