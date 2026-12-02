import { ROLE } from '@po/contracts';
import { Link } from 'react-router';
import { useCan } from '../auth/can';
import { useCurrentUser } from '../auth/current-user';
import { classes } from '../styles/classes';
import { useApprovalCount } from './approvals/queries';
import { useOrderList } from './orders/queries';
import { useOutstandingReport } from './reports/queries';
import css from './home.module.css';

const styles = classes(css, 'cards', 'card', 'count', 'label');

/** A count: a list's own total, read as a page of one; undefined while loading or failed. */
type Count = number | undefined;

function CountCard({ to, label, count }: { to: string; label: string; count: Count }) {
  const shown = count === undefined ? '—' : String(count);
  return (
    <li>
      <Link to={to} className={styles.card}>
        <span className={styles.count}>{shown}</span>
        <span className={styles.label}>{label}</span>
      </Link>
    </li>
  );
}

function totalOf(query: { data?: { total: number } | undefined }): Count {
  return query.data?.total;
}

/** Orders approved more than 30 days ago that are still outstanding: three age bands. */
function useOverThirtyDays(enabled: boolean): Count {
  const options = { enabled };
  const bands = [
    useOutstandingReport({ ageBucket: 'DAYS_31_60', pageSize: 1 }, options),
    useOutstandingReport({ ageBucket: 'DAYS_61_90', pageSize: 1 }, options),
    useOutstandingReport({ ageBucket: 'OVER_90', pageSize: 1 }, options),
  ];
  const totals = bands.map((band) => band.data?.total);
  if (totals.some((total) => total === undefined)) return undefined;
  return totals.reduce<number>((all, total) => all + (total ?? 0), 0);
}

/**
 * Home: what needs attention, by role, each count linking to the list it counts. Buyers see
 * their drafts and orders pending approval, Approvers the orders waiting for them, Admins
 * every pending order; everyone with a role sees what is still to be delivered.
 */
export function Home() {
  const roles = useCurrentUser().data?.roles ?? [];
  const buyer = roles.includes(ROLE.BUYER);
  const approver = roles.includes(ROLE.APPROVER);
  const admin = roles.includes(ROLE.ADMIN);
  const canList = useCan('listOrders');
  const canReport = useCan('listOutstandingOrders');
  const drafts = useOrderList({ status: 'DRAFT', pageSize: 1 }, { enabled: buyer });
  const pending = useOrderList(
    { status: 'PENDING_APPROVAL', pageSize: 1 },
    { enabled: canList && (buyer || admin) },
  );
  const waiting = useApprovalCount(approver);
  const awaiting = useOutstandingReport({ pageSize: 1 }, { enabled: canReport });
  const overdue = useOverThirtyDays(canReport);

  return (
    <>
      <title>Home · Purchase Orders</title>
      <h1>Welcome</h1>
      <ul aria-label="Overview" className={styles.cards}>
        {buyer && <CountCard to="/orders?status=DRAFT" label="My drafts" count={totalOf(drafts)} />}
        {approver && (
          <CountCard to="/approvals" label="Waiting for your approval" count={waiting.data} />
        )}
        {canList && (buyer || admin) && (
          <CountCard
            to="/orders?status=PENDING_APPROVAL"
            label={buyer && !admin ? 'My orders pending approval' : 'Pending approval'}
            count={totalOf(pending)}
          />
        )}
        {canReport && (
          <>
            <CountCard
              to="/reports/outstanding"
              label="Awaiting delivery"
              count={totalOf(awaiting)}
            />
            <CountCard to="/reports/outstanding" label="Outstanding over 30 days" count={overdue} />
          </>
        )}
      </ul>
    </>
  );
}
