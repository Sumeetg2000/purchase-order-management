-- An access request's version (ADR-0016, amended 2026-12-07): a dismissal names it in
-- If-Match like the other admin writes, so an admin can't dismiss a message the user
-- changed after the list was read. Each update moves it by one (the repository).
ALTER TABLE access_requests
  ADD COLUMN version integer NOT NULL DEFAULT 1
    CONSTRAINT access_requests_version_positive CHECK (version >= 1);
