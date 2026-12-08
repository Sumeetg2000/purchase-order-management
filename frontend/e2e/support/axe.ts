import type { Page } from '@playwright/test';

/**
 * Waits for the page's finite animations to finish, so axe checks colours as they settle:
 * a toast caught mid fade-in reads as low contrast (main, 2026-12-07, WebKit and Chromium).
 * Infinite animations (a spinner) are skipped, and a cancelled one counts as finished.
 */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}
