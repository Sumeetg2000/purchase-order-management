import { Prisma } from '../generated/prisma/client.js';

// Contains search (ADR-0016, amended 2026-12-03): PO numbers, vendor names, and user names
// and emails match anywhere in the text. A trigram GIN index (migration 0018) serves a
// LIKE '%…%' once the search has TRIGRAM_LENGTH characters; a shorter one has no trigram,
// so it is matched with strpos, which no index serves: the list then walks its own order
// index and filters, and a plan never reads a whole trigram index for it.

/** pg_trgm's trigram: the shortest search a trigram index can serve. */
export const TRIGRAM_LENGTH = 3;

/** True when a search is too short for a trigram index (counted in code points). */
export function isShortSearch(text: string): boolean {
  return (
    text.length - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0) < TRIGRAM_LENGTH
  );
}

/** `text` with LIKE's wildcards (% and _) and its escape character (\) taken literally. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The condition "`column` contains `text`": `key` puts the search in the column's form in
 * SQL (lower, vendor_name_key), so both sides are keyed the same way.
 */
export function containsSql(
  column: Prisma.Sql,
  text: string,
  key: (value: Prisma.Sql) => Prisma.Sql = (value) => value,
): Prisma.Sql {
  return isShortSearch(text)
    ? Prisma.sql`strpos(${column}, ${key(Prisma.sql`${text}`)}) > 0`
    : Prisma.sql`${column} LIKE '%' || ${key(Prisma.sql`${escapeLike(text)}`)} || '%'`;
}

/** A PO-number search as the contract leaves it: upper-case letters, digits and hyphens. */
const PO_NUMBER_SEARCH = /^[A-Z0-9-]+$/;

/**
 * "po_number contains `text`", with the search as an SQL literal, as statuses and page
 * bounds are: the contract allows only letters, digits and hyphens (checked again here, so
 * there is nothing to quote or escape), and a generic plan then sees the search too. It
 * reads the trigram index for a search few orders hold and walks the PO-number order for
 * one most orders hold, as a custom plan does (ADR-0012, amended 2026-12-03).
 */
export function poNumberContainsSql(text: string): Prisma.Sql {
  if (!PO_NUMBER_SEARCH.test(text)) throw new TypeError(`bad PO-number search ${text}`);
  return isShortSearch(text)
    ? Prisma.raw(`strpos(po_number, '${text}') > 0`)
    : Prisma.raw(`po_number LIKE '%${text}%'`);
}
