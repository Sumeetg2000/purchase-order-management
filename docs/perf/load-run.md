# Load test run

The brief's §8 load test (ADR-0012, amended 2026-11-26): one recorded run of
`npm run load` on the isolated `po-load` stack. Orders were raised through the HTTP
API by about 20 virtual users; their ages were then spread by the guarded age shift
(audit entries keep their real times).

**Result: pass**

- Date: 2026-12-03
- Commit: 0bf02b4-dirty
- Duration: 2 min 33 s
- Dataset: 10,000 orders, 200 vendors, 20 buyers, 2 approvers, 12,612 receipts

## Responses by status

| Status | Count |
|---|---|
| 200 | 12,226 |
| 201 | 22,812 |
| 202 | 22 |
| 204 | 1 |
| timed out | 0 |

## Report timings (p95, 50 timed after 3 warm-up)

| Request | p95 | Target | |
|---|---|---|---|
| report, Admin, page 1 | 11 ms | 200 ms | within |
| report, Admin, one vendor | 8 ms | 200 ms | within |
| report, Admin, over 90 days | 10 ms | 200 ms | within |
| report, a Buyer, page 1 | 9 ms | 200 ms | within |
| vendor summary, Admin | 9 ms | 300 ms | within |

Reconciliation: 0 rows.

Unused indexes: all expected (`scripts/load/expected-unused-indexes.json`).
Listed as unused but used in this run: audit_entries_entity_idx, purchase_orders_created_idx, purchase_orders_nondraft_created_idx, purchase_orders_owner_po_number_idx, purchase_orders_owner_vendor_created_idx.

The plan for outstanding orders by age on this data:
[`docs/query-plans/load/outstanding-by-age.txt`](../query-plans/load/outstanding-by-age.txt).
