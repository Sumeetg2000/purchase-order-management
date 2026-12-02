import type { OrderStatus, ReceiptProgress } from '@po/contracts';
import type { BadgeTone } from '../../components/StatusBadge';

export const ORDER_STATUS_LABELS = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
} as const satisfies Record<OrderStatus, string>;

/** The status pill's colour; its words always say the status. */
export const ORDER_STATUS_TONES = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
} as const satisfies Record<OrderStatus, BadgeTone>;

/** The receipt pill's colour: in full is done, in part is still going. */
export function receiptTone(progress: ReceiptProgress): BadgeTone {
  return progress === 'FULLY_RECEIVED' ? 'success' : 'info';
}
