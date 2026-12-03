import { formatInr, toMoney } from '@po/contracts';
import type { SummaryItem } from '../../components/ConfirmDialog';
import type { Order } from './queries';

/**
 * An order in a confirmation dialog's summary block (ADR-0018): its PO number, its vendor
 * (as submitted, once submitted) and its total.
 */
export function orderSummary(
  order: Pick<Order, 'poNumber' | 'vendor' | 'vendorSnapshot' | 'total'>,
): SummaryItem[] {
  return [
    { label: 'Order', value: order.poNumber },
    { label: 'Vendor', value: order.vendorSnapshot?.name ?? order.vendor.name },
    { label: 'Total', value: formatInr(toMoney(order.total)) },
  ];
}
