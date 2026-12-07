import { vi, type Mock } from 'vitest';

/** jsdom has no scrolling: window.scrollTo, as ScrollRestoration calls it, for a test to read. */
export const scrollTo: Mock<(...args: unknown[]) => void> = vi.fn();
