import { AGE_BUCKETS, ROLE } from '@po/contracts';
import { Link } from 'react-router';
import { useCurrentUser } from '../../auth/current-user';
import { Pager } from '../../components/Pager';
import { formatShortDate } from '../../format/date';
import { useListParams } from '../../hooks/useListParams';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import css from '../orders/orders.module.css';
import { ReportTabs } from './OutstandingReport';
import { useOutstandingVendors } from './queries';
import { AGE_BUCKET_LABELS, NOTHING_OUTSTANDING, asOfLine } from './report-words';
import tableFrameCss from '../../styles/table.module.css';
import { formatCount } from '../../format/number';

const styles = classes(css, 'header', 'lines', 'number', 'hint');
const tableFrame = classes(tableFrameCss, 'frame', 'stack', 'number', 'subtleLink');

/**
 * The outstanding report's By vendor view (specs/008-outstanding-report/contracts/ui.md):
 * per vendor with anything outstanding, its orders per age band and its oldest approval,
 * oldest first; each vendor opens the Orders view filtered to it.
 */
export function OutstandingVendors() {
  const { params, setPage } = useListParams({});
  // Only a caller who is just a Buyer reads their own orders; said once the user is known.
  const user = useCurrentUser().data;
  const ownOnly =
    user != null && !user.roles.includes(ROLE.APPROVER) && !user.roles.includes(ROLE.ADMIN);
  const states = useQueryStates(useOutstandingVendors({ page: params.page }), {
    loadingLabel: 'Loading outstanding orders by vendor',
    isEmpty: (page) => page.items.length === 0,
    empty: { title: NOTHING_OUTSTANDING, description: 'Every approved order has been received.' },
  });
  const asOf = states.data?.asOf;

  return (
    <>
      <title>Outstanding orders by vendor · Purchase Orders</title>
      <div className={styles.header}>
        <h1>Outstanding orders</h1>
      </div>
      <ReportTabs current="vendors" />
      {ownOnly && <p className={styles.hint}>Your orders</p>}
      {asOf && <p className={styles.hint}>{asOfLine(asOf)}</p>}
      {states.view ?? (
        <>
          {states.notice}
          <div className={`${tableFrame.frame} ${tableFrame.stack}`}>
<table className={styles.lines}>
            <caption className={styles.hint}>
              {states.data.total === 1
                ? '1 vendor with outstanding orders'
                : `${formatCount(states.data.total)} vendors with outstanding orders`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Vendor</th>
                <th scope="col" className={tableFrame.number}>
Orders
</th>
                {AGE_BUCKETS.map((bucket) => (
                  <th key={bucket} scope="col" className={tableFrame.number}>
                    {AGE_BUCKET_LABELS[bucket]}
                  </th>
                ))}
                <th scope="col">Oldest approval</th>
              </tr>
            </thead>
            <tbody>
              {states.data.items.map((row) => (
                <tr key={row.vendor.id}>
                  <td data-cell="title">
                    <Link
to={`/reports/outstanding?vendorId=${row.vendor.id}`}
className={tableFrame.subtleLink}
>
                      {row.vendor.name}
                    </Link>
                    {row.vendor.status === 'INACTIVE' && ' (inactive)'}
                  </td>
                  <td className={styles.number} data-label="Orders">{formatCount(row.orderCount)}</td>
                  {AGE_BUCKETS.map((bucket) => (
                    <td key={bucket} className={styles.number} data-label={AGE_BUCKET_LABELS[bucket]}>
                      {formatCount(row.byBucket[bucket])}
                    </td>
                  ))}
                  <td data-label="Oldest approval">
                    <time dateTime={row.oldestApprovedOn}>
                      {formatShortDate(row.oldestApprovedOn)}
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
      )}
    </>
  );
}
