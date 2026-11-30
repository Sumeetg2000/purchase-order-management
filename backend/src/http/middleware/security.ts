import { AppError } from '@po/contracts';
import type { RequestHandler } from 'express';
import helmet from 'helmet';

/**
 * Security headers for the API's JSON responses (research R18). The API serves no HTML,
 * so its CSP allows nothing; nginx sets the app's own CSP.
 */
export function securityHeaders(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

/**
 * API responses are never cached and never answered 304 (ADR-0007, amended 2026-11-26).
 * An order's ETag is its version, the If-Match token for writes, not a cache validator: a
 * receipt changes an order without changing its version, so honouring If-None-Match would
 * answer a browser's revalidation with 304 and leave it showing the old order. The
 * conditional-read headers are dropped, so Express never answers 304, and every response
 * is no-store (authenticated data has no business in a shared or disk cache either).
 */
export function noStore(): RequestHandler {
  return (req, res, next) => {
    delete req.headers['if-none-match'];
    delete req.headers['if-modified-since'];
    res.set('Cache-Control', 'no-store');
    next();
  };
}

/**
 * Same-origin deployment (ADR-0017): a request whose Origin is not APP_ORIGIN is refused
 * with 403 CSRF_REJECTED before any parsing or handler. No CORS headers are ever sent.
 * Slice 1 adds the CSRF token check here, under the same code.
 */
export function originGuard(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('origin');
    if (origin !== undefined && origin !== appOrigin) {
      // The body stays unread: the error handler closes the connection (research R8).
      next(new AppError('CSRF_REJECTED'));
      return;
    }
    next();
  };
}
