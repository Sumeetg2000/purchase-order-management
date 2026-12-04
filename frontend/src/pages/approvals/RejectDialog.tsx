import { DECISION_REASON_MAX } from '@po/contracts';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { REASON_REQUIRED_MESSAGE } from '../../errors/messages';
import { reloadOrderAction, useDialogAction } from '../../hooks/useDialogAction';
import { orderSummary } from '../orders/order-summary';
import type { Order } from '../orders/queries';
import { rejectOrder } from './queries';

export interface RejectDialogProps {
  order: Order;
  onClose: () => void;
  onReload: () => void;
  onRejected: (order: Order) => void;
}

/**
 * Reject (ADR-0018 dialogs): a required reason; rejection is final and the buyer raises a
 * new order. Focus starts on Cancel.
 */
export function RejectDialog({ order, onClose, onReload, onRejected }: RejectDialogProps) {
  const action = useDialogAction({
    conflict: { close: onClose, reload: onReload, label: 'Reload order' },
  });
  return (
    <ConfirmDialog
      title={`Reject ${order.poNumber}?`}
      summary={orderSummary(order)}
      confirmLabel="Reject order"
      tone="danger"
      reason={{
        label: 'Reason',
        minLength: 1,
        maxLength: DECISION_REASON_MAX,
        required: { message: REASON_REQUIRED_MESSAGE, path: 'body.reason' },
      }}
      onConfirm={(reason = '') =>
        action.run(() => rejectOrder(order.id, order.version, reason), onRejected)
      }
      onClose={onClose}
      error={action.error}
      errorLabels={{ 'body.reason': 'Reason' }}
      errorActions={reloadOrderAction(action.error, onReload, onClose)}
    >
      <p>Rejection is final; the buyer must raise a new order.</p>
    </ConfirmDialog>
  );
}
