import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { clearEndedSession } from '../../src/auth/session-events';
import { preloadPages } from './preload-pages';
import { scrollTo } from './scroll';

// Testing Library's automatic cleanup needs test globals, which this suite doesn't enable.
// The reason a session ended is kept per tab (session-events.ts); each test is a new tab.
afterEach(() => {
  cleanup();
  clearEndedSession();
});

// jsdom has no scrolling: ScrollRestoration's scrollTo is a spy a test can read.
window.scrollTo = scrollTo;

// Before any test: every lazy page loaded, so no test waits on a page's first import.
await preloadPages();
