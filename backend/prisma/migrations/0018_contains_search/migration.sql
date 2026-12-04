-- Contains search (ADR-0005, ADR-0012 and ADR-0016, amended 2026-12-03): the PO number in
-- order lists and the approval queue, the vendor name in the vendor list (and the order
-- editor's vendor picker, which reads it), and a user's name or email in the Admin's user
-- list match anywhere in the text, not only at its start. A LIKE '%…%' no btree serves;
-- a trigram GIN index does, for a search of 3 or more characters (the repositories match
-- 1–2 characters with strpos, which walks the list's own order instead).
--
-- pg_trgm is a trusted extension (PostgreSQL 13+): po_owner, which owns the database
-- (src/migrate/provision.ts) and runs this migration, may create it without superuser.
-- It goes in its own schema, not public: its functions are owned by the bootstrap
-- superuser and grant EXECUTE to PUBLIC, which public's rules forbid (roles.test.ts).
-- Nobody but po_owner may use the schema: po_app calls none of its functions (LIKE and
-- strpos are core) and an index scan needs no privilege on its operator class. The
-- schema tests pin the indexes and roles.test.ts the schema's privileges.
CREATE SCHEMA trgm;
REVOKE ALL ON SCHEMA trgm FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA trgm;

-- PO numbers are stored upper-case and the contract upper-cases the search.
CREATE INDEX purchase_orders_po_number_trgm_idx
  ON purchase_orders USING gin (po_number trgm.gin_trgm_ops);

-- No vendor index: at ADR-0012's 2,000 vendors the planner never reads one, preferring
-- the name order or the table itself (ADR-0005).

CREATE INDEX users_lower_name_trgm_idx
  ON users USING gin (lower(name) trgm.gin_trgm_ops);
CREATE INDEX users_lower_email_trgm_idx
  ON users USING gin (lower(email) trgm.gin_trgm_ops);

-- The text_pattern_ops indexes (migration 0007) served only lower(…) LIKE 'prefix%' (the
-- old users-q count and page-100 plans read them in a BitmapOr). A btree can't serve a
-- leading %, and nothing else compares lower(name) or lower(email), so no plan can read
-- them now: the regenerated docs/query-plans/admin read the trigram indexes instead.
DROP INDEX users_lower_name_prefix_idx;
DROP INDEX users_lower_email_prefix_idx;
