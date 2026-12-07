import { useEffect, useId, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { api } from '../api/app-client';
import { useCan } from '../auth/can';
import { useCurrentUser } from '../auth/current-user';
import { useLogOutHere } from '../auth/log-out-here';
import { useOpenRequestCount } from '../pages/admin/queries';
import { useApprovalCount } from '../pages/approvals/queries';
import { classes } from '../styles/classes';
import controlsCss from '../styles/controls.module.css';
import css from './Shell.module.css';
import { usePublishedHeaderHeight } from './header-height';
import { PROFILE_PATH } from '../pages/profile/profile-path';
import { NavigationMemoryProvider } from './navigation-memory';

const styles = classes(
  css,
  'skip',
  'header',
  'bar',
  'brand',
  'mark',
  'nav',
  'menuButton',
  'menuIcon',
  'badge',
  'account',
  'avatar',
  'userName',
  'main',
);
const controls = classes(controlsCss, 'button', 'small');

/** Up to two initials for the avatar: "Asha Rao" → "AR". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** The layout every page renders in: skip link, header with navigation, and main. */
export function Shell() {
  const user = useCurrentUser().data;
  const logOutHere = useLogOutHere();
  const canListVendors = useCan('listVendors');
  const canListOrders = useCan('listOrders');
  const canListOutstanding = useCan('listOutstandingOrders');
  const canListUsers = useCan('listUsers');
  const canApprove = useCan('listApprovalQueue');

  // The narrow-screen menu is open for the page it was opened on: following a link closes it.
  const location = useLocation();
  const [openAt, setOpenAt] = useState<string | undefined>();
  const menuOpen = openAt === location.key;
  const navId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  usePublishedHeaderHeight(header);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenAt(undefined);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // One logout at a time; the button says so while it runs.
  const [loggingOut, setLoggingOut] = useState(false);
  async function logOut() {
    setLoggingOut(true);
    // Whatever the API answers, this browser is logged out: its cookies are cleared or dead.
    await api.POST('/auth/logout').catch(() => undefined);
    await logOutHere();
  }

  // A new page (not a filter or a list page: the path alone) starts with focus on main,
  // where a screen reader reads on from; ScrollRestoration puts it at the top (ADR-0018).
  const main = useRef<HTMLElement>(null);
  const shownPath = useRef(location.pathname);
  useEffect(() => {
    if (shownPath.current === location.pathname) return;
    shownPath.current = location.pathname;
    main.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  return (
    <>
      <a className={styles.skip} href="#main">
        Skip to main content
      </a>
      <header ref={header} className={styles.header}>
        <div className={styles.bar}>
          <span className={styles.brand}>
            <span className={styles.mark} aria-hidden="true" />
            Purchase Orders
          </span>
          <button
            ref={menuButton}
            type="button"
            className={styles.menuButton}
            aria-expanded={menuOpen}
            aria-controls={navId}
            aria-label="Menu"
            onClick={() => {
              setOpenAt(menuOpen ? undefined : location.key);
            }}
          >
            <span className={styles.menuIcon} aria-hidden="true" />
          </button>
          <nav
            id={navId}
            aria-label="Main"
            className={styles.nav}
            {...(menuOpen ? { 'data-open': '' } : {})}
          >
            <NavLink to="/" end>
              Home
            </NavLink>
            {canListVendors && <NavLink to="/vendors">Vendors</NavLink>}
            {canListOrders && <NavLink to="/orders">Orders</NavLink>}
            {canListOutstanding && <NavLink to="/reports/outstanding">Outstanding</NavLink>}
            {canApprove && <ApprovalsLink />}
            {canListUsers && <UsersLink />}
            <NavLink to={PROFILE_PATH}>Profile</NavLink>
          </nav>
          {user && (
            <div className={styles.account}>
              <span className={styles.avatar} aria-hidden="true">
                {initials(user.name)}
              </span>
              <span className={styles.userName}>{user.name}</span>
              <button
                type="button"
                className={`${controls.button} ${controls.small}`}
                disabled={loggingOut}
                onClick={() => void logOut()}
              >
                {loggingOut ? 'Logging out…' : 'Log out'}
              </button>
            </div>
          )}
        </div>
      </header>
      <main ref={main} id="main" tabIndex={-1} className={styles.main}>
        <NavigationMemoryProvider>
          <Outlet />
        </NavigationMemoryProvider>
      </main>
    </>
  );
}

/** Users, with the open access-request count for admins (ADR-0018). */
function UsersLink() {
  const count = useOpenRequestCount(true).data ?? 0;
  const label =
    count > 0
      ? `Users, ${String(count)} open access ${count === 1 ? 'request' : 'requests'}`
      : undefined;
  return (
    <NavLink to="/admin/users" aria-label={label}>
      Users
      {count > 0 && (
        <span className={styles.badge} aria-hidden="true">
          {count}
        </span>
      )}
    </NavLink>
  );
}

/** Approvals, with how many orders wait for the caller (ADR-0018). */
function ApprovalsLink() {
  const count = useApprovalCount(true).data ?? 0;
  const label =
    count > 0
      ? `Approvals, ${String(count)} ${count === 1 ? 'order' : 'orders'} waiting`
      : undefined;
  return (
    <NavLink to="/approvals" aria-label={label}>
      Approvals
      {count > 0 && (
        <span className={styles.badge} aria-hidden="true">
          {count}
        </span>
      )}
    </NavLink>
  );
}
