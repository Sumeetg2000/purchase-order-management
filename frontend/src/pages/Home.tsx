import { AGE_FILTER_OVER_30, ROLE } from '@po/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useCan } from '../auth/can';
import { useCurrentUser } from '../auth/current-user';
import { isRetryable, type ProblemLike } from '../errors/messages';
import { problemFrom } from '../errors/problem';
import { formatCount } from '../format/number';
import { classes } from '../styles/classes';
import { useApprovalCount } from './approvals/queries';
import { useOrderList } from './orders/queries';
import { useOutstandingReport } from './reports/queries';
import css from './home.module.css';

const styles = classes(css, 'cards', 'card', 'count', 'label', 'failed', 'retry');

/** A count read as a list's own total (a page of one): its value, or why it has none. */
interface Count {
  value: number | undefined;
  /** The read failed: the card says so, with Retry when a retry can help (ADR-0018). */
  failure: ProblemLike | undefined;
  retry: () => void;
}

function CountCard({ to, label, count }: { to: string; label: string; count: Count }) {
  if (count.failure) {
    return (
      <li>
        <div className={`${styles.card} ${styles.failed}`}>
          <span className={styles.label}>{label}</span>
          <span>Couldn&apos;t load</span>
          {isRetryable(count.failure.code) && (
            <button
              type="button"
              className={styles.retry}
              aria-label={`Retry ${label}`}
              onClick={count.retry}
            >
              Retry
            </button>
          )}
        </div>
      </li>
    );
  }
  return (
    <li>
      <Link to={to} className={styles.card}>
        <span className={styles.count}>
          {count.value === undefined ? '—' : formatCount(count.value)}
        </span>
        <span className={styles.label}>{label}</span>
      </Link>
    </li>
  );
}

/** A list read's total as a count. */
function countOf<T>(query: UseQueryResult<T>, value: (data: T) => number): Count {
  return {
    value: query.data === undefined ? undefined : value(query.data),
    failure: query.isError ? problemFrom(query.error) : undefined,
    retry: () => {
      void query.refetch();
    },
  };
}

const total = (page: { total: number }) => page.total;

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
  // Every band past the first: what the report's own Over 30 days filter lists.
  const overdue = useOutstandingReport(
    { ageBucket: AGE_FILTER_OVER_30, pageSize: 1 },
    { enabled: canReport },
  );

  return (
    <>
      <title>Home · Purchase Orders</title>
      <h1>Welcome</h1>
      <ul aria-label="Overview" className={styles.cards}>
        {buyer && (
          <CountCard to="/orders?status=DRAFT" label="My drafts" count={countOf(drafts, total)} />
        )}
        {approver && (
          <CountCard
            to="/approvals"
            label="Waiting for your approval"
            count={countOf(waiting, (n) => n)}
          />
        )}
        {canList && (buyer || admin) && (
          <CountCard
            to="/orders?status=PENDING_APPROVAL"
            label={buyer && !admin ? 'My orders pending approval' : 'Pending approval'}
            count={countOf(pending, total)}
          />
        )}
        {canReport && (
          <>
            <CountCard
              to="/reports/outstanding"
              label="Awaiting delivery"
              count={countOf(awaiting, total)}
            />
            <CountCard
              to={`/reports/outstanding?ageBucket=${AGE_FILTER_OVER_30}`}
              label="Outstanding over 30 days"
              count={countOf(overdue, total)}
            />
          </>
        )}
      </ul>
    </>
  );
}
