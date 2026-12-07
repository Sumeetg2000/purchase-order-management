import {
  formatInr,
  lineNumber,
  MONEY_PATTERN,
  oneOf,
  ORDER_AUDIT_ACTIONS,
  toMoney,
  type OrderAuditAction,
} from '@po/contracts';
import { useNavigate, useParams } from 'react-router';
import { useOrderBack } from '../../app/navigation-memory';
import { BackLink } from '../../components/BackLink';
import { PageHeader } from '../../components/PageHeader';
import { Pager } from '../../components/Pager';
import type { BadgeTone } from '../../components/StatusBadge';
import { Timeline, TimelineItem, timelineText } from '../../components/Timeline';
import { formatDate, formatDateTime } from '../../format/date';
import { ACTING_ROLE_LABELS } from '../../format/roles';
import { useListParams } from '../../hooks/useListParams';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import { OrderHeader, type OrderRequest } from './OrderHeader';
import { OrderTabs } from './OrderTabs';
import { useOrder, useOrderTimeline } from './queries';
import css from './orders.module.css';
import { formatCount } from '../../format/number';

const styles = classes(css, 'section');

const ACTION_LABELS = {
  PO_CREATED: 'Raised',
  PO_EDITED: 'Edited',
  PO_DRAFT_DELETED: 'Draft deleted',
  PO_SUBMITTED: 'Submitted',
  PO_AUTO_APPROVED: 'Auto-approved',
  APPROVAL_STEP_APPROVED: 'Approved',
  APPROVAL_STEP_REJECTED: 'Rejected',
  PO_WITHDRAWN: 'Withdrawn',
  PO_CANCELLED: 'Cancelled',
  GOODS_RECEIPT_RECORDED: 'Goods received',
} as const satisfies Record<OrderAuditAction, string>;

/** The dot beside an entry: decisions in their colours, the rest plain. */
const ACTION_TONES = {
  PO_CREATED: 'neutral',
  PO_EDITED: 'neutral',
  PO_DRAFT_DELETED: 'neutral',
  PO_SUBMITTED: 'info',
  PO_AUTO_APPROVED: 'success',
  APPROVAL_STEP_APPROVED: 'success',
  APPROVAL_STEP_REJECTED: 'danger',
  PO_WITHDRAWN: 'warning',
  PO_CANCELLED: 'danger',
  GOODS_RECEIPT_RECORDED: 'info',
} as const satisfies Record<OrderAuditAction, BadgeTone>;

/** An event a newer server records that this app doesn't name yet (x-extensible-enum). */
function actionLabel(action: string): string {
  return oneOf(ORDER_AUDIT_ACTIONS, action) ? ACTION_LABELS[action] : 'Other change';
}

type Item = NonNullable<ReturnType<typeof useOrderTimeline>['data']>['items'][number];

function actorOf({ actor }: Item): string {
  if (actor.type === 'SYSTEM') return 'System';
  const name = actor.name ?? (actor.type === 'OPERATOR' ? 'Operator' : 'Unknown user');
  const facts = [actor.email, actor.role === null ? null : ACTING_ROLE_LABELS[actor.role]];
  const shown = facts.filter((fact) => fact !== null);
  return shown.length === 0 ? name : `${name} (${shown.join(', ')})`;
}

/** An amount from an entry's details in rupees; anything else as it is. */
function rupees(value: unknown): string {
  return typeof value === 'string' && MONEY_PATTERN.test(value)
    ? formatInr(toMoney(value))
    : String(value);
}

/** "Total: ₹0.30 → ₹0.3875" for an edit, "Total: ₹0.30" for a create or a deletion. */
function totalOf({ details }: Item): string | undefined {
  const total = details['total'];
  if (typeof total === 'object' && total !== null && 'before' in total && 'after' in total) {
    return `Total: ${rupees(total.before)} → ${rupees(total.after)}`;
  }
  return total === undefined ? undefined : `Total: ${rupees(total)}`;
}

/** An audit detail's number, grouped; anything else as it was stored. */
const count = (value: unknown): string =>
  typeof value === 'number' ? formatCount(value) : String(value);

/** A receipt line entry: which line (numbered from 1), how much, and both dates. */
function receiptOf({ action, details }: Item): string[] | undefined {
  if (action !== 'GOODS_RECEIPT_RECORDED') return undefined;
  const { position, quantity, receivedBefore, receivedAfter, outstandingAfter } = details;
  const { receivedOn, recordedAt } = details;
  if (typeof position !== 'number' || typeof receivedOn !== 'string') return undefined;
  const recorded = typeof recordedAt === 'string' ? formatDateTime(recordedAt) : '';
  return [
    `Line ${String(lineNumber(position))}: ${count(quantity)} received (${count(receivedBefore)} → ${count(receivedAfter)}), ${count(outstandingAfter)} outstanding`,
    `Received on ${formatDate(receivedOn)} · recorded ${recorded}`,
  ];
}

/**
 * An order's timeline: its entries newest first and paged, each with what
 * happened, who did it in what capacity, when, and the total it left.
 */
export function OrderTimeline() {
  const { id = '' } = useParams();
  const back = useOrderBack();
  const {
    params: { page },
    setPage,
  } = useListParams({});
  const navigate = useNavigate();
  const order = useOrder(id);
  const poNumber = order.data?.poNumber;
  const states = useQueryStates(useOrderTimeline(id, page), {
    loadingLabel: 'Loading the timeline',
    isEmpty: (data) => data.items.length === 0,
    empty: { title: 'No entries yet', description: 'Changes to this order appear here.' },
  });

  return (
    <>
      <title>{`${poNumber ?? 'Order'} timeline · Purchase Orders`}</title>
      {/* The same header as Details: the pills and actions stay put when the tab changes. */}
      {order.data ? (
        <OrderHeader
          order={order.data}
          onReload={() => {
            void order.refetch();
          }}
          onRecord={() => {
            const record: OrderRequest = { record: true };
            void navigate(`/orders/${id}`, { state: record });
          }}
        />
      ) : (
        <>
          <PageHeader back={<BackLink {...back} />} title="Order timeline" />
          <OrderTabs id={id} />
        </>
      )}
      {states.view ?? (
        <>
          {states.notice}
          <div className={styles.section}>
            <Timeline aria-label="Order timeline">
              {states.data.items.map((item) => {
                const total = totalOf(item);
                const receipt = receiptOf(item);
                const tone = oneOf(ORDER_AUDIT_ACTIONS, item.action)
                  ? ACTION_TONES[item.action]
                  : 'neutral';
                return (
                  <TimelineItem key={item.id} tone={tone}>
                    <h2>{actionLabel(item.action)}</h2>
                    <p className={timelineText.meta}>
                      {actorOf(item)} ·{' '}
                      <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                    </p>
                    {total && <p>{total}</p>}
                    {receipt?.map((text) => (
                      <p key={text}>{text}</p>
                    ))}
                  </TimelineItem>
                );
              })}
            </Timeline>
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
