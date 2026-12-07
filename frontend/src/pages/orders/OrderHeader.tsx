import {
  ORDER_OWNER_CANNOT_ACT_LABEL,
  ORDER_OWNER_INACTIVE_APPROVED_MARKER,
  ORDER_OWNER_INACTIVE_CANCEL_HINT,
} from '@po/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useCan } from '../../auth/can';
import { useCurrentUser } from '../../auth/current-user';
import { useOrderBack } from '../../app/navigation-memory';
import { BackLink } from '../../components/BackLink';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toasts';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import { ApproveDialog } from '../approvals/ApproveDialog';
import { RejectDialog } from '../approvals/RejectDialog';
import { useRefreshApprovals } from '../approvals/queries';
import { CancelDialog } from './CancelDialog';
import { DeleteDraftDialog } from './DeleteDraftDialog';
import { OrderTabs } from './OrderTabs';
import { receiptBadge } from './receipt-progress';
import { orderKey, useOrderSaved, type Order } from './queries';
import { SubmitDialog } from './SubmitDialog';
import { WithdrawDialog } from './WithdrawDialog';
import { ORDER_STATUS_LABELS, ORDER_STATUS_TONES, receiptTone } from './status';
import css from './orders.module.css';

const controls = classes(controlsCss, 'button', 'primary', 'danger');
const styles = classes(css, 'notice');

/** What a page asks of the order's header through the location (from another page). */
export interface OrderRequest {
  /** The editor's "Withdraw": a pending order's stale save opens the withdraw dialog. */
  withdraw?: boolean;
  /** "Record receipt" from the Timeline tab opens the receipt form on Details. */
  record?: boolean;
}

/** What submitting did, in words: the server's routing, not the dialog's expectation. */
function submittedNotice(order: Order): string {
  return order.status === 'APPROVED'
    ? `${order.poNumber} submitted and approved automatically`
    : `${order.poNumber} submitted. It is waiting for approval`;
}

interface OrderHeaderProps {
  order: Order;
  onReload: () => void;
  /** Opens the receipt form; hidden while it is open. */
  onRecord: () => void;
  recording?: boolean;
}

/**
 * The top of an order, the same on every tab: its PO number with the status pills, the
 * actions the caller may take with their dialogs, then the tabs.
 */
export function OrderHeader({ order, onReload, onRecord, recording = false }: OrderHeaderProps) {
  const toast = useToast();
  const back = useOrderBack();
  const [deleting, setDeleting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // A request is cleared once read, so a refresh or Back doesn't act on it again.
  const location = useLocation();
  const navigate = useNavigate();
  const asked = location.state as OrderRequest | null;
  const [withdrawing, setWithdrawing] = useState(asked?.withdraw === true);
  const askedSomething = asked?.withdraw === true || asked?.record === true;
  // Clears the request in place (same path, query and hash), so a refresh doesn't reopen it.
  useEffect(() => {
    if (askedSomething) {
      void navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { replace: true, state: null },
      );
    }
  }, [askedSomething, location.pathname, location.search, location.hash, navigate]);
  const queryClient = useQueryClient();
  const refreshApprovals = useRefreshApprovals();
  const savedOrder = useOrderSaved();
  // The timeline gains an entry with every action, whichever tab it was taken on.
  const saved = (next: Order) => {
    savedOrder(next);
    void queryClient.invalidateQueries({ queryKey: [...orderKey(next.id), 'timeline'] });
  };
  const me = useCurrentUser().data;
  const canEdit = useCan('editOrder');
  const canDelete = useCan('deleteOrder');
  const canSubmit = useCan('submitOrder');
  const canApprove = useCan('approveOrder');
  const canReject = useCan('rejectOrder');
  const canWithdraw = useCan('withdrawOrder');
  const canCancel = useCan('cancelOrder');
  const canRecord = useCan('recordReceipt');

  const ownDraft = order.status === 'DRAFT' && order.owner.id === me?.id;
  const pending = order.status === 'PENDING_APPROVAL';
  // Never on one's own order (ADR-0004), nor while its owner can't act (ADR-0001).
  const mayApprove = canApprove && pending && order.owner.id !== me?.id && order.ownerCanAct;
  // Reject stays open when the owner can't act: it is how such an order is closed.
  const mayReject = canReject && pending && order.owner.id !== me?.id;
  const mayWithdraw = canWithdraw && pending && order.owner.id === me?.id;
  // An Approver cancels an approved order they don't own (ADR-0001 T10, ADR-0004).
  const approved = order.status === 'APPROVED';
  // Nothing left to receive: a fully received order is never cancelled (ADR-0001 T10).
  const fullyReceived = order.receiptProgress === 'FULLY_RECEIVED';
  const mayCancel = canCancel && approved && !fullyReceived && order.owner.id !== me?.id;
  const progressBadge = receiptBadge(order.status, order.receiptProgress);
  // Only the owner records receipts, while something is still outstanding (ADR-0004).
  const mayRecord = canRecord && approved && order.owner.id === me?.id && !fullyReceived;
  // A cancelled order says so once: its receipt words already name the status.
  const statusPill =
    order.status === 'CANCELLED' && progressBadge !== undefined ? undefined : (
      <StatusBadge tone={ORDER_STATUS_TONES[order.status]}>
        {ORDER_STATUS_LABELS[order.status]}
      </StatusBadge>
    );

  const actions = (
    <>
      {mayRecord && !recording && (
        <button
          type="button"
          className={controls.primary}
          onClick={() => {
            onRecord();
          }}
        >
          Record receipt
        </button>
      )}
      {canEdit && ownDraft && (
        <Link to={`/orders/${order.id}/edit`} className={controls.button}>
          Edit
        </Link>
      )}
      {canSubmit && ownDraft && (
        <button
          type="button"
          className={controls.primary}
          onClick={() => {
            setSubmitting(true);
          }}
        >
          Submit
        </button>
      )}
      {mayApprove && (
        <button
          type="button"
          className={controls.primary}
          onClick={() => {
            setApproving(true);
          }}
        >
          Approve
        </button>
      )}
      {mayReject && (
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            setRejecting(true);
          }}
        >
          Reject
        </button>
      )}
      {mayWithdraw && (
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            setWithdrawing(true);
          }}
        >
          Withdraw
        </button>
      )}
      {mayCancel && (
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            setCancelling(true);
          }}
        >
          Cancel order
        </button>
      )}
      {canDelete && ownDraft && (
        <button
          type="button"
          className={controls.danger}
          onClick={() => {
            setDeleting(true);
          }}
        >
          Delete draft
        </button>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        back={<BackLink {...back} />}
        title={order.poNumber}
        status={
          <>
            {statusPill}
            {progressBadge && (
              <StatusBadge
                tone={
                  statusPill ? receiptTone(order.receiptProgress) : ORDER_STATUS_TONES[order.status]
                }
              >
                {progressBadge}
              </StatusBadge>
            )}
            {pending && !order.ownerCanAct && (
              <StatusBadge tone="warning">{ORDER_OWNER_CANNOT_ACT_LABEL}</StatusBadge>
            )}
          </>
        }
        actions={actions}
      />
      {/* ADR-0004 S5, extended 2026-11-20: cancelling is how such an order is closed. */}
      {approved && !order.ownerCanAct && !fullyReceived && (
        <p className={styles.notice}>
          <span>{ORDER_OWNER_INACTIVE_APPROVED_MARKER}</span>
          {mayCancel && (
            <>
              {' '}
              <span>{ORDER_OWNER_INACTIVE_CANCEL_HINT}</span>
            </>
          )}
        </p>
      )}
      <OrderTabs id={order.id} />
      {cancelling && (
        <CancelDialog
          order={order}
          onClose={() => {
            setCancelling(false);
          }}
          onReload={onReload}
          onCancelled={(closed) => {
            saved(closed);
            setCancelling(false);
            toast.success(`${closed.poNumber} cancelled`);
          }}
        />
      )}
      {submitting && (
        <SubmitDialog
          order={order}
          onClose={() => {
            setSubmitting(false);
          }}
          onReload={onReload}
          onSubmitted={(routed) => {
            saved(routed);
            void refreshApprovals();
            setSubmitting(false);
            toast.success(submittedNotice(routed));
          }}
        />
      )}
      {rejecting && (
        <RejectDialog
          order={order}
          onClose={() => {
            setRejecting(false);
          }}
          onReload={onReload}
          onRejected={(decided) => {
            saved(decided);
            void refreshApprovals();
            setRejecting(false);
            toast.success(`${decided.poNumber} rejected`);
          }}
        />
      )}
      {withdrawing && mayWithdraw && (
        <WithdrawDialog
          order={order}
          onClose={() => {
            setWithdrawing(false);
          }}
          onReload={onReload}
          onWithdrawn={(draft) => {
            saved(draft);
            void refreshApprovals();
            setWithdrawing(false);
            toast.success(`${draft.poNumber} withdrawn. It is a draft again`);
          }}
        />
      )}
      {approving && (
        <ApproveDialog
          order={order}
          onClose={() => {
            setApproving(false);
          }}
          onReload={onReload}
          onApproved={(decided) => {
            saved(decided);
            void refreshApprovals();
            setApproving(false);
            toast.success(
              decided.status === 'APPROVED'
                ? `${decided.poNumber} approved`
                : `${decided.poNumber}: step approved. The next step waits`,
            );
          }}
        />
      )}
      {deleting && (
        <DeleteDraftDialog
          order={order}
          onClose={() => {
            setDeleting(false);
          }}
          onReload={onReload}
        />
      )}
    </>
  );
}
