import { DECISION_REASON_MAX } from '@po/contracts';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { REASON_REQUIRED_MESSAGE } from '../../errors/messages';
import { reloadOrderAction, useDialogAction } from '../../hooks/useDialogAction';
import { orderSummary } from './order-summary';
import { withdrawOrder, type Order } from './queries';

export interface WithdrawDialogProps {
  order: Order;
  onClose: () => void;
  onReload: () => void;
  onWithdrawn: (order: Order) => void;
}

/**
 * Withdraw pending order (ADR-0018 dialogs): a required reason; the order returns to Draft
 * and approval starts again on resubmit. Focus starts on Cancel.
 */
export function WithdrawDialog({ order, onClose, onReload, onWithdrawn }: WithdrawDialogProps) {
  const action = useDialogAction({
    conflict: { close: onClose, reload: onReload, label: 'Reload order' },
  });
  return (
    <ConfirmDialog
      title={`Withdraw ${order.poNumber}?`}
      summary={orderSummary(order)}
      confirmLabel="Withdraw order"
      reason={{
        label: 'Reason',
        minLength: 1,
        maxLength: DECISION_REASON_MAX,
        required: { message: REASON_REQUIRED_MESSAGE, path: 'body.reason' },
      }}
      onConfirm={(reason = '') =>
        action.run(() => withdrawOrder(order.id, order.version, reason), onWithdrawn)
      }
      onClose={onClose}
      error={action.error}
      errorLabels={{ 'body.reason': 'Reason' }}
      errorActions={reloadOrderAction(action.error, onReload, onClose)}
    >
      <p>It returns to Draft, and approval starts again when you resubmit.</p>
    </ConfirmDialog>
  );
}
