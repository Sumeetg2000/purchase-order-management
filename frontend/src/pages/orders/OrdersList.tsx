import {
  formatInr,
  orderListQuery,
  ORDER_STATUSES,
  PO_NUMBER_PREFIX_MAX,
  toMoney,
  type OrderStatus,
  type ReceiptProgress,
} from '@po/contracts';
import { Link } from 'react-router';
import { useCan } from '../../auth/can';
import { useCurrentUser } from '../../auth/current-user';
import { DateField } from '../../components/DateField';
import { Pager } from '../../components/Pager';
import { SearchField } from '../../components/SearchField';
import { VendorFilter } from '../../components/VendorFilter';
import { formatShortDateTime } from '../../format/date';
import { pickOne, TEXT, useListParams } from '../../hooks/useListParams';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import { useOrderList } from './queries';
import { receiptBadge } from './receipt-progress';
import { ORDER_STATUS_LABELS, ORDER_STATUS_TONES } from './status';
import css from './orders.module.css';
import tableFrameCss from '../../styles/table.module.css';
import { StatusBadge } from '../../components/StatusBadge';
import { formatCount } from '../../format/number';

const styles = classes(
  css,
  'header',
  'filters',
  'filter',
  'fieldError',
  'alert',
  'lines',
  'number',
  'hint',
);
const tableFrame = classes(tableFrameCss, 'frame', 'cards', 'number', 'subtleLink', 'code');
const controls = classes(controlsCss, 'primary');

/** The filters a link can carry, each checked by the contract's own rule. */
const LINK_FILTERS = ['vendorId', 'poNumber', 'createdFrom', 'createdTo'] as const;
const NO_FILTERS = {
  status: undefined,
  vendorId: undefined,
  poNumber: undefined,
  createdFrom: undefined,
  createdTo: undefined,
};
const RANGE_ERROR_ID = 'created-range-error';

/**
 * The status and, after it, the receipt badge in words: "Approved · Partly
 * received". A cancelled order's badge, "Cancelled · partly received", names the status
 * itself.
 */
function statusWithBadge(status: OrderStatus, progress: ReceiptProgress): string {
  const badge = receiptBadge(status, progress);
  if (badge === undefined) return ORDER_STATUS_LABELS[status];
  return status === 'CANCELLED' ? badge : `${ORDER_STATUS_LABELS[status]} · ${badge}`;
}

/**
 * The orders the caller may read (contracts/ui.md, research R7): status, vendor, PO-number
 * prefix and created dates, and the page, all in the URL, so Back, Forward and a shared
 * link show the same list. Newest first, or by PO number with a PO-number prefix.
 */
export function OrdersList() {
  const { params, show, setPage } = useListParams({
    status: ORDER_STATUSES,
    vendorId: TEXT,
    poNumber: TEXT,
    createdFrom: TEXT,
    createdTo: TEXT,
  });
  const filters = params;
  // A hand-edited or old link can hold a filter the API refuses: the page says which kind
  // and asks nothing. A reversed range is a mistake in the date filters, said there.
  const badLink = LINK_FILTERS.some(
    (field) =>
      filters[field] !== undefined &&
      !orderListQuery.shape[field].safeParse(filters[field]).success,
  );
  const reversed =
    !badLink &&
    filters.createdFrom !== undefined &&
    filters.createdTo !== undefined &&
    filters.createdFrom > filters.createdTo;
  const refused = badLink || reversed;
  const rangeError = reversed ? { isInvalid: true, 'aria-describedby': RANGE_ERROR_ID } : {};
  const canCreate = useCan('createOrder');
  const roles = useCurrentUser().data?.roles ?? [];
  const approverOnly = roles.includes('APPROVER') && !roles.includes('BUYER');
  const filtered = Object.entries(filters).some(
    ([key, value]) => key !== 'page' && value !== undefined,
  );
  const states = useQueryStates(useOrderList(filters, { enabled: !refused }), {
    loadingLabel: 'Loading orders',
    isEmpty: (page) => page.items.length === 0,
    empty: filtered
      ? { title: 'No orders match', description: 'Change or clear the filters to see more.' }
      : approverOnly
        ? {
            title: 'No orders to review',
            description: 'Orders appear here once buyers submit them.',
          }
        : {
            title: 'No orders yet',
            description: canCreate
              ? 'Orders you raise appear here.'
              : 'Orders appear here once buyers raise them.',
          },
  });

  return (
    <>
      <title>Orders · Purchase Orders</title>
      <div className={styles.header}>
        <h1>Orders</h1>
        {canCreate && (
          <Link to="/orders/new" className={controls.primary}>
            New order
          </Link>
        )}
      </div>
      <form
        role="search"
        aria-label="Filter orders"
        className={styles.filters}
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className={styles.filter}>
          Status
          <select
            value={filters.status ?? ''}
            onChange={(event) => {
              show({ status: pickOne(event.target.value, ORDER_STATUSES) });
            }}
          >
            <option value="">Any status</option>
            {ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {ORDER_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <SearchField
          label="PO number"
          className={styles.filter}
          value={filters.poNumber}
          maxLength={PO_NUMBER_PREFIX_MAX}
          onSearch={(poNumber) => {
            show({ poNumber }, { replace: true });
          }}
        />
        <VendorFilter
          className={styles.filter}
          vendorId={
            filters.vendorId !== undefined &&
            orderListQuery.shape.vendorId.safeParse(filters.vendorId).success
              ? filters.vendorId
              : undefined
          }
          onChange={(vendorId) => {
            show({ vendorId });
          }}
        />
        <DateField
          label="Created from"
          className={styles.filter}
          value={filters.createdFrom}
          {...rangeError}
          onChange={(createdFrom) => {
            show({ createdFrom });
          }}
        />
        <DateField
          label="Created to"
          className={styles.filter}
          value={filters.createdTo}
          {...rangeError}
          onChange={(createdTo) => {
            show({ createdTo });
          }}
        />
        {reversed && (
          <p id={RANGE_ERROR_ID} className={styles.fieldError}>
            The start date is after the end date.
          </p>
        )}
      </form>
      {badLink && (
        <div role="alert" className={styles.alert}>
          <p>This link has a filter that isn&apos;t valid.</p>
          <button
            type="button"
            onClick={() => {
              show(NO_FILTERS);
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {!refused && filters.poNumber && (
        <p className={styles.hint}>Sorted by PO number, newest first.</p>
      )}
      {refused
        ? null
        : (states.view ?? (
            <>
              {states.notice}
              <div className={`${tableFrame.frame} ${tableFrame.cards}`}>
                <table className={styles.lines}>
                  <caption className={styles.hint}>
                    {states.data.total === 1
                      ? '1 order'
                      : `${formatCount(states.data.total)} orders`}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">PO number</th>
                      <th scope="col">Vendor</th>
                      <th scope="col">Status</th>
                      <th scope="col" className={tableFrame.number}>
                        Lines
                      </th>
                      <th scope="col" className={tableFrame.number}>
                        Total
                      </th>
                      <th scope="col">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {states.data.items.map((order) => (
                      <tr key={order.id}>
                        <td data-cell="title">
                          <Link to={`/orders/${order.id}`} className={tableFrame.code}>
                            {order.poNumber}
                          </Link>
                        </td>
                        <td data-cell="sub">
                          <Link
                            to={`/orders?vendorId=${order.vendor.id}`}
                            className={tableFrame.subtleLink}
                          >
                            {order.vendor.name}
                          </Link>
                        </td>
                        <td data-cell="status">
                          <StatusBadge tone={ORDER_STATUS_TONES[order.status]}>
                            {statusWithBadge(order.status, order.receiptProgress)}
                          </StatusBadge>
                        </td>
                        <td className={styles.number} data-label="Lines">
                          {order.lineCount}
                        </td>
                        <td className={styles.number} data-cell="amount">
                          {formatInr(toMoney(order.total))}
                        </td>
                        <td data-label="Created">
                          <time dateTime={order.createdAt}>
                            {formatShortDateTime(order.createdAt)}
                          </time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager
                page={states.data.page}
                pageSize={states.data.pageSize}
                total={states.data.total}
                onPage={setPage}
              />
            </>
          ))}
    </>
  );
}
