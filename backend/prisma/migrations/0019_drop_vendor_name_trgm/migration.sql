-- Vendor contains search without its trigram index (ADR-0005, amended 2026-12-04, owner
-- decision): at ADR-0012's 2,000 vendors the planner never read it, preferring the name
-- order or the table itself, so it only cost writes. The search is unchanged; it walks
-- vendors_status_name_key_idx and filters.
DROP INDEX vendors_name_key_trgm_idx;
