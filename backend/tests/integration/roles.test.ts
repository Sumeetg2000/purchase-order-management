import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../support/db.js';
import { trackDatabase } from '../support/setup.js';

// The exact privilege set the migrations must produce (data-model.md, ADR-0003). Any
// extra grant, PUBLIC grant, default privilege or ownership fails this test.

const ROLES = ['po_owner', 'po_app', 'po_maintenance'] as const;

/** Every grant on tables, views and sequences in public, excluding the owner's own. */
const EXPECTED_RELATION_GRANTS = [
  '_prisma_migrations po_app SELECT',
  'access_requests po_app INSERT',
  'access_requests po_app SELECT',
  'access_requests po_app UPDATE',
  // Approvals (0014): policies read only; rounds and steps written per column, below.
  'approval_policies po_app SELECT',
  'approval_policy_tiers po_app SELECT',
  'approval_rounds po_app SELECT',
  'approval_steps po_app SELECT',
  'audit_entries po_app SELECT',
  'audit_entries po_maintenance DELETE',
  'audit_entries po_maintenance SELECT',
  // Receipts (0016): read, and inserted per column, below; never changed.
  'goods_receipt_lines po_app SELECT',
  'goods_receipts po_app SELECT',
  // Orders (0013): writes are per column, below, except DELETE (drafts only, by trigger).
  'idempotency_keys po_app INSERT',
  'idempotency_keys po_app SELECT',
  'idempotency_keys po_maintenance DELETE',
  'idempotency_keys po_maintenance SELECT',
  'one_time_tokens po_app INSERT',
  'one_time_tokens po_app SELECT',
  'one_time_tokens po_maintenance DELETE',
  'one_time_tokens po_maintenance SELECT',
  'order_lines po_app DELETE',
  'order_lines po_app SELECT',
  'order_status_transitions po_app SELECT',
  'po_number_counters po_app INSERT',
  'po_number_counters po_app SELECT',
  'purchase_orders po_app DELETE',
  'purchase_orders po_app SELECT',
  'rate_limit_counters po_app INSERT',
  'rate_limit_counters po_app SELECT',
  'rate_limit_counters po_app UPDATE',
  'rate_limit_counters po_maintenance DELETE',
  'rate_limit_counters po_maintenance SELECT',
  'refresh_tokens po_app INSERT',
  'refresh_tokens po_app SELECT',
  'refresh_tokens po_maintenance DELETE',
  'refresh_tokens po_maintenance SELECT',
  'sessions po_app INSERT',
  'sessions po_app SELECT',
  'sessions po_maintenance DELETE',
  'sessions po_maintenance SELECT',
  'users po_app INSERT',
  'users po_app SELECT',
  'users po_app UPDATE',
  // Vendors (0011): INSERT and UPDATE are per column, below; never DELETE.
  'vendors po_app SELECT',
];

// po_app writes a vendor's editable columns, on insert also its id (a UUIDv7, migration
// 0012), and on update also its status and version; never name_key (generated) or the
// timestamps (data-model.md, slice 2).
const VENDOR_EDITABLE_COLUMNS = [
  'advance_percent',
  'contact_email',
  'contact_name',
  'contact_phone',
  'name',
  'net_days',
  'payment_term_type',
];

// INSERT on audit_entries is granted per column, never on id, so no writer can choose an
// entry's id (OVERRIDING SYSTEM VALUE).
const AUDIT_INSERT_COLUMNS = [
  'acting_role',
  'action',
  'actor_email',
  'actor_name',
  'actor_type',
  'actor_user_id',
  'details',
  'entity_id',
  'entity_type',
  'occurred_at',
  'order_id',
  'po_number',
  'request_id',
];

async function rows<T extends pg.QueryResultRow>(client: pg.Client, sql: string): Promise<T[]> {
  return (await client.query<T>(sql)).rows;
}

async function sqlstate(client: pg.Client, sql: string): Promise<string | undefined> {
  try {
    await client.query(sql);
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

async function freshDb(): Promise<{ db: TestDatabase; admin: pg.Client }> {
  const db = trackDatabase(await createTestDatabase());
  return { db, admin: await db.client('postgres') };
}

describe('[NFR-AUD-02] roles and privileges snapshot', () => {
  it('[NFR-AUD-02] every role is NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION', async () => {
    const { admin } = await freshDb();
    const found = await rows<{ rolname: string; powerful: boolean }>(
      admin,
      `SELECT rolname, (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication) AS powerful
         FROM pg_roles WHERE rolname IN ('po_owner', 'po_app', 'po_maintenance') ORDER BY rolname`,
    );
    expect(found).toEqual([...ROLES].sort().map((rolname) => ({ rolname, powerful: false })));
  });

  it('[NFR-AUD-02] po_owner owns every object in public; po_app and po_maintenance own nothing', async () => {
    const { admin } = await freshDb();
    const owned = await rows<{ kind: string; name: string; owner: string }>(
      admin,
      `SELECT 'relation' AS kind, c.relname AS name, pg_get_userbyid(c.relowner) AS owner
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
       UNION ALL
       SELECT 'function', p.proname, pg_get_userbyid(p.proowner)
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
       UNION ALL
       SELECT 'type', t.typname, pg_get_userbyid(t.typowner)
         FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
       UNION ALL
       SELECT 'schema', n.nspname, pg_get_userbyid(n.nspowner) FROM pg_namespace n WHERE n.nspname = 'public'
       UNION ALL
       SELECT 'database', d.datname, pg_get_userbyid(d.datdba) FROM pg_database d WHERE d.datname = current_database()`,
    );
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.filter((o) => o.owner !== 'po_owner')).toEqual([]);

    const elsewhere = await rows<{ count: string }>(
      admin,
      `SELECT count(*)::text AS count FROM pg_class
        WHERE relowner IN (SELECT oid FROM pg_roles WHERE rolname IN ('po_app', 'po_maintenance'))`,
    );
    expect(elsewhere[0]?.count).toBe('0');
  });

  it('[NFR-AUD-02] table and sequence grants are exactly the expected list; PUBLIC has none', async () => {
    const { admin } = await freshDb();
    const grants = await rows<{ grant: string }>(
      admin,
      `SELECT c.relname || ' ' || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END
                || ' ' || a.privilege_type AS grant
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
          AND a.grantee <> c.relowner
        ORDER BY 1`,
    );
    expect(grants.map((g) => g.grant)).toEqual(EXPECTED_RELATION_GRANTS);
  });

  it("[NFR-AUD-02] column grants are exactly INSERT on the audit columns other than id, and UPDATE of a token's used and superseded times and of a session's use, expiry and revocation", async () => {
    const { admin } = await freshDb();
    const columns = await rows<{ grant: string }>(
      admin,
      `SELECT c.relname || '.' || a.attname || ' '
                || CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END
                || ' ' || x.privilege_type AS grant
         FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(a.attacl) x
        WHERE n.nspname = 'public' AND a.attacl IS NOT NULL
        ORDER BY 1`,
    );
    const expected = [
      ...['po_app', 'po_maintenance'].flatMap((role) =>
        AUDIT_INSERT_COLUMNS.map((col) => `audit_entries.${col} ${role} INSERT`),
      ),
      // po_app marks a token used or superseded; it can never change its hash, owner or expiry.
      'one_time_tokens.superseded_at po_app UPDATE',
      'one_time_tokens.used_at po_app UPDATE',
      // po_app rotates a refresh token and touches, extends or revokes a session; it can
      // never change a token's hash, a session's owner, device or absolute expiry.
      'refresh_tokens.rotated_at po_app UPDATE',
      'sessions.expires_at po_app UPDATE',
      'sessions.last_used_at po_app UPDATE',
      'sessions.revoke_reason po_app UPDATE',
      'sessions.revoked_at po_app UPDATE',
      ...[...VENDOR_EDITABLE_COLUMNS, 'id'].map((col) => `vendors.${col} po_app INSERT`),
      // Orders (0013): never a derived column (total, open_line_count, line_total),
      // received_quantity (slice 6), the owner or the timestamps.
      'idempotency_keys.response po_app UPDATE',
      'idempotency_keys.status po_app UPDATE',
      ...['description', 'id', 'order_id', 'position', 'quantity', 'unit_price'].map(
        (col) => `order_lines.${col} po_app INSERT`,
      ),
      ...['description', 'position', 'quantity', 'unit_price'].map(
        (col) => `order_lines.${col} po_app UPDATE`,
      ),
      'po_number_counters.last_value po_app UPDATE',
      ...['id', 'owner_id', 'vendor_id'].map((col) => `purchase_orders.${col} po_app INSERT`),
      // Slice 4 (0014): status and the submission columns, written with a transition only;
      // slice 5 (0015): the canceller and the reason, written with the cancel only.
      ...[
        'approved_at',
        'cancel_reason',
        'cancelled_by',
        'current_round',
        'po_number',
        'status',
        'submitted_at',
        'vendor_id',
        'version',
      ].map((col) => `purchase_orders.${col} po_app UPDATE`),
      // Approvals (0014): never a round's outcome at insert, nor a step's state or decision.
      ...['order_id', 'policy_version', 'round', 'submitted_by', 'total', 'vendor_snapshot'].map(
        (col) => `approval_rounds.${col} po_app INSERT`,
      ),
      ...['closed_at', 'outcome', 'withdraw_reason'].map(
        (col) => `approval_rounds.${col} po_app UPDATE`,
      ),
      ...['order_id', 'round', 'step', 'threshold', 'tier'].map(
        (col) => `approval_steps.${col} po_app INSERT`,
      ),
      ...['decided_at', 'decided_by', 'decided_version', 'reason', 'state', 'voided_at'].map(
        (col) => `approval_steps.${col} po_app UPDATE`,
      ),
      ...[...VENDOR_EDITABLE_COLUMNS, 'deactivated_at', 'status', 'version'].map(
        (col) => `vendors.${col} po_app UPDATE`,
      ),
      // Receipts (0016): the caller columns only, never the id or the recorded time.
      ...['note', 'order_id', 'received_on', 'recorded_by'].map(
        (col) => `goods_receipts.${col} po_app INSERT`,
      ),
      ...['line_id', 'order_id', 'quantity', 'receipt_id'].map(
        (col) => `goods_receipt_lines.${col} po_app INSERT`,
      ),
    ].sort();
    expect(columns.map((c) => c.grant)).toEqual(expected);
  });

  it('[NFR-AUD-02] functions grant EXECUTE to nobody but their owner (not PUBLIC), except four to po_app', async () => {
    const { admin } = await freshDb();
    const grants = await rows<{ grant: string }>(
      admin,
      `SELECT p.proname || ' ' || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grant
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE n.nspname = 'public' AND a.grantee <> p.proowner ORDER BY 1`,
    );
    // The list's prefix filter runs vendor_name_key($q) as po_app (research R2, slice 2);
    // the PO number allocation runs po_financial_year(now()) (slice 3 research R2); the
    // reconciliation runs approval_inconsistency, and the policy CLI set_approval_policy,
    // which refuses any actor but OPERATOR (slice 4 research R1, R2).
    expect(grants).toEqual([
      { grant: 'approval_inconsistency po_app' },
      { grant: 'po_financial_year po_app' },
      { grant: 'set_approval_policy po_app' },
      { grant: 'vendor_name_key po_app' },
    ]);
  });

  it('[NFR-AUD-02] the schema and database grant only USAGE and CONNECT to the two roles', async () => {
    const { admin } = await freshDb();
    const schema = await rows<{ grant: string }>(
      admin,
      `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ' ' || a.privilege_type AS grant
         FROM pg_namespace n
         CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
        WHERE n.nspname = 'public' AND a.grantee <> n.nspowner ORDER BY 1`,
    );
    expect(schema.map((g) => g.grant)).toEqual(['po_app USAGE', 'po_maintenance USAGE']);

    const database = await rows<{ grant: string }>(
      admin,
      `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ' ' || a.privilege_type AS grant
         FROM pg_database d
         CROSS JOIN LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
        WHERE d.datname = current_database() AND a.grantee <> d.datdba ORDER BY 1`,
    );
    expect(database.map((g) => g.grant)).toEqual(['po_app CONNECT', 'po_maintenance CONNECT']);
  });

  it('[NFR-AUD-02] pg_trgm lives in its own schema, which only po_owner may use', async () => {
    const { admin } = await freshDb();
    const extension = await rows<{ schema: string; owner: string }>(
      admin,
      `SELECT n.nspname AS schema, pg_get_userbyid(n.nspowner) AS owner
         FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
        WHERE e.extname = 'pg_trgm'`,
    );
    expect(extension).toEqual([{ schema: 'trgm', owner: 'po_owner' }]);
    const grants = await rows<{ grant: string }>(
      admin,
      `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ' ' || a.privilege_type AS grant
         FROM pg_namespace n
         CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
        WHERE n.nspname = 'trgm' AND a.grantee <> n.nspowner ORDER BY 1`,
    );
    expect(grants).toEqual([]);
  });

  it('[NFR-AUD-02] no default privileges are configured', async () => {
    const { admin } = await freshDb();
    const defaults = await rows<{ role: string; objtype: string }>(
      admin,
      `SELECT pg_get_userbyid(defaclrole) AS role, defaclobjtype AS objtype FROM pg_default_acl`,
    );
    expect(defaults).toEqual([]);
  });

  it('[NFR-AUD-02] functions are SECURITY INVOKER with a fixed search_path, except the order recompute, the policy write and their triggers', async () => {
    const { admin } = await freshDb();
    const functions = await rows<{ proname: string; prosecdef: boolean; config: string[] | null }>(
      admin,
      `SELECT p.proname, p.prosecdef, p.proconfig AS config
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' ORDER BY p.proname`,
    );
    expect(functions.map((f) => f.proname)).toEqual(
      expect.arrayContaining([
        'audit_fill_actor',
        'audit_immutable',
        'audit_retention_guard',
        'require_actor_context',
      ]),
    );
    // Slice 3 research R3: the derived values are written only by recompute_orders, run as
    // po_owner; the line triggers that call it and the commit-time line checks run as
    // po_owner too, so po_app holds no EXECUTE on any of them (see the grants test above).
    const definers = new Set([
      'recompute_orders',
      'order_lines_after_insert',
      'order_lines_after_update',
      'order_lines_after_delete',
      'purchase_orders_has_lines',
      'order_lines_order_has_lines',
      // Slice 4: the policy's only write path, and the commit-time approval checks.
      'set_approval_policy',
      'purchase_orders_approval_consistent',
      'approval_rows_consistent',
      // Slice 6: the received quantities and open-line counts, written only by receipts.
      'goods_receipt_lines_after_insert',
      'recompute_open_lines',
    ]);
    for (const fn of functions) {
      expect(fn.prosecdef, fn.proname).toBe(definers.has(fn.proname));
      expect(fn.config ?? [], fn.proname).toContain('search_path=pg_catalog, pg_temp');
    }
    expect(
      functions
        .filter((f) => f.prosecdef)
        .map((f) => f.proname)
        .sort(),
    ).toEqual([...definers].sort());
  });

  it('[NFR-AUD-02] the audit and order triggers exist and are enabled', async () => {
    const { admin } = await freshDb();
    const triggers = await rows<{ trigger: string }>(
      admin,
      `SELECT c.relname || ' ' || t.tgname || ' ' || t.tgenabled::text AS trigger
         FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal ORDER BY 1`,
    );
    expect(triggers.map((t) => t.trigger)).toEqual([
      'access_requests access_requests_set_updated_at O',
      'approval_policies approval_policies_immutable O',
      'approval_policies approval_policies_no_truncate O',
      'approval_policies require_actor_context O',
      'approval_policy_tiers approval_policy_tiers_immutable O',
      'approval_policy_tiers approval_policy_tiers_no_truncate O',
      'approval_policy_tiers require_actor_context O',
      'approval_rounds approval_rounds_consistent O',
      'approval_rounds approval_rounds_guard O',
      'approval_rounds require_actor_context O',
      'approval_steps approval_steps_consistent O',
      'approval_steps approval_steps_guard O',
      'approval_steps require_actor_context O',
      'audit_entries audit_fill_actor O',
      'audit_entries audit_immutable O',
      'audit_entries audit_no_truncate O',
      'audit_entries audit_retention_guard O',
      'audit_entries require_actor_context O',
      'goods_receipt_lines goods_receipt_lines_after_insert O',
      'goods_receipt_lines receipts_immutable O',
      'goods_receipt_lines require_actor_context O',
      'goods_receipts goods_receipts_after_insert O',
      'goods_receipts goods_receipts_before_insert O',
      'goods_receipts receipts_immutable O',
      'goods_receipts require_actor_context O',
      'order_lines order_lines_order_has_lines O',
      'order_lines order_lines_received_guard O',
      'order_lines order_lines_recompute_del O',
      'order_lines order_lines_recompute_ins O',
      'order_lines order_lines_recompute_upd O',
      'order_lines require_actor_context O',
      'purchase_orders purchase_orders_approval_consistent O',
      'purchase_orders purchase_orders_cancel_guard O',
      'purchase_orders purchase_orders_delete_draft_only O',
      'purchase_orders purchase_orders_derived_guard O',
      'purchase_orders purchase_orders_has_lines O',
      'purchase_orders purchase_orders_immutable O',
      'purchase_orders purchase_orders_po_number_assigned O',
      'purchase_orders purchase_orders_set_updated_at O',
      'purchase_orders purchase_orders_status_transition O',
      'purchase_orders purchase_orders_submission_lock O',
      'purchase_orders require_actor_context O',
      'users require_actor_context O',
      'users users_set_updated_at O',
      'vendors require_actor_context O',
      'vendors vendors_set_updated_at O',
    ]);
  });
});

describe('[NFR-AUD-02] the application and maintenance roles cannot bypass the database rules', () => {
  const INSUFFICIENT_PRIVILEGE = '42501';

  for (const role of ['po_app', 'po_maintenance'] as const) {
    it(`[NFR-AUD-02] ${role} cannot alter, disable or drop the triggers or their functions`, async () => {
      const { db } = await freshDb();
      const client = await db.client(role);
      for (const sql of [
        'ALTER TABLE audit_entries DISABLE TRIGGER audit_fill_actor',
        'ALTER TABLE audit_entries DISABLE TRIGGER ALL',
        'ALTER TABLE users DISABLE TRIGGER require_actor_context',
        'DROP TRIGGER audit_retention_guard ON audit_entries',
        'ALTER TABLE audit_entries DISABLE TRIGGER audit_immutable',
        'ALTER TABLE audit_entries ADD COLUMN sneaky int',
        'ALTER FUNCTION require_actor_context() SECURITY DEFINER',
        `CREATE OR REPLACE FUNCTION audit_fill_actor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`,
        'DROP FUNCTION audit_retention_guard()',
      ]) {
        expect(await sqlstate(client, sql), `${role}: ${sql}`).toBe(INSUFFICIENT_PRIVILEGE);
      }
    });

    it(`[NFR-AUD-02] ${role} cannot switch triggers off with session_replication_role`, async () => {
      const { db } = await freshDb();
      const client = await db.client(role);
      expect(await sqlstate(client, 'SET session_replication_role = replica')).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    });

    it(`[NFR-AUD-02] ${role} cannot UPDATE or TRUNCATE audit entries`, async () => {
      const { db } = await freshDb();
      const client = await db.client(role);
      expect(await sqlstate(client, `UPDATE audit_entries SET action = 'X'`)).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
      expect(await sqlstate(client, 'TRUNCATE audit_entries')).toBe(INSUFFICIENT_PRIVILEGE);
    });
  }

  it('[NFR-AUD-02] po_app cannot DELETE audit entries or users, or TRUNCATE users', async () => {
    const { db } = await freshDb();
    const app = await db.client('po_app');
    expect(await sqlstate(app, 'DELETE FROM audit_entries')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await sqlstate(app, 'DELETE FROM users')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await sqlstate(app, 'TRUNCATE users')).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('[NFR-AUD-02] po_maintenance cannot read or change users', async () => {
    const { db } = await freshDb();
    const maintenance = await db.client('po_maintenance');
    expect(await sqlstate(maintenance, 'SELECT 1 FROM users')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await sqlstate(maintenance, `UPDATE users SET name = 'x'`)).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
