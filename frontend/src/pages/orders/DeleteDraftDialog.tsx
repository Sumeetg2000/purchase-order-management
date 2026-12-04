import { DELETE_REASON_MAX, etagFor } from '@po/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api } from '../../api/app-client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { reloadOrderAction, useDialogAction } from '../../hooks/useDialogAction';
import { orderSummary } from './order-summary';
import { ORDERS_KEY, type Order } from './queries';
import { useToast } from '../../components/Toasts';

export interface DeleteDraftDialogProps {
  order: Order;
  onClose: () => void;
  /** Rereads the order, for Reload order when the draft changed or is gone. */
  onReload: () => void;
}

/**
 * Delete draft (contracts/ui.md, ADR-0018 dialogs): the draft, its vendor and total, and
 * that deleting it is permanent, history included; an optional reason; focus starts on
 * Cancel. On success the order is gone, so the page moves to the orders list.
 */
export function DeleteDraftDialog({ order, onClose, onReload }: DeleteDraftDialogProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const action = useDialogAction({
    conflict: { close: onClose, reload: onReload, label: 'Reload order' },
  });
  const toast = useToast();

  const confirm = (reason?: string) =>
    action.run(
      () =>
        api.DELETE('/orders/{id}', {
          params: { path: { id: order.id }, header: { 'If-Match': etagFor(order.version) } },
          ...(reason ? { body: { reason } } : {}),
        }),
      () => {
        queryClient.removeQueries({ queryKey: [...ORDERS_KEY, 'order', order.id] });
        void queryClient.invalidateQueries({ queryKey: [...ORDERS_KEY, 'list'] });
        toast.success(`${order.poNumber} deleted`);
        void navigate('/orders');
      },
    );

  return (
    <ConfirmDialog
      title={`Delete draft ${order.poNumber}?`}
      summary={orderSummary(order)}
      confirmLabel="Delete draft"
      tone="danger"
      reason={{
        label: 'Reason (optional)',
        minLength: 1,
        maxLength: DELETE_REASON_MAX,
        optional: true,
      }}
      onConfirm={confirm}
      onClose={onClose}
      error={action.error}
      errorLabels={{ 'body.reason': 'Reason' }}
      errorActions={reloadOrderAction(action.error, onReload, onClose)}
    >
      <p>This permanently deletes the draft and its history.</p>
    </ConfirmDialog>
  );
}
