import { createContext, useContext, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';

/**
 * Navigation memory for back links (ADR-0018): the last address of each list page, with its
 * filters and page, and the list an order was opened from. It lives in the logged-in layout,
 * so the list pages need not know about it.
 */

export const SECTIONS = ['home', 'orders', 'approvals', 'outstanding', 'vendors'] as const;
export type Section = (typeof SECTIONS)[number];

const BASE: Record<Section, string> = {
  home: '/',
  orders: '/orders',
  approvals: '/approvals',
  outstanding: '/reports/outstanding',
  vendors: '/vendors',
};

const LABEL: Record<Section, string> = {
  home: 'Home',
  orders: 'Orders',
  approvals: 'Approvals',
  outstanding: 'Outstanding',
  vendors: 'Vendors',
};

const ORDER_PAGES = '/orders/';

/** The list page a path is, if it is one. */
function sectionOf(pathname: string): Section | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === BASE.home) return 'home';
  if (path === BASE.orders) return 'orders';
  if (path === BASE.vendors) return 'vendors';
  if (path === BASE.approvals || path.startsWith(`${BASE.approvals}/`)) return 'approvals';
  if (path === BASE.outstanding || path.startsWith(`${BASE.outstanding}/`)) return 'outstanding';
  return undefined;
}

interface Memory {
  /** The address (path and query) this memory was last brought up to date at. */
  at: string | undefined;
  last: Partial<Record<Section, string>>;
  orderOrigin: Section;
}

const INITIAL: Memory = { at: undefined, last: {}, orderOrigin: 'orders' };

function next(memory: Memory, pathname: string, search: string): Memory {
  const at = pathname + search;
  const section = sectionOf(pathname);
  const last = section === undefined ? memory.last : { ...memory.last, [section]: at };
  let { orderOrigin } = memory;
  if (pathname.startsWith(ORDER_PAGES)) {
    const from = memory.at === undefined ? undefined : new URL(memory.at, 'http://x').pathname;
    const fromSection = from === undefined ? undefined : sectionOf(from);
    if (fromSection !== undefined) orderOrigin = fromSection;
    else if (from === undefined || !from.startsWith(ORDER_PAGES)) orderOrigin = 'orders';
  }
  return { at, last, orderOrigin };
}

const MemoryContext = createContext<Memory>(INITIAL);

export function NavigationMemoryProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const [memory, setMemory] = useState(INITIAL);
  // Brought up to date while rendering, so the page sees it on its first render.
  let current = memory;
  if (memory.at !== pathname + search) {
    current = next(memory, pathname, search);
    setMemory(current);
  }
  return <MemoryContext.Provider value={current}>{children}</MemoryContext.Provider>;
}

export interface Back {
  to: string;
  label: string;
}

/** Back to a list page, as the user left it. */
export function useSectionBack(section: Section): Back {
  const { last } = useContext(MemoryContext);
  return { to: last[section] ?? BASE[section], label: LABEL[section] };
}

/** Back from an order to the list it was opened from; Orders by default. */
export function useOrderBack(): Back {
  const memory = useContext(MemoryContext);
  return useSectionBack(memory.orderOrigin);
}
