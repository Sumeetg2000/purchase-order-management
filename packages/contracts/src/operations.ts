import { z } from 'zod';
import type { ErrorCode } from './errors.js';
import {
  accessRequestBody,
  accessRequestListQuery,
  adminAccessRequest,
  dismissBody,
  ownAccessRequest,
} from './schemas/access-requests.js';
import {
  adminUserDetail,
  adminUserItem,
  updateUserBody,
  userListQuery,
} from './schemas/admin-users.js';
import {
  changePasswordBody,
  emailBody,
  loginBody,
  resetPasswordBody,
  signupBody,
  verifyEmailBody,
  verifiedEmail,
  verificationDetails,
  tokenBody,
} from './schemas/auth.js';
import { healthSchema, readinessSchema } from './schemas/health.js';
import { idParams, receiptParams } from './schemas/ids.js';
import { me, updateMeBody } from './schemas/me.js';
import { pageOf, pageQuery } from './schemas/pagination.js';
import { sessionItem } from './schemas/sessions.js';
import {
  ORDER_BODY_LIMIT_BYTES,
  ORDER_CANCEL_FORBIDDEN_DETAIL,
  ORDER_DECISION_FORBIDDEN_DETAIL,
  ORDER_WRITE_FORBIDDEN_DETAIL,
} from './orders.js';
import {
  createOrderBody,
  deleteOrderBody,
  editOrderBody,
  order,
  orderListItem,
  orderListQuery,
  orderTimelineItem,
} from './schemas/orders.js';
import {
  approvalPolicy,
  approvalQueueItem,
  approvalQueueQuery,
  decisionReasonBody,
} from './schemas/approvals.js';
import { vendor, vendorBody, vendorHistoryItem, vendorListQuery } from './schemas/vendors.js';
import { ROLE, type UserRole } from './users.js';
import { ORDER_RECEIPT_FORBIDDEN_DETAIL } from './receipts.js';
import {
  receiptDetail,
  receiptPage,
  recordedReceipt,
  recordReceiptBody,
} from './schemas/receipts.js';
import {
  outstandingReportPage,
  outstandingReportQuery,
  outstandingVendorsPage,
  outstandingVendorsQuery,
} from './schemas/reports.js';

/**
 * Who may call an operation (Principle III, deny by default; research R1):
 * - public: anyone
 * - refresh: the holder of a refresh cookie (refresh, logout, logout-all)
 * - user: any logged-in user, with or without a role
 * - no-role: a logged-in user with no role (their own access request)
 * - admin: a logged-in Admin
 * - role: a logged-in user holding one of the operation's `roles` (slice 2, research R1)
 */
export const ACCESS_LEVELS = ['public', 'refresh', 'user', 'no-role', 'admin', 'role'] as const;
export type Access = (typeof ACCESS_LEVELS)[number];

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * The same-origin prefix the browser calls the API under; nginx and the Vite dev proxy
 * strip it, so operation paths don't carry it. A 201's Location includes it.
 */
export const API_PATH_PREFIX = '/api';

/**
 * The request body limit of every operation that doesn't declare its own (ADR-0007). nginx
 * holds a copy, pinned by the backend's nginx-limits test.
 */
export const BODY_LIMIT_BYTES = 1024 * 1024;

export interface OperationRequestSchemas {
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
}

/**
 * One API operation as the contract states it (ADR-0008): the API binds a handler to it,
 * and the OpenAPI document is generated from it. Paths use Express syntax (`/items/:id`).
 */
export interface OperationContract {
  method: HttpMethod;
  path: string;
  operationId: string;
  summary: string;
  access: Access;
  /** The roles that may call it: required, non-empty, exactly when access is role. */
  roles?: readonly UserRole[];
  /** A versioned update: the request must send `If-Match` with the ETag (ADR-0016). */
  ifMatch?: 'required';
  /**
   * The `detail` of a route-level FORBIDDEN, by the refused caller's role, saying why
   * (ADR-0004, 2026-11-12 and 2026-11-17): an Admin can view orders but not change them; a
   * pure Approver can review them but not change them; only Approvers decide.
   */
  forbiddenDetail?: Partial<Record<UserRole, string>>;
  /** A create that must send `Idempotency-Key`, a UUID, so a retry can't duplicate it. */
  idempotencyKey?: 'required';
  /**
   * The largest body it accepts, in bytes, when more than BODY_LIMIT_BYTES (order writes,
   * slice 3 research R8). Read only after authentication, CSRF and the role check.
   */
  bodyLimitBytes?: number;
  /**
   * Its success response sets (or clears) the session cookies (ADR-0017): always, or only
   * sometimes (revoking a session clears them only when it is the caller's own).
   */
  setsCookies?: true | 'sometimes';
  /** Its success response carries the resource's version as `ETag` (ADR-0016). */
  etag?: true;
  request?: OperationRequestSchemas;
  /** Success responses by status. */
  responses: Readonly<Record<number, z.ZodType>>;
  /** Codes this operation returns beyond the ones every operation can return. */
  errors?: readonly ErrorCode[];
  /**
   * False opts out of the codes a database failure answers: liveness never reads the
   * database, and readiness declares its own SERVICE_UNAVAILABLE.
   */
  databaseCodes?: false;
}

/**
 * Why an operation's access and roles disagree, or undefined: access role needs a
 * non-empty roles list, and roles needs access role.
 */
export function accessProblem(operation: OperationContract): string | undefined {
  const hasRoles = (operation.roles?.length ?? 0) > 0;
  if (operation.access === 'role' && !hasRoles) return 'has access role but no roles';
  if (operation.access !== 'role' && operation.roles !== undefined) {
    return `lists roles but has access ${operation.access}`;
  }
  return undefined;
}

/** Every operation of the API. The generator documents exactly these. */
export const OPERATIONS = {
  getHealth: {
    method: 'get',
    path: '/healthz',
    operationId: 'getHealth',
    summary: 'Liveness. The process is up and serving.',
    access: 'public',
    responses: { 200: healthSchema },
    databaseCodes: false,
  },
  getReadiness: {
    method: 'get',
    path: '/readyz',
    operationId: 'getReadiness',
    summary: 'Readiness. The database is reachable and migrations are complete.',
    access: 'public',
    responses: { 200: readinessSchema },
    errors: ['SERVICE_UNAVAILABLE'],
    databaseCodes: false,
  },

  // Slice 1, US1: sessions (ADR-0017, contracts/api.md).
  login: {
    method: 'post',
    path: '/auth/login',
    operationId: 'login',
    summary: 'Log in with email and password; sets the session cookies.',
    access: 'public',
    setsCookies: true,
    request: { body: loginBody },
    responses: { 200: me },
    errors: [
      'ACCOUNT_NOT_FOUND',
      'ACCOUNT_LOCKED',
      'PASSWORD_NOT_SET',
      'INCORRECT_PASSWORD',
      'ACCOUNT_NOT_VERIFIED',
      'ACCOUNT_DEACTIVATED',
      'RATE_LIMITED',
    ],
  },
  refreshSession: {
    method: 'post',
    path: '/auth/refresh',
    operationId: 'refreshSession',
    summary: 'Rotate the refresh token and issue a new access token.',
    access: 'refresh',
    setsCookies: true,
    responses: { 204: z.void() },
    errors: ['SESSION_REVOKED', 'ACCOUNT_DEACTIVATED'],
  },
  logout: {
    method: 'post',
    path: '/auth/logout',
    operationId: 'logout',
    summary: "End this browser's session, whatever its state, and clear its cookies.",
    access: 'refresh',
    setsCookies: true,
    responses: { 204: z.void() },
  },
  logoutAll: {
    method: 'post',
    path: '/auth/logout-all',
    operationId: 'logoutAll',
    summary: "End every one of the user's sessions and clear this browser's cookies.",
    access: 'refresh',
    setsCookies: true,
    responses: { 204: z.void() },
  },
  resetPassword: {
    method: 'post',
    path: '/auth/reset-password',
    operationId: 'resetPassword',
    summary: 'Set a new password from a reset or set-password link.',
    access: 'public',
    request: { body: resetPasswordBody },
    responses: { 204: z.void() },
    errors: [
      'TOKEN_EXPIRED',
      'TOKEN_USED',
      'TOKEN_SUPERSEDED',
      'INVALID_TOKEN',
      'ACCOUNT_DEACTIVATED',
    ],
  },
  getMe: {
    method: 'get',
    path: '/me',
    operationId: 'getMe',
    summary: "The caller's own profile.",
    access: 'user',
    responses: { 200: me },
  },

  // Slice 1, US2: signup, verification and the access request (ADR-0016, ADR-0017).
  signup: {
    method: 'post',
    path: '/auth/signup',
    operationId: 'signup',
    summary: 'Create an unverified account with no role, and email a verification link.',
    access: 'public',
    request: { body: signupBody },
    responses: { 202: z.void() },
    errors: ['SIGNUP_DOMAIN_NOT_ALLOWED', 'EMAIL_IN_USE', 'RATE_LIMITED'],
  },
  verifyEmail: {
    method: 'post',
    path: '/auth/verify-email',
    operationId: 'verifyEmail',
    summary:
      'Choose the password from a verification link, which activates the account; answers its email.',
    access: 'public',
    request: { body: verifyEmailBody },
    responses: { 200: verifiedEmail },
    errors: [
      'TOKEN_EXPIRED',
      'TOKEN_USED',
      'TOKEN_SUPERSEDED',
      'INVALID_TOKEN',
      'ACCOUNT_DEACTIVATED',
      'ACCOUNT_ALREADY_VERIFIED',
    ],
  },
  lookupVerification: {
    method: 'post',
    path: '/auth/verify-email/lookup',
    operationId: 'lookupVerification',
    summary:
      "Answer a verification link's name and email without using it; refuses what verify would.",
    access: 'public',
    request: { body: tokenBody },
    responses: { 200: verificationDetails },
    errors: [
      'TOKEN_EXPIRED',
      'TOKEN_USED',
      'TOKEN_SUPERSEDED',
      'INVALID_TOKEN',
      'ACCOUNT_DEACTIVATED',
      'ACCOUNT_ALREADY_VERIFIED',
    ],
  },
  resendVerification: {
    method: 'post',
    path: '/auth/resend-verification',
    operationId: 'resendVerification',
    summary: 'Email a new verification link; the earlier one stops working.',
    access: 'public',
    request: { body: emailBody },
    responses: { 202: z.void() },
    errors: [
      'ACCOUNT_NOT_FOUND',
      'ACCOUNT_ALREADY_VERIFIED',
      'ACCOUNT_DEACTIVATED',
      'RATE_LIMITED',
    ],
  },
  getOwnAccessRequest: {
    method: 'get',
    path: '/me/access-request',
    operationId: 'getOwnAccessRequest',
    summary: "The caller's latest access request; 404 if they never sent one.",
    access: 'no-role',
    responses: { 200: ownAccessRequest },
    errors: ['NOT_FOUND'],
  },
  sendAccessRequest: {
    method: 'post',
    path: '/me/access-request',
    operationId: 'sendAccessRequest',
    summary: 'Ask for a role: opens a request, or updates the open one.',
    access: 'no-role',
    request: { body: accessRequestBody },
    responses: { 200: ownAccessRequest },
    errors: ['RATE_LIMITED'],
  },

  // Slice 1, US3: user administration and access requests (ADR-0016).
  listUsers: {
    method: 'get',
    path: '/admin/users',
    operationId: 'listUsers',
    summary:
      'Users, filtered by role, status and text anywhere in the name or email (case-insensitive), by name then id.',
    access: 'admin',
    request: { query: userListQuery },
    responses: { 200: pageOf(adminUserItem) },
  },
  getUser: {
    method: 'get',
    path: '/admin/users/:id',
    operationId: 'getUser',
    summary: 'One user, with their version.',
    access: 'admin',
    etag: true,
    request: { params: idParams },
    responses: { 200: adminUserDetail },
    errors: ['NOT_FOUND'],
  },
  updateUser: {
    method: 'patch',
    path: '/admin/users/:id',
    operationId: 'updateUser',
    summary: "Change a user's role set or activation; their sessions end.",
    access: 'admin',
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: updateUserBody },
    responses: { 200: adminUserDetail },
    errors: [
      'NOT_FOUND',
      'SELF_MODIFICATION',
      'ADMIN_NOT_MODIFIABLE',
      'USER_UNVERIFIED',
      'VERSION_CONFLICT',
    ],
  },
  sendUserPasswordReset: {
    method: 'post',
    path: '/admin/users/:id/reset-password',
    operationId: 'sendUserPasswordReset',
    summary: 'Email the user the standard password reset link.',
    access: 'admin',
    request: { params: idParams },
    responses: { 202: z.void() },
    errors: ['NOT_FOUND', 'SELF_MODIFICATION', 'ADMIN_NOT_MODIFIABLE', 'USER_DEACTIVATED'],
  },
  listAccessRequests: {
    method: 'get',
    path: '/admin/access-requests',
    operationId: 'listAccessRequests',
    summary: 'Access requests, optionally by status, newest activity first.',
    access: 'admin',
    request: { query: accessRequestListQuery },
    responses: { 200: pageOf(adminAccessRequest) },
  },
  dismissAccessRequest: {
    method: 'post',
    path: '/admin/access-requests/:id/dismiss',
    operationId: 'dismissAccessRequest',
    summary: 'Dismiss an open access request, with an optional note for the user.',
    access: 'admin',
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: dismissBody },
    responses: { 200: adminAccessRequest },
    errors: ['NOT_FOUND', 'ACCESS_REQUEST_NOT_OPEN', 'VERSION_CONFLICT'],
  },

  // Slice 1, US4: profile, password and sessions (ADR-0016, ADR-0017).
  updateMe: {
    method: 'patch',
    path: '/me',
    operationId: 'updateMe',
    summary: "Change the caller's own name, the only field they can edit.",
    access: 'user',
    request: { body: updateMeBody },
    responses: { 200: me },
  },
  changePassword: {
    method: 'post',
    path: '/auth/change-password',
    operationId: 'changePassword',
    summary: "Change the caller's password; their other sessions end.",
    access: 'user',
    request: { body: changePasswordBody },
    responses: { 204: z.void() },
    errors: ['ACCOUNT_LOCKED', 'RATE_LIMITED'],
  },
  listSessions: {
    method: 'get',
    path: '/auth/sessions',
    operationId: 'listSessions',
    summary: "The caller's active sessions, most recently used first.",
    access: 'user',
    request: { query: pageQuery },
    responses: { 200: pageOf(sessionItem) },
  },
  revokeSession: {
    method: 'delete',
    path: '/auth/sessions/:id',
    operationId: 'revokeSession',
    summary: "End one of the caller's sessions; ending this one clears its cookies.",
    access: 'user',
    setsCookies: 'sometimes',
    request: { params: idParams },
    responses: { 204: z.void() },
    errors: ['NOT_FOUND'],
  },
  forgotPassword: {
    method: 'post',
    path: '/auth/forgot-password',
    operationId: 'forgotPassword',
    summary: 'Email a password reset link; earlier reset links stop working.',
    access: 'public',
    request: { body: emailBody },
    responses: { 202: z.void() },
    errors: ['ACCOUNT_NOT_FOUND', 'ACCOUNT_DEACTIVATED', 'RATE_LIMITED'],
  },

  // Slice 2, US1: the shared vendor list (ADR-0005, specs/003-vendors/contracts/api.md).
  listVendors: {
    method: 'get',
    path: '/vendors',
    operationId: 'listVendors',
    summary:
      'Vendors, active by default, filtered by status and text anywhere in the name (ignoring case and spacing), by name.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { query: vendorListQuery },
    responses: { 200: pageOf(vendor).meta({ id: 'PageOfVendor' }) },
  },
  getVendor: {
    method: 'get',
    path: '/vendors/:id',
    operationId: 'getVendor',
    summary: 'One vendor, active or not, with its version.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    etag: true,
    request: { params: idParams },
    responses: { 200: vendor },
    errors: ['NOT_FOUND'],
  },
  createVendor: {
    method: 'post',
    path: '/vendors',
    operationId: 'createVendor',
    summary: 'Add a vendor; a name another vendor has, ignoring case and spacing, is refused.',
    access: 'role',
    roles: [ROLE.BUYER],
    etag: true,
    request: { body: vendorBody },
    responses: { 201: vendor },
    errors: ['DUPLICATE_VENDOR_NAME'],
  },

  // Slice 2, US2: edit is a full replacement under If-Match (research R7, R8).
  updateVendor: {
    method: 'put',
    path: '/vendors/:id',
    operationId: 'updateVendor',
    summary: "Replace a vendor's details; leaving out the phone clears it.",
    access: 'role',
    roles: [ROLE.BUYER],
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: vendorBody },
    responses: { 200: vendor },
    errors: ['NOT_FOUND', 'VERSION_CONFLICT', 'DUPLICATE_VENDOR_NAME'],
  },
  listVendorHistory: {
    method: 'get',
    path: '/vendors/:id/history',
    operationId: 'listVendorHistory',
    summary: "A vendor's changes, newest first: who, when, and the vendor before and after.",
    access: 'role',
    roles: [ROLE.BUYER, ROLE.ADMIN],
    request: { params: idParams, query: pageQuery },
    responses: { 200: pageOf(vendorHistoryItem).meta({ id: 'PageOfVendorHistoryItem' }) },
    errors: ['NOT_FOUND'],
  },
  deactivateVendor: {
    method: 'post',
    path: '/vendors/:id/deactivate',
    operationId: 'deactivateVendor',
    summary: 'Deactivate an active vendor; no new order can use it until it is reactivated.',
    access: 'role',
    roles: [ROLE.BUYER],
    ifMatch: 'required',
    etag: true,
    request: { params: idParams },
    responses: { 200: vendor },
    errors: ['NOT_FOUND', 'VERSION_CONFLICT', 'INVALID_STATE_TRANSITION'],
  },
  reactivateVendor: {
    method: 'post',
    path: '/vendors/:id/reactivate',
    operationId: 'reactivateVendor',
    summary: 'Reactivate an inactive vendor.',
    access: 'role',
    roles: [ROLE.BUYER],
    ifMatch: 'required',
    etag: true,
    request: { params: idParams },
    responses: { 200: vendor },
    errors: ['NOT_FOUND', 'VERSION_CONFLICT', 'INVALID_STATE_TRANSITION'],
  },

  // Slice 3, US5: find and read orders (research R7, R11).
  listOrders: {
    method: 'get',
    path: '/orders',
    operationId: 'listOrders',
    summary:
      'Orders the caller may read, newest first (by PO number with a PO-number search), filtered by status, vendor, text anywhere in the PO number and created date.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { query: orderListQuery },
    responses: { 200: pageOf(orderListItem).meta({ id: 'PageOfOrderListItem' }) },
  },
  listOrderTimeline: {
    method: 'get',
    path: '/orders/:id/timeline',
    operationId: 'listOrderTimeline',
    summary: "An order's audit entries, newest first: its owner and Admins read it.",
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { params: idParams, query: pageQuery },
    responses: { 200: pageOf(orderTimelineItem).meta({ id: 'PageOfOrderTimelineItem' }) },
    errors: ['NOT_FOUND'],
  },

  // Slice 3, US1: raise a draft and read it (specs/004-draft-orders/contracts/api.md).
  getOrder: {
    method: 'get',
    path: '/orders/:id',
    operationId: 'getOrder',
    summary: 'One order the caller may read, with its lines in display order and its version.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    etag: true,
    request: { params: idParams },
    responses: { 200: order },
    errors: ['NOT_FOUND'],
  },
  createOrder: {
    method: 'post',
    path: '/orders',
    operationId: 'createOrder',
    summary:
      'Raise a draft order against an active vendor; the PO number, line totals and total are derived.',
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_WRITE_FORBIDDEN_DETAIL,
    idempotencyKey: 'required',
    bodyLimitBytes: ORDER_BODY_LIMIT_BYTES,
    etag: true,
    request: { body: createOrderBody },
    responses: { 201: order },
    errors: ['VENDOR_INACTIVE', 'IDEMPOTENCY_KEY_REUSED'],
  },

  // Slice 3, US3: edit a draft, the full intended line set under If-Match (research R6).
  editOrder: {
    method: 'patch',
    path: '/orders/:id',
    operationId: 'editOrder',
    summary:
      "Replace a draft's vendor and lines: lines with an id are updated, without one added, left out removed.",
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_WRITE_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    bodyLimitBytes: ORDER_BODY_LIMIT_BYTES,
    etag: true,
    request: { params: idParams, body: editOrderBody },
    responses: { 200: order },
    errors: [
      'NOT_FOUND',
      'NOT_ORDER_OWNER',
      'ORDER_PENDING_APPROVAL',
      'ORDER_LOCKED',
      'VERSION_CONFLICT',
      'VENDOR_INACTIVE',
    ],
  },

  // Slice 3, US4: delete a draft, with an optional reason (no body is no reason).
  deleteOrder: {
    method: 'delete',
    path: '/orders/:id',
    operationId: 'deleteOrder',
    summary:
      'Delete a draft with its current version and an optional reason; its audit record stays.',
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_WRITE_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    request: { params: idParams, body: deleteOrderBody },
    responses: { 204: z.void() },
    errors: [
      'NOT_FOUND',
      'NOT_ORDER_OWNER',
      'ORDER_PENDING_APPROVAL',
      'ORDER_LOCKED',
      'VERSION_CONFLICT',
    ],
  },

  // Slice 4, US1: submit a draft; the total routes it (specs/005-submit-approve).
  submitOrder: {
    method: 'post',
    path: '/orders/:id/submit',
    operationId: 'submitOrder',
    summary:
      'Submit a draft with its current version: at or below the lowest tier it is approved by the system, above it waits for approval.',
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_WRITE_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    etag: true,
    request: { params: idParams },
    responses: { 200: order },
    errors: [
      'NOT_FOUND',
      'NOT_ORDER_OWNER',
      'INVALID_STATE_TRANSITION',
      'VERSION_CONFLICT',
      'VENDOR_INACTIVE',
    ],
  },
  getApprovalPolicy: {
    method: 'get',
    path: '/approval-policy',
    operationId: 'getApprovalPolicy',
    summary: "The current approval policy's version and tiers; changed only by the operator CLI.",
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    responses: { 200: approvalPolicy },
    errors: [],
  },

  // Slice 4, US3: approve the current step; the approval queue (specs/005-submit-approve).
  approveOrder: {
    method: 'post',
    path: '/orders/:id/approve',
    operationId: 'approveOrder',
    summary:
      "Approve the current step of a pending order you don't own, with its current version; the last step approves the order.",
    access: 'role',
    roles: [ROLE.APPROVER],
    forbiddenDetail: ORDER_DECISION_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    etag: true,
    request: { params: idParams },
    responses: { 200: order },
    errors: [
      'ACCOUNT_DEACTIVATED',
      'NOT_FOUND',
      'SELF_APPROVAL',
      'INVALID_STATE_TRANSITION',
      'VERSION_CONFLICT',
      'VENDOR_INACTIVE',
      'ORDER_OWNER_INACTIVE',
    ],
  },
  listApprovalQueue: {
    method: 'get',
    path: '/approvals',
    operationId: 'listApprovalQueue',
    summary:
      'Pending orders the caller may approve (never their own), oldest submission first (by PO number, newest first, with a search for text anywhere in the PO number); its total is the pending-approvals count.',
    access: 'role',
    roles: [ROLE.APPROVER],
    request: { query: approvalQueueQuery },
    responses: { 200: pageOf(approvalQueueItem).meta({ id: 'PageOfApprovalQueueItem' }) },
    errors: [],
  },

  // Slice 4, US4 and US5: reject the current step; withdraw a pending order.
  rejectOrder: {
    method: 'post',
    path: '/orders/:id/reject',
    operationId: 'rejectOrder',
    summary:
      "Reject a pending order you don't own, with a reason and its current version; rejection is final.",
    access: 'role',
    roles: [ROLE.APPROVER],
    forbiddenDetail: ORDER_DECISION_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: decisionReasonBody },
    responses: { 200: order },
    errors: [
      'ACCOUNT_DEACTIVATED',
      'NOT_FOUND',
      'SELF_APPROVAL',
      'INVALID_STATE_TRANSITION',
      'VERSION_CONFLICT',
    ],
  },
  cancelOrder: {
    method: 'post',
    path: '/orders/:id/cancel',
    operationId: 'cancelOrder',
    summary:
      "Cancel an approved order you don't own, with a reason and its current version; cancelling is final.",
    access: 'role',
    roles: [ROLE.APPROVER],
    forbiddenDetail: ORDER_CANCEL_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: decisionReasonBody },
    responses: { 200: order },
    errors: [
      'ACCOUNT_DEACTIVATED',
      'NOT_FOUND',
      'SELF_APPROVAL',
      'INVALID_STATE_TRANSITION',
      'VERSION_CONFLICT',
      'ORDER_FULLY_RECEIVED',
    ],
  },
  withdrawOrder: {
    method: 'post',
    path: '/orders/:id/withdraw',
    operationId: 'withdrawOrder',
    summary:
      'Take your pending order back to draft, with a reason and its current version; approval starts again when you resubmit.',
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_WRITE_FORBIDDEN_DETAIL,
    ifMatch: 'required',
    etag: true,
    request: { params: idParams, body: decisionReasonBody },
    responses: { 200: order },
    errors: ['NOT_FOUND', 'NOT_ORDER_OWNER', 'INVALID_STATE_TRANSITION', 'VERSION_CONFLICT'],
  },

  // Slice 6, US1: record a receipt and read the receipts (specs/007-goods-receipt/contracts/api.md).
  recordReceipt: {
    method: 'post',
    path: '/orders/:id/receipts',
    operationId: 'recordReceipt',
    summary:
      'Record goods received on your approved order: one receipt, with a quantity for each line delivered; all or nothing.',
    access: 'role',
    roles: [ROLE.BUYER],
    forbiddenDetail: ORDER_RECEIPT_FORBIDDEN_DETAIL,
    idempotencyKey: 'required',
    request: { params: idParams, body: recordReceiptBody },
    responses: { 201: recordedReceipt },
    errors: [
      'ACCOUNT_DEACTIVATED',
      'NOT_FOUND',
      'NOT_ORDER_OWNER',
      'IDEMPOTENCY_KEY_REUSED',
      'ORDER_NOT_RECEIVABLE',
      'RECEIPT_EXCEEDS_OUTSTANDING',
    ],
  },
  listOrderReceipts: {
    method: 'get',
    path: '/orders/:id/receipts',
    operationId: 'listOrderReceipts',
    summary:
      "An order's receipts, newest recorded first, each with its line count: whoever can read the order.",
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { params: idParams, query: pageQuery },
    responses: { 200: receiptPage },
    errors: ['NOT_FOUND'],
  },
  getOrderReceipt: {
    method: 'get',
    path: '/orders/:id/receipts/:receiptId',
    operationId: 'getOrderReceipt',
    summary:
      'One receipt of an order, with its lines in position order: whoever can read the order.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { params: receiptParams },
    responses: { 200: receiptDetail },
    errors: ['NOT_FOUND'],
  },
  listOutstandingOrders: {
    method: 'get',
    path: '/reports/outstanding',
    operationId: 'listOutstandingOrders',
    summary:
      'Approved orders with something still to receive, oldest approval first, filtered by vendor and age band; a Buyer sees their own, an Approver or Admin all. Ages are whole India days to asOf.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { query: outstandingReportQuery },
    responses: { 200: outstandingReportPage },
  },
  listOutstandingVendors: {
    method: 'get',
    path: '/reports/outstanding/vendors',
    operationId: 'listOutstandingVendors',
    summary:
      'Per vendor with anything outstanding: its outstanding orders, the count per age band and the oldest approval, oldest first; scoped like the report.',
    access: 'role',
    roles: [ROLE.BUYER, ROLE.APPROVER, ROLE.ADMIN],
    request: { query: outstandingVendorsQuery },
    responses: { 200: outstandingVendorsPage },
  },
} as const satisfies Record<string, OperationContract>;
