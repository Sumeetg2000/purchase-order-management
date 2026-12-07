import AxeBuilder from '@axe-core/playwright';
import { recordCspViolations } from './support/csp';
import { expect, test } from './support/shared-admin';
import { SECURITY_HEADERS } from '../../deploy/security-headers.mjs';
import { settled } from './support/axe';

// The production shell, served by nginx from the compose stack. Its pages need a login
// (slice 1): the tests share one logged-in admin per worker (support/shared-admin.ts).

const SHELL_PAGES = ['/', '/no/such/page'];

test.describe('[NFR-FE-07] app shell', () => {
  test('[NFR-FE-07] the home page renders in the shell, and navigation reaches not-found and back', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to the home page' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('[NFR-FE-07] the development demo route is not in the production build', async ({
    page,
  }) => {
    await page.goto('/__demo');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });
});

test.describe('[NFR-FE-05] the navigation menu on narrow screens', () => {
  test('[NFR-FE-05] at 360px the navigation sits behind Menu; at 1280px it shows and Menu does not', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menu' });
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(menu).toBeVisible();
    await expect(nav).toBeHidden();
    // The bar fits: the page doesn't scroll sideways.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await menu.click();
    // Every item fits: the last one is in view, not cut off.
    await expect(nav.getByRole('link', { name: 'Profile' })).toBeInViewport();
    await settled(page);
    expect(await new AxeBuilder({ page }).analyze().then((r) => r.violations)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await nav.getByRole('link', { name: 'Profile' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(nav).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(menu).toBeHidden();
    await expect(nav.getByRole('link', { name: 'Profile' })).toBeVisible();
  });
});

test.describe('[NFR-FE-05] accessibility and content security', () => {
  for (const path of SHELL_PAGES) {
    test(`[NFR-FE-05] ${path} has no axe violations (WCAG 2.1 AA)`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await settled(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }

  test('[NFR-FE-05] pages and assets carry the exact production CSP and security headers', async ({
    request,
  }) => {
    const html = await request.get('/');
    const asset = /<script[^>]+src="([^"]+)"/.exec(await html.text())?.[1];
    expect(asset, 'the page loads a script file').toBeDefined();
    for (const response of [html, await request.get(asset ?? '')]) {
      expect(response.status()).toBe(200);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect(response.headers()[name.toLowerCase()], name).toBe(value);
      }
    }
  });

  test('[NFR-FE-05] the HTML has no inline script and runs with no CSP violation', async ({
    page,
  }) => {
    const violations = await recordCspViolations(page);
    const response = await page.goto('/');
    const body = (await response?.text()) ?? '';
    const scripts = [...body.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.filter((tag) => !/\bsrc=/.test(tag))).toEqual([]);
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    expect(await violations(), '/').toEqual([]);
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    expect(await violations(), '/no/such/page').toEqual([]);
  });
});
