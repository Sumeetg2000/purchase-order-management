import { createBrowserRouter, type RouteObject } from 'react-router';
import { RequireRole } from '../auth/RequireRole';
import { RedirectSignedIn } from '../auth/RedirectSignedIn';
import { RequireUser } from '../auth/RequireUser';
import { SessionBoundary } from '../auth/SessionBoundary';
import { RouteErrorBoundary } from '../components/RouteErrorBoundary';
import { OrderWriteForbidden } from '../pages/orders/AdminReadOnly';
import { lazyPage } from './lazyPage';
import { Shell } from './Shell';

// Pages load lazily, one chunk each (ADR-0012's per-route budget).

// Defined behind a literal import.meta.env.DEV, so a production build drops the demo
// page's chunk entirely, not just its route (contracts/ui-components.md).
const demoRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '__demo',
        lazy: lazyPage(() => import('../pages/__demo/Demo').then((m) => m.Demo)),
      },
    ]
  : [];

export function buildRoutes({ includeDemo }: { includeDemo: boolean }): RouteObject[] {
  const pages: RouteObject[] = [
    { index: true, lazy: lazyPage(() => import('../pages/Home').then((m) => m.Home)) },
    {
      path: 'admin/users',
      element: <RequireRole operation="listUsers" />,
      children: [
        {
          index: true,
          lazy: lazyPage(() => import('../pages/admin/Users').then((m) => m.Users)),
          errorElement: <RouteErrorBoundary />,
        },
        {
          path: 'access-requests',
          lazy: lazyPage(() =>
            import('../pages/admin/AccessRequests').then((m) => m.AccessRequests),
          ),
          errorElement: <RouteErrorBoundary />,
        },
      ],
    },
    // Vendors: read by every role; added and edited by Buyers (slice 2, ADR-0004).
    {
      path: 'vendors',
      children: [
        {
          index: true,
          lazy: lazyPage(() => import('../pages/vendors/VendorsList').then((m) => m.VendorsList)),
          errorElement: <RouteErrorBoundary />,
        },
        {
          path: ':id',
          lazy: lazyPage(() => import('../pages/vendors/VendorDetail').then((m) => m.VendorDetail)),
          errorElement: <RouteErrorBoundary />,
        },
        {
          // The history's roles are the API operation's (ADR-0004); others get the 403 page.
          element: <RequireRole operation="listVendorHistory" />,
          children: [
            {
              path: ':id/history',
              lazy: lazyPage(() =>
                import('../pages/vendors/VendorHistory').then((m) => m.VendorHistory),
              ),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        {
          element: <RequireRole operation="createVendor" />,
          children: [
            {
              path: 'new',
              lazy: lazyPage(() => import('../pages/vendors/VendorForm').then((m) => m.NewVendor)),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        {
          element: <RequireRole operation="updateVendor" />,
          children: [
            {
              path: ':id/edit',
              lazy: lazyPage(() => import('../pages/vendors/VendorForm').then((m) => m.EditVendor)),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
      ],
    },
    // The outstanding orders report (slice 7): read by every role that reads orders.
    {
      path: 'reports/outstanding',
      element: <RequireRole operation="listOutstandingOrders" />,
      children: [
        {
          index: true,
          lazy: lazyPage(() =>
            import('../pages/reports/OutstandingReport').then((m) => m.OutstandingReport),
          ),
          errorElement: <RouteErrorBoundary />,
        },
        {
          path: 'vendors',
          lazy: lazyPage(() =>
            import('../pages/reports/OutstandingVendors').then((m) => m.OutstandingVendors),
          ),
          errorElement: <RouteErrorBoundary />,
        },
      ],
    },
    // Orders: raised by Buyers, read by those ADR-0004 lets read them (slice 3).
    {
      path: 'orders',
      children: [
        {
          element: <RequireRole operation="listOrders" />,
          children: [
            {
              index: true,
              lazy: lazyPage(() => import('../pages/orders/OrdersList').then((m) => m.OrdersList)),
              errorElement: <RouteErrorBoundary />,
            },
            {
              path: ':id/timeline',
              lazy: lazyPage(() =>
                import('../pages/orders/OrderTimeline').then((m) => m.OrderTimeline),
              ),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        {
          element: <RequireRole operation="createOrder" forbidden={<OrderWriteForbidden />} />,
          children: [
            {
              path: 'new',
              lazy: lazyPage(() => import('../pages/orders/OrderEditor').then((m) => m.NewOrder)),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        {
          element: <RequireRole operation="editOrder" forbidden={<OrderWriteForbidden />} />,
          children: [
            {
              path: ':id/edit',
              lazy: lazyPage(() => import('../pages/orders/OrderEditor').then((m) => m.EditOrder)),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        {
          element: <RequireRole operation="getOrder" />,
          children: [
            {
              path: ':id',
              lazy: lazyPage(() =>
                import('../pages/orders/OrderDetail').then((m) => m.OrderDetail),
              ),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
      ],
    },
    // The approval queue: Approvers only (slice 4, ADR-0004 S1).
    {
      path: 'approvals',
      element: <RequireRole operation="listApprovalQueue" />,
      children: [
        {
          index: true,
          lazy: lazyPage(() =>
            import('../pages/approvals/ApprovalQueue').then((m) => m.ApprovalQueue),
          ),
          errorElement: <RouteErrorBoundary />,
        },
      ],
    },
    ...(includeDemo ? demoRoutes : []),
    {
      path: '*',
      lazy: lazyPage(() => import('../pages/NotFound').then((m) => m.NotFound)),
    },
  ];
  return [
    {
      path: '/',
      element: <SessionBoundary />,
      errorElement: <RouteErrorBoundary />,
      children: [
        // Account pages: no login needed, no app navigation.
        // A logged-in user is sent on from these (ADR-0018); not from an emailed link
        // (verify-email, reset-password, below).
        {
          element: <RedirectSignedIn />,
          children: [
            {
              path: 'login',
              lazy: lazyPage(() => import('../pages/account/Login').then((m) => m.Login)),
              errorElement: <RouteErrorBoundary />,
            },
            {
              path: 'signup',
              lazy: lazyPage(() => import('../pages/account/Signup').then((m) => m.Signup)),
              errorElement: <RouteErrorBoundary />,
            },
            {
              path: 'forgot-password',
              lazy: lazyPage(() =>
                import('../pages/account/ForgotPassword').then((m) => m.ForgotPassword),
              ),
              errorElement: <RouteErrorBoundary />,
            },
          ],
        },
        // Emailed links open whoever is logged in: a reset link works for someone who
        // forgot the password Profile asks for, or on a shared browser.
        {
          path: 'reset-password',
          lazy: lazyPage(() =>
            import('../pages/account/ResetPassword').then((m) => m.ResetPassword),
          ),
          errorElement: <RouteErrorBoundary />,
        },
        {
          path: 'verify-email',
          lazy: lazyPage(() => import('../pages/account/VerifyEmail').then((m) => m.VerifyEmail)),
          errorElement: <RouteErrorBoundary />,
        },
        {
          element: <RequireUser />,
          children: [
            {
              element: <Shell />,
              children: [
                // Every logged-in user, with or without a role (ADR-0018).
                {
                  path: 'profile',
                  lazy: lazyPage(() => import('../pages/profile/Profile').then((m) => m.Profile)),
                  errorElement: <RouteErrorBoundary />,
                },
                // A verified user with no role waits here (ADR-0018).
                {
                  path: 'access-pending',
                  lazy: lazyPage(() =>
                    import('../pages/AccessPending').then((m) => m.AccessPending),
                  ),
                  errorElement: <RouteErrorBoundary />,
                },
                {
                  element: <RequireRole />,
                  // Each page has its own boundary, so a failing page keeps the shell working.
                  children: pages.map((page) => ({
                    ...page,
                    errorElement: <RouteErrorBoundary />,
                  })),
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}

export function createAppRouter() {
  return createBrowserRouter(buildRoutes({ includeDemo: import.meta.env.DEV }));
}
