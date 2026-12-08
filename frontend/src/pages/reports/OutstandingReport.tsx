import {
  AGE_FILTERS,
  lineNumber,
  outstandingReportQuery,
  ROLE,
  type AgeBucket,
} from '@po/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCurrentUser } from '../../auth/current-user';
import { Pager } from '../../components/Pager';
import { VendorFilter } from '../../components/VendorFilter';
import { formatShortDateTime } from '../../format/date';
import { pickOne, TEXT, useListParams } from '../../hooks/useListParams';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import { useOrder } from '../orders/queries';
import css from '../orders/orders.module.css';
import { useOutstandingReport } from './queries';
import {
  AGE_BUCKET_LABELS,
  AGE_FILTER_LABELS,
  AGE_FILTER_OPTIONS,
  NO_MATCHING_ORDERS,
  NOTHING_OUTSTANDING,
  ageText,
  asOfLine,
  openLinesText,
} from './report-words';
import tableFrameCss from '../../styles/table.module.css';
import { formatCount } from '../../format/number';

const styles = classes(
  css,
  'header',
  'inlineFilters',
  'filter',
  'alert',
  'lines',
  'number',
  'hint',
  'tabs',
);
const tableFrame = classes(tableFrameCss, 'frame', 'stack', 'number', 'subtleLink');

/** The filters a link can carry, each checked by the contract's own rule. */
const LINK_FILTERS = ['vendorId', 'ageBucket'] as const;
const COLUMNS = 9;

/**
 * The outstanding orders report, Orders view (specs/008-outstanding-report/contracts/
 * ui.md): approved orders with something still to receive, oldest approval first, by
 * vendor and age band, in the address. A row's lines are the order's own read, fetched
 * when the row is opened.
 */
export function OutstandingReport() {
  const { params, show, setPage } = useListParams({ vendorId: TEXT, ageBucket: TEXT });
  const badLink = LINK_FILTERS.some(
    (field) =>
      params[field] !== undefined &&
      !outstandingReportQuery.shape[field].safeParse(params[field]).success,
  );
  const ageBucket = badLink ? undefined : pickOne(params.ageBucket ?? null, AGE_FILTERS);
  const filtered = params.vendorId !== undefined || params.ageBucket !== undefined;
  // Only a caller who is just a Buyer reads their own orders; said once the user is known.
  const user = useCurrentUser().data;
  const ownOnly =
    user != null && !user.roles.includes(ROLE.APPROVER) && !user.roles.includes(ROLE.ADMIN);
  const states = useQueryStates(
    useOutstandingReport(
      { vendorId: params.vendorId, ageBucket, page: params.page },
      { enabled: !badLink },
    ),
    {
      loadingLabel: 'Loading outstanding orders',
      isEmpty: (page) => page.items.length === 0,
      empty: filtered
        ? { title: NO_MATCHING_ORDERS, description: 'Change or clear the filters to see more.' }
        : { title: NOTHING_OUTSTANDING, description: 'Every approved order has been received.' },
    },
  );
  const asOf = states.data?.asOf;

  return (
    <>
      <title>Outstanding orders · Purchase Orders</title>
      <div className={styles.header}>
        <h1>Outstanding orders</h1>
      </div>
      <ReportTabs current="orders" />
      {ownOnly && <p className={styles.hint}>Your orders</p>}
      {asOf && <p className={styles.hint}>{asOfLine(asOf)}</p>}
      <form
        role="search"
        aria-label="Filter outstanding orders"
        className={styles.inlineFilters}
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className={styles.filter}>
          Age
          <select
            value={ageBucket ?? ''}
            onChange={(event) => {
              show({ ageBucket: pickOne(event.target.value, AGE_FILTERS) });
            }}
          >
            <option value="">All ages</option>
            {AGE_FILTER_OPTIONS.map((filter) => (
              <option key={filter} value={filter}>
                {AGE_FILTER_LABELS[filter]}
              </option>
            ))}
          </select>
        </label>
        <VendorFilter
          className={styles.filter}
          vendorId={
            params.vendorId !== undefined &&
            outstandingReportQuery.shape.vendorId.safeParse(params.vendorId).success
              ? params.vendorId
              : undefined
          }
          onChange={(vendorId) => {
            show({ vendorId });
          }}
        />
      </form>
      {badLink && (
        <div role="alert" className={styles.alert}>
          <p>This link has a filter that isn&apos;t valid.</p>
          <button
            type="button"
            onClick={() => {
              show({ vendorId: undefined, ageBucket: undefined });
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {badLink
        ? null
        : (states.view ?? (
            <>
              {states.notice}
              <div className={`${tableFrame.frame} ${tableFrame.stack}`}>
<table className={styles.lines}>
                <caption className={styles.hint}>
                  {states.data.total === 1
                    ? '1 outstanding order'
                    : `${formatCount(states.data.total)} outstanding orders`}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">PO number</th>
                    <th scope="col">Vendor</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Approved</th>
                    <th scope="col">Age</th>
                    <th scope="col">Age band</th>
                    <th scope="col" className={tableFrame.number}>
Open lines
</th>
                    <th scope="col" className={tableFrame.number}>
Outstanding
</th>
                    <th scope="col">Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {states.data.items.map((order) => (
                    <ReportRow
                      key={order.id}
                      order={order}
                      vendorHref={`/reports/outstanding?${new URLSearchParams({
                        vendorId: order.vendor.id,
                        ...(ageBucket ? { ageBucket } : {}),
                      }).toString()}`}
                    />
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

interface ReportRowProps {
  order: {
    id: string;
    poNumber: string;
    vendor: { id: string; name: string; status: 'ACTIVE' | 'INACTIVE' };
    owner: { name: string };
    approvedAt: string;
    ageDays: number;
    ageBucket: AgeBucket;
    lineCount: number;
    openLineCount: number;
    outstandingQuantity: number;
  };
  vendorHref: string;
}

function ReportRow({ order, vendorHref }: ReportRowProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr>
        <td data-cell="title">
          <Link to={`/orders/${order.id}`}>{order.poNumber}</Link>
        </td>
        <td data-label="Vendor">
          <span>
            <Link to={vendorHref} className={tableFrame.subtleLink}>{order.vendor.name}</Link>
            {order.vendor.status === 'INACTIVE' && ' (inactive)'}
          </span>
        </td>
        <td data-label="Owner">{order.owner.name}</td>
        <td data-label="Approved">
          <time dateTime={order.approvedAt}>{formatShortDateTime(order.approvedAt)}</time>
        </td>
        <td data-label="Age">{ageText(order.ageDays)}</td>
        <td data-label="Age band">{AGE_BUCKET_LABELS[order.ageBucket]}</td>
        <td className={styles.number} data-label="Open lines">{openLinesText(order.openLineCount, order.lineCount)}</td>
        <td className={styles.number} data-label="Outstanding">{formatCount(order.outstandingQuantity)}</td>
        <td data-label="Lines">
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Show lines of ${order.poNumber}`}
            onClick={() => {
              setOpen((was) => !was);
            }}
          >
            {open ? 'Hide' : 'Show'}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={COLUMNS} data-cell="full">
            <OrderLines id={order.id} poNumber={order.poNumber} />
          </td>
        </tr>
      )}
    </>
  );
}

/** An order's lines, from the order's own read: open lines first, then by position. */
function OrderLines({ id, poNumber }: { id: string; poNumber: string }) {
  const states = useQueryStates(useOrder(id), {
    loadingLabel: `Loading the lines of ${poNumber}`,
  });
  if (states.view) return states.view;
  // Lines come in position order; open ones are shown first, each keeping its number.
  const lines = states.data.lines
    .map((line, position) => ({ line, position }))
    .sort(
      (a, b) =>
        Number(a.line.outstandingQuantity === 0) - Number(b.line.outstandingQuantity === 0) ||
        a.position - b.position,
    );
  return (
    <div className={`${tableFrame.frame} ${tableFrame.stack}`}>
<table className={styles.lines} aria-label={`Lines of ${poNumber}`}>
      <thead>
        <tr>
          <th scope="col">Line</th>
          <th scope="col">Description</th>
          <th scope="col" className={tableFrame.number}>
Ordered
</th>
          <th scope="col" className={tableFrame.number}>
Received
</th>
          <th scope="col" className={tableFrame.number}>
Outstanding
</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(({ line, position }) => (
          <tr key={line.id}>
            <td className={styles.number} data-label="Line">{lineNumber(position)}</td>
            <td data-label="Description">{line.description}</td>
            <td className={styles.number} data-label="Ordered">{formatCount(line.quantity)}</td>
            <td className={styles.number} data-label="Received">{formatCount(line.receivedQuantity)}</td>
            <td className={styles.number} data-label="Outstanding">{formatCount(line.outstandingQuantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
</div>
  );
}

/** The report's two views, as links. */
export function ReportTabs({ current }: { current: 'orders' | 'vendors' }) {
  return (
    <nav aria-label="Report views" className={styles.tabs}>
      <Link to="/reports/outstanding" aria-current={current === 'orders' ? 'page' : undefined}>
        Orders
      </Link>
      <Link
        to="/reports/outstanding/vendors"
        aria-current={current === 'vendors' ? 'page' : undefined}
      >
        By vendor
      </Link>
    </nav>
  );
}
