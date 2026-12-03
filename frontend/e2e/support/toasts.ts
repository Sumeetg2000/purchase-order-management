import type { Page } from '@playwright/test';

// The toasts (ADR-0018): a success in the polite Notifications region; an error or
// warning as an alert.

/** The success toast's live region. */
export const successToast = (page: Page) => page.getByRole('status', { name: 'Notifications' });

/** The error or warning toast saying `text`. */
export const alertToast = (page: Page, text: string | RegExp) =>
  page.getByRole('alert').filter({ hasText: text });
