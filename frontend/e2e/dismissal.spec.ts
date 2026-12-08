import { expect, test } from './support/test';
import { adminPage, askForAccess, signUpAndVerify } from './support/signup';
import { successToast } from './support/toasts';

// An admin dismisses an access request with a note, and the user reads it (FR-036).

test('[FR-ADM-06] a dismissed request shows the admin note to the user, who can ask again', async ({
  page,
  browser,
}) => {
  const user = await signUpAndVerify(page, `Waiting User ${String(Date.now())}`);
  // Choosing the password logged them in; with no role they wait on Access pending.
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Access pending' })).toBeVisible();
  await askForAccess(page, 'I joined the buying team.');

  const admin = await adminPage(browser);
  await admin.goto('/admin/users/access-requests?status=OPEN');
  await admin.getByRole('button', { name: `Dismiss request from ${user.name}` }).click();
  const dialog = admin.getByRole('alertdialog', { name: `Dismiss the request from ${user.name}?` });
  await dialog.getByLabel(`Note for ${user.name} (optional)`).fill('Ask your manager to confirm.');
  await dialog.getByRole('button', { name: 'Dismiss request' }).click();
  await expect(successToast(admin)).toHaveText(`Access request from ${user.name} dismissed`);

  await page.reload();
  await expect(page.getByText('Your request was dismissed.')).toBeVisible();
  await expect(page.getByText('Ask your manager to confirm.')).toBeVisible();
  await askForAccess(page, 'My manager has confirmed.');
});
