import { useLayoutEffect, type RefObject } from 'react';

/**
 * The CSS custom property holding the app header's height, set on the root element while
 * the shell is shown, so the toast stack sits below the header (ADR-0018). Unset on the
 * account pages, which have no header.
 */
export const HEADER_HEIGHT_PROPERTY = '--app-header-height';

/** Publishes the element's height as HEADER_HEIGHT_PROPERTY, kept current as it resizes. */
export function usePublishedHeaderHeight(header: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const root = document.documentElement;
    const publish = () => {
      root.style.setProperty(HEADER_HEIGHT_PROPERTY, `${String(element.offsetHeight)}px`);
    };
    publish();
    // The header grows on narrow screens and while the menu is open.
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(HEADER_HEIGHT_PROPERTY);
    };
  }, [header]);
}
