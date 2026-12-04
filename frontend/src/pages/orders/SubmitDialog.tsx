import { formatInr, moneyAbove, toMoney } from '@po/contracts';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { reloadOrderAction, useDialogAction } from '../../hooks/useDialogAction';
import { orderSummary } from './order-summary';
import { submitOrder, useApprovalPolicy, type ApprovalPolicy, type Order } from './queries';

export interface SubmitDialogProps {
  order: Order;
  onClose: () => void;
  /** Rereads the order, for Reload order when it changed or is gone. */
  onReload: () => void;
  /** The order as the server routed it: the page shows the actual outcome. */
  onSubmitted: (order: Order) => void;
}

/**
 * What the published policy says will happen; the server's routing is what counts. Until
 * the policy is read, or if it can't be, approval is decided on submit.
 */
function expectedOutcome(
  order: Order,
  policy: { data?: ApprovalPolicy | undefined; isError: boolean },
): string {
  const lowest = policy.isError ? undefined : policy.data?.tiers[0];
  if (!lowest) return 'Approval is decided when you submit.';
  const threshold = toMoney(lowest.threshold);
  if (!moneyAbove(toMoney(order.total), threshold)) {
    return `Approved automatically: at or below ${formatInr(threshold)}.`;
  }
  return "Goes to approval. You can withdraw it while it's pending.";
}

/**
 * Submit order (specs/005-submit-approve/contracts/ui.md, ADR-0018): the order, vendor and
 * saved total, and the expected outcome from GET /approval-policy. Focus starts on Cancel.
 */
export function SubmitDialog({ order, onClose, onReload, onSubmitted }: SubmitDialogProps) {
  const policy = useApprovalPolicy();
  const action = useDialogAction({
    conflict: { close: onClose, reload: onReload, label: 'Reload order' },
  });
  const confirm = () => action.run(() => submitOrder(order.id, order.version), onSubmitted);
  return (
    <ConfirmDialog
      title={`Submit ${order.poNumber}?`}
      summary={orderSummary(order, { poNumber: false })}
      confirmLabel="Submit order"
      onConfirm={confirm}
      onClose={onClose}
      error={action.error}
      errorActions={reloadOrderAction(action.error, onReload, onClose)}
    >
      <p>{expectedOutcome(order, policy)}</p>
    </ConfirmDialog>
  );
}
