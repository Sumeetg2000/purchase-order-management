import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_LEVELS,
  BODY_LIMIT_BYTES,
  createOrderBody,
  ERROR_CODES,
  MONEY_PATTERN,
  order,
  ORDER_BODY_LIMIT_BYTES,
  UNIT_PRICE_INPUT_PATTERN,
  FIELD_CODES,
  OPERATIONS,
  type OperationContract,
} from '../src/index.js';
import { z } from 'zod';
import {
  buildOpenApiDocument,
  generateOpenApiDocument,
  serializeOpenApiDocument,
} from '../src/openapi.js';

type Json = Record<string, unknown>;
const COMMITTED = new URL('../openapi/openapi.json', import.meta.url);

function at(doc: unknown, ...path: string[]): Json {
  let node = doc;
  for (const key of path) node = (node as Json | undefined)?.[key];
  if (typeof node !== 'object' || node === null) throw new Error(`no ${path.join('.')}`);
  return node as Json;
}

describe('[NFR-API-01] generated OpenAPI document', () => {
  const doc = generateOpenApiDocument() as unknown as Json;

  it('[NFR-API-01] is OpenAPI 3.1 served under the same /api prefix as the web client', () => {
    expect(doc['openapi']).toBe('3.1.0');
    expect(doc['servers']).toEqual([expect.objectContaining({ url: '/api' })]);
  });

  it('[NFR-API-01] documents exactly the operations served so far', () => {
    expect(at(doc, 'paths', '/healthz', 'get')['operationId']).toBe('getHealth');
    expect(at(doc, 'paths', '/readyz', 'get')['operationId']).toBe('getReadiness');
    const operations = Object.entries(at(doc, 'paths')).flatMap(([path, methods]) =>
      Object.entries(methods as Json).map(
        ([method, op]) => `${(op as Json)['operationId'] as string} ${method} ${path}`,
      ),
    );
    expect(operations.sort()).toEqual(
      [
        'getHealth get /healthz',
        'getReadiness get /readyz',
        'getMe get /me',
        'login post /auth/login',
        'logout post /auth/logout',
        'logoutAll post /auth/logout-all',
        'refreshSession post /auth/refresh',
        'resetPassword post /auth/reset-password',
        'signup post /auth/signup',
        'verifyEmail post /auth/verify-email',
        'lookupVerification post /auth/verify-email/lookup',
        'resendVerification post /auth/resend-verification',
        'getOwnAccessRequest get /me/access-request',
        'sendAccessRequest post /me/access-request',
        'listUsers get /admin/users',
        'getUser get /admin/users/{id}',
        'updateUser patch /admin/users/{id}',
        'sendUserPasswordReset post /admin/users/{id}/reset-password',
        'listAccessRequests get /admin/access-requests',
        'dismissAccessRequest post /admin/access-requests/{id}/dismiss',
        'updateMe patch /me',
        'changePassword post /auth/change-password',
        'listSessions get /auth/sessions',
        'revokeSession delete /auth/sessions/{id}',
        'forgotPassword post /auth/forgot-password',
        'listVendors get /vendors',
        'getVendor get /vendors/{id}',
        'createVendor post /vendors',
        'updateVendor put /vendors/{id}',
        'listVendorHistory get /vendors/{id}/history',
        'deactivateVendor post /vendors/{id}/deactivate',
        'listOrders get /orders',
        'listOrderTimeline get /orders/{id}/timeline',
        'getOrder get /orders/{id}',
        'createOrder post /orders',
        'editOrder patch /orders/{id}',
        'deleteOrder delete /orders/{id}',
        'submitOrder post /orders/{id}/submit',
        'getApprovalPolicy get /approval-policy',
        'approveOrder post /orders/{id}/approve',
        'listApprovalQueue get /approvals',
        'rejectOrder post /orders/{id}/reject',
        'cancelOrder post /orders/{id}/cancel',
        'withdrawOrder post /orders/{id}/withdraw',
        'recordReceipt post /orders/{id}/receipts',
        'listOrderReceipts get /orders/{id}/receipts',
        'getOrderReceipt get /orders/{id}/receipts/{receiptId}',
        'listOutstandingOrders get /reports/outstanding',
        'listOutstandingVendors get /reports/outstanding/vendors',
        'reactivateVendor post /vendors/{id}/reactivate',
      ].sort(),
    );
  });

  it('[NFR-SEC-01] documents Set-Cookie on the responses that set the session cookies', () => {
    for (const [path, status] of [
      ['/auth/login', '200'],
      ['/auth/refresh', '204'],
      ['/auth/logout', '204'],
      ['/auth/logout-all', '204'],
    ] as const) {
      expect(at(doc, 'paths', path, 'post', 'responses', status, 'headers'), path).toHaveProperty(
        'Set-Cookie',
      );
    }
    // Revoking a session clears cookies only when it is the caller's own: optional.
    const revoke = at(doc, 'paths', '/auth/sessions/{id}', 'delete', 'responses', '204', 'headers');
    expect(revoke).toHaveProperty('Set-Cookie');
    expect((revoke['Set-Cookie'] as Json)['required']).not.toBe(true);
    expect(
      (
        at(doc, 'paths', '/auth/login', 'post', 'responses', '200', 'headers')['Set-Cookie'] as Json
      )['required'],
    ).toBe(true);
    expect(at(doc, 'paths', '/me', 'get', 'responses', '200', 'headers')).not.toHaveProperty(
      'Set-Cookie',
    );
  });

  it('[FR-ADM-02] documents ETag on the reads and updates of a versioned user', () => {
    for (const method of ['get', 'patch'] as const) {
      const headers = at(doc, 'paths', '/admin/users/{id}', method, 'responses', '200', 'headers');
      expect(headers, method).toHaveProperty('ETag');
      expect(headers, method).toHaveProperty('X-Request-Id');
    }
    expect(
      at(doc, 'paths', '/admin/users', 'get', 'responses', '200', 'headers'),
    ).not.toHaveProperty('ETag');
  });

  it('[NFR-API-01] a 202 with no body documents no content', () => {
    const accepted = at(doc, 'paths', '/auth/signup', 'post', 'responses', '202');
    expect(accepted['content']).toBeUndefined();
  });

  it('[NFR-SEC-05] documents Retry-After on 423 and 429 responses', () => {
    const responses = at(doc, 'paths', '/auth/login', 'post', 'responses');
    for (const status of ['423', '429']) {
      expect(at(responses, status, 'headers'), status).toHaveProperty('Retry-After');
    }
    expect(at(responses, '401', 'headers')).not.toHaveProperty('Retry-After');
  });

  it('[NFR-API-01] declares each operation access level', () => {
    expect(at(doc, 'paths', '/healthz', 'get')['x-access']).toBe('public');
    expect(at(doc, 'paths', '/readyz', 'get')['x-access']).toBe('public');
  });

  it('[FR-ACT-01] a role-level operation declares its roles, and answers NO_ROLE_ASSIGNED and FORBIDDEN', () => {
    const built = buildOpenApiDocument([
      {
        method: 'post',
        path: '/items',
        operationId: 'createItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        request: { body: z.strictObject({}) },
        responses: { 201: z.strictObject({}) },
      },
      {
        method: 'get',
        path: '/items',
        operationId: 'listItems',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER', 'APPROVER', 'ADMIN'],
        responses: { 200: z.strictObject({}) },
      },
    ]) as unknown as Json;
    const create = at(built, 'paths', '/items', 'post');
    expect(create['x-access']).toBe('role');
    expect(create['x-roles']).toEqual(['BUYER']);
    expect(create['security']).toEqual([{ accessCookie: [], csrfHeader: [] }]);
    expect(at(built, 'paths', '/items', 'get')['x-roles']).toEqual(['BUYER', 'APPROVER', 'ADMIN']);
    expect(at(create, 'responses', '403')['x-error-codes']).toEqual(
      expect.arrayContaining(['CSRF_REJECTED', 'NO_ROLE_ASSIGNED', 'FORBIDDEN']),
    );
    expect(at(create, 'responses', '401')['x-error-codes']).toEqual(
      expect.arrayContaining(['UNAUTHENTICATED', 'SESSION_REVOKED']),
    );
    expect(at(doc, 'paths', '/healthz', 'get')).not.toHaveProperty('x-roles');
  });

  it('[FR-ACT-01] access role needs a non-empty roles list, and roles needs access role', () => {
    for (const operation of Object.values(OPERATIONS) as OperationContract[]) {
      expect((operation.roles?.length ?? 0) > 0, operation.operationId).toBe(
        operation.access === 'role',
      );
    }
    const base = {
      method: 'get',
      path: '/items',
      operationId: 'listItems',
      summary: 'test only',
      responses: { 200: z.strictObject({}) },
    } as const;
    const malformed = [
      { ...base, access: 'role' },
      { ...base, access: 'role', roles: [] },
      { ...base, access: 'admin', roles: ['ADMIN'] },
    ] as unknown as OperationContract[];
    for (const operation of malformed) {
      expect(() => buildOpenApiDocument([operation]), JSON.stringify(operation)).toThrow(TypeError);
    }
  });

  it('[FR-VEN-01] documents existingVendor on the Problem schema and on the responses that can carry it', () => {
    const member = at(doc, 'components', 'schemas', 'Problem', 'properties', 'existingVendor');
    expect(at(member, 'properties', 'id')).toMatchObject({ type: 'string', format: 'uuid' });
    expect(at(member, 'properties', 'name')).toMatchObject({ type: 'string' });
    expect(member['required']).toEqual(['id', 'name']);
    expect(member['additionalProperties']).toBe(false);
    expect(String(member['description'])).toContain('DUPLICATE_VENDOR_NAME');

    const operation = (operationId: string, errors: OperationContract['errors']) =>
      ({
        method: 'post',
        path: `/${operationId}`,
        operationId,
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        request: { body: z.strictObject({}) },
        responses: { 200: z.strictObject({}) },
        errors,
      }) as OperationContract;
    const built = buildOpenApiDocument([
      operation('rename', ['VERSION_CONFLICT', 'DUPLICATE_VENDOR_NAME']),
      operation('deactivate', ['VERSION_CONFLICT', 'INVALID_STATE_TRANSITION']),
    ]) as unknown as Json;
    const conflict = at(built, 'paths', '/rename', 'post', 'responses', '409');
    expect(conflict['x-error-codes']).toEqual(['VERSION_CONFLICT', 'DUPLICATE_VENDOR_NAME']);
    expect(conflict['x-problem-members']).toEqual({ DUPLICATE_VENDOR_NAME: ['existingVendor'] });
    const other = at(built, 'paths', '/deactivate', 'post', 'responses', '409');
    expect(other).not.toHaveProperty('x-problem-members');
  });

  it('[FR-VEN-01] documents Location on a 201, with ETag when the operation is versioned', () => {
    const built = buildOpenApiDocument([
      {
        method: 'post',
        path: '/items',
        operationId: 'createItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        etag: true,
        request: { body: z.strictObject({}) },
        responses: { 201: z.strictObject({}) },
      },
      {
        method: 'get',
        path: '/items/:id',
        operationId: 'getItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        etag: true,
        responses: { 200: z.strictObject({}) },
      },
    ]) as unknown as Json;
    const created = at(built, 'paths', '/items', 'post', 'responses', '201', 'headers');
    expect(Object.keys(created).sort()).toEqual(['ETag', 'Location', 'X-Request-Id']);
    const read = at(built, 'paths', '/items/{id}', 'get', 'responses', '200', 'headers');
    expect(Object.keys(read).sort()).toEqual(['ETag', 'X-Request-Id']);
  });

  it('[NFR-API-01] has a Problem schema whose code is an extensible ErrorCode enum equal to the registry', () => {
    const schemas = at(doc, 'components', 'schemas');
    // Codes grow every slice and clients fall back on unknown ones, so the enums are
    // published as x-extensible-enum: a new code is not a breaking change (ADR-0008).
    expect(at(schemas, 'ErrorCode')['x-extensible-enum']).toEqual([...ERROR_CODES]);
    expect(at(schemas, 'ErrorCode')).not.toHaveProperty('enum');
    expect(at(schemas, 'FieldError', 'properties', 'code')['x-extensible-enum']).toEqual([
      ...FIELD_CODES,
    ]);
    expect(at(schemas, 'FieldError', 'properties', 'code')).not.toHaveProperty('enum');
    expect(at(schemas, 'Problem', 'properties', 'code')).toEqual({
      $ref: '#/components/schemas/ErrorCode',
    });
    expect(at(schemas, 'Problem')['required']).toEqual(
      expect.arrayContaining(['type', 'title', 'status', 'code', 'correlationId']),
    );
  });

  it('[NFR-API-01] every operation answers errors with the Problem response, and lists its own codes', () => {
    for (const path of ['/healthz', '/readyz']) {
      const responses = at(doc, 'paths', path, 'get', 'responses');
      expect(responses['default'], path).toEqual({ $ref: '#/components/responses/Problem' });
    }
    const notReady = at(doc, 'paths', '/readyz', 'get', 'responses', '503');
    expect(notReady['x-error-codes']).toEqual(['SERVICE_UNAVAILABLE']);
    expect(at(notReady, 'content', 'application/problem+json', 'schema')).toEqual({
      $ref: '#/components/schemas/Problem',
    });
  });

  it('[NFR-API-01] every database-backed operation declares the 503 codes a database failure answers', () => {
    // Liveness never reaches the database; readiness reports its own SERVICE_UNAVAILABLE.
    const noDatabase = new Set(['getHealth', 'getReadiness']);
    for (const operation of Object.values(OPERATIONS) as OperationContract[]) {
      if (noDatabase.has(operation.operationId)) continue;
      const method = operation.method;
      const path = operation.path.replace(/:(\w+)/g, '{$1}');
      const unavailable = at(doc, 'paths', path, method, 'responses', '503');
      expect(unavailable['x-error-codes'], operation.operationId).toEqual([
        'SERVICE_UNAVAILABLE',
        'CONCURRENCY_RETRY_EXHAUSTED',
      ]);
    }
    expect(at(doc, 'paths', '/healthz', 'get', 'responses')).not.toHaveProperty('503');
  });

  it('[NFR-API-01] declares the X-Request-Id header on success and error responses', () => {
    const header = { $ref: '#/components/headers/XRequestId' };
    expect(at(doc, 'paths', '/healthz', 'get', 'responses', '200', 'headers')).toEqual({
      'X-Request-Id': header,
    });
    expect(at(doc, 'components', 'responses', 'Problem', 'headers')).toEqual({
      'X-Request-Id': header,
    });
    expect(at(doc, 'components', 'headers', 'XRequestId', 'schema')).toEqual({
      type: 'string',
      pattern: '^[A-Za-z0-9._-]{8,36}$',
    });
  });

  it('[NFR-API-01] generation is deterministic and matches the committed document', () => {
    expect(serializeOpenApiDocument()).toBe(serializeOpenApiDocument());
    expect(readFileSync(COMMITTED, 'utf8')).toBe(serializeOpenApiDocument());
  });

  it('[NFR-SEC-01] each access level lists the cookies and CSRF header it requires', () => {
    const op = (method: 'get' | 'post', access: (typeof ACCESS_LEVELS)[number]) =>
      ({
        method,
        path: `/${access}/${method}`,
        operationId: `${access}${method}`.replace('-', ''),
        summary: 'test only',
        access,
        ...(access === 'role' ? { roles: ['BUYER'] } : {}),
        responses: { 204: z.void() },
      }) as OperationContract;
    const built = buildOpenApiDocument(
      ACCESS_LEVELS.flatMap((access) => [op('get', access), op('post', access)]),
    ) as unknown as Json;
    const security = (access: string, method: string) =>
      at(built, 'paths', `/${access}/${method}`, method)['security'];

    expect(security('public', 'get')).toBeUndefined();
    expect(security('public', 'post')).toBeUndefined();
    expect(security('refresh', 'post')).toEqual([{ refreshCookie: [], csrfHeader: [] }]);
    for (const access of ['user', 'no-role', 'admin', 'role']) {
      expect(security(access, 'get')).toEqual([{ accessCookie: [] }]);
      expect(security(access, 'post')).toEqual([{ accessCookie: [], csrfHeader: [] }]);
    }
    expect(at(built, 'components', 'securitySchemes')).toEqual({
      accessCookie: { type: 'apiKey', in: 'cookie', name: 'po_access' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'po_refresh' },
      csrfHeader: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    });
  });

  it('[FR-ADM-02] an operation flagged ifMatch documents a required If-Match header', () => {
    const built = buildOpenApiDocument([
      {
        method: 'patch',
        path: '/items/:id',
        operationId: 'updateItem',
        summary: 'test only',
        access: 'admin',
        ifMatch: 'required',
        request: { params: z.strictObject({ id: z.uuid() }), body: z.strictObject({}) },
        responses: { 200: z.strictObject({}) },
      },
    ]) as unknown as Json;
    const parameters = at(built, 'paths', '/items/{id}', 'patch')['parameters'] as Json[];
    expect(parameters).toContainEqual(
      expect.objectContaining({ in: 'header', name: 'If-Match', required: true }),
    );
  });

  it("[NFR-VAL-01] documents each body-taking operation's body limit, 1 MiB unless it declares more", () => {
    const built = buildOpenApiDocument([
      {
        method: 'post',
        path: '/items',
        operationId: 'createItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        bodyLimitBytes: ORDER_BODY_LIMIT_BYTES,
        request: { body: z.strictObject({}) },
        responses: { 201: z.strictObject({}) },
      },
      {
        method: 'put',
        path: '/items/:id',
        operationId: 'replaceItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        request: { params: z.strictObject({ id: z.uuid() }), body: z.strictObject({}) },
        responses: { 200: z.strictObject({}) },
      },
      {
        method: 'get',
        path: '/items',
        operationId: 'listItems',
        summary: 'test only',
        access: 'public',
        responses: { 200: z.strictObject({}) },
      },
    ]) as unknown as Json;
    expect(BODY_LIMIT_BYTES).toBe(1024 * 1024);
    expect(ORDER_BODY_LIMIT_BYTES).toBe(4 * 1024 * 1024);
    expect(at(built, 'paths', '/items', 'post')['x-body-limit-bytes']).toBe(ORDER_BODY_LIMIT_BYTES);
    expect(at(built, 'paths', '/items/{id}', 'put')['x-body-limit-bytes']).toBe(BODY_LIMIT_BYTES);
    expect(at(built, 'paths', '/items', 'get')['x-body-limit-bytes']).toBeUndefined();
  });

  it('[NFR-CON-01] an operation flagged idempotencyKey documents a required UUID Idempotency-Key header', () => {
    const built = buildOpenApiDocument([
      {
        method: 'post',
        path: '/items',
        operationId: 'createItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        idempotencyKey: 'required',
        request: { body: z.strictObject({}) },
        responses: { 201: z.strictObject({}) },
      },
      {
        method: 'patch',
        path: '/items/:id',
        operationId: 'updateItem',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        ifMatch: 'required',
        request: { params: z.strictObject({ id: z.uuid() }), body: z.strictObject({}) },
        responses: { 200: z.strictObject({}) },
      },
    ]) as unknown as Json;
    const created = at(built, 'paths', '/items', 'post')['parameters'] as Json[];
    expect(created).toContainEqual(
      expect.objectContaining({
        in: 'header',
        name: 'Idempotency-Key',
        required: true,
        schema: expect.objectContaining({ type: 'string', format: 'uuid' }) as unknown,
      }),
    );
    const updated = at(built, 'paths', '/items/{id}', 'patch')['parameters'] as Json[];
    expect(updated.map((p) => p['name'])).not.toContain('Idempotency-Key');
  });

  it('[NFR-DATA-01] every money field is a string with a decimal pattern, never a number', () => {
    const built = buildOpenApiDocument([
      {
        method: 'post',
        path: '/orders',
        operationId: 'createOrder',
        summary: 'test only',
        access: 'role',
        roles: ['BUYER'],
        request: { body: createOrderBody },
        responses: { 201: order },
      },
    ]) as unknown as Json;
    const moneyFields = new Set(['total', 'lineTotal', 'unitPrice']);
    const found: string[] = [];
    const resolve = (schema: Json): Json => {
      const ref = schema['$ref'];
      return typeof ref === 'string' ? at(built, ...ref.slice(2).split('/')) : schema;
    };
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== 'object' || node === null) return;
      const properties = (node as Json)['properties'];
      if (typeof properties === 'object' && properties !== null) {
        for (const [key, value] of Object.entries(properties as Json)) {
          if (!moneyFields.has(key)) continue;
          const schema = resolve(value as Json);
          found.push(key);
          expect(schema['type'], key).toBe('string');
          expect([MONEY_PATTERN.source, UNIT_PRICE_INPUT_PATTERN.source], key).toContain(
            schema['pattern'],
          );
        }
      }
      Object.values(node).forEach(walk);
    };
    walk(built);
    expect(new Set(found)).toEqual(moneyFields);
    expect(at(built, 'components', 'schemas', 'Money')).toMatchObject({
      type: 'string',
      pattern: MONEY_PATTERN.source,
    });
  });

  it('[NFR-API-01] documents a 204 response without a body', () => {
    const built = buildOpenApiDocument([
      {
        method: 'delete',
        path: '/items/:id',
        operationId: 'deleteItem',
        summary: 'test only',
        access: 'public',
        request: { params: z.strictObject({ id: z.uuid() }) },
        responses: { 204: z.void() },
      },
    ]) as unknown as Json;
    const noContent = at(built, 'paths', '/items/{id}', 'delete', 'responses', '204');
    expect(noContent['content']).toBeUndefined();
    expect(noContent['description']).toBe('No content');
  });
});
