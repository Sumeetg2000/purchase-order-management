import { formatInr, toMoney } from '@po/contracts';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useCan } from '../../auth/can';
import { useCurrentUser } from '../../auth/current-user';
import { Card } from '../../components/Card';
import { StatusBadge } from '../../components/StatusBadge';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import tableCss from '../../styles/table.module.css';
import { formatPaymentTerms } from '../vendors/payment-terms';
import { VENDOR_STATUS_LABELS } from '../vendors/status';
import { ApprovalPanel } from './ApprovalPanel';
import { CancellationSection } from './CancellationSection';
import { OrderHeader, type OrderRequest } from './OrderHeader';
import { ReceiptForm } from './ReceiptForm';
import { ReceiptsSection } from './ReceiptsSection';
import { cancelledSummary, receivedLinesOf, receivedSummary } from './receipt-progress';
import { useOrder, useReceiptRecorded, type Order } from './queries';
import css from './orders.module.css';
import { useToast } from '../../components/Toasts';
import { formatCount } from '../../format/number';

const table = classes(tableCss, 'frame', 'stack', 'number');
const styles = classes(css, 'snapshot', 'summary', 'amount', 'columns');

/**
 * One order (specs/004-draft-orders/contracts/ui.md): its PO number and status pills with
 * the actions; a summary card (vendor, owner, the exact total in rupees, what was
 * received); the lines in display order; then receipts and approval steps as timelines.
 */
export function OrderDetail() {
  const { id = '' } = useParams();
  const query = useOrder(id);
  const states = useQueryStates(query, { loadingLabel: 'Loading the order' });
  // "Record receipt" on the Timeline tab comes here with the form open.
  const askedToRecord = (useLocation().state as OrderRequest | null)?.record === true;
  const [recording, setRecording] = useState(askedToRecord);
  const receiptRecorded = useReceiptRecorded();
  const toast = useToast();
  const me = useCurrentUser().data;
  const canRecord = useCan('recordReceipt');
  if (states.view) {
    return (
      <>
        <title>Order · Purchase Orders</title>
        {states.view}
      </>
    );
  }
  const order = states.data;
  const approved = order.status === 'APPROVED';
  // Receipts apply once an order is approved; a cancelled one keeps what it received.
  const receivable = approved || order.status === 'CANCELLED';
  // Only the owner records receipts, while something is still outstanding (ADR-0004).
  const mayRecord =
    canRecord &&
    approved &&
    order.owner.id === me?.id &&
    order.receiptProgress !== 'FULLY_RECEIVED';
  return (
    <>
      <title>{`${order.poNumber} · Purchase Orders`}</title>
      {states.notice}
      <OrderHeader
        order={order}
        onReload={() => {
          void query.refetch();
        }}
        recording={recording}
        onRecord={() => {
          setRecording(true);
        }}
      />
      <Card>
        <dl className={styles.summary}>
          <div>
            <dt>Vendor</dt>
            {/* A submitted order shows its vendor as submitted (ADR-0005); a draft, as it is now. */}
            <dd>
              {order.vendorSnapshot === null ? (
                <>
                  {order.vendor.name}{' '}
                  {order.vendor.status === 'INACTIVE' && (
                    <StatusBadge>{VENDOR_STATUS_LABELS.INACTIVE}</StatusBadge>
                  )}
                </>
              ) : (
                <VendorAsSubmitted snapshot={order.vendorSnapshot} />
              )}
            </dd>
          </div>
          <div>
            <dt>Raised by</dt>
            <dd>{order.owner.name}</dd>
          </div>
          <div>
            <dt>Total</dt>
            <dd className={styles.amount} data-testid="order-total">
              {formatInr(toMoney(order.total))}
            </dd>
          </div>
          {receivable && (
            <div>
              <dt>Received</dt>
              <dd>
                {order.status === 'CANCELLED'
                  ? cancelledSummary(receivedLinesOf(order.lines))
                  : receivedSummary(receivedLinesOf(order.lines))}
              </dd>
            </div>
          )}
        </dl>
      </Card>
      {mayRecord && recording && (
        <ReceiptForm
          order={order}
          onClose={() => {
            setRecording(false);
          }}
          onReload={() => {
            void query.refetch();
          }}
          onRecorded={() => {
            setRecording(false);
            toast.success(`Receipt recorded on ${order.poNumber}`);
            void receiptRecorded(order.id);
          }}
        />
      )}
      <div className={`${table.frame} ${table.stack}`}>
        <table aria-label="Lines">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col" className={table.number}>
                Quantity
              </th>
              <th scope="col" className={table.number}>
                Unit price
              </th>
              <th scope="col" className={table.number}>
                Line total
              </th>
              {receivable && (
                <>
                  <th scope="col" className={table.number}>
                    Received
                  </th>
                  <th scope="col" className={table.number}>
                    Outstanding
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.id}>
                <td data-cell="title">{line.description}</td>
                <td className={table.number} data-label="Quantity">
                  {formatCount(line.quantity)}
                </td>
                <td className={table.number} data-label="Unit price">
                  {formatInr(toMoney(line.unitPrice))}
                </td>
                <td className={table.number} data-label="Line total">
                  {formatInr(toMoney(line.lineTotal))}
                </td>
                {receivable && (
                  <>
                    <td className={table.number} data-label="Received">
                      {formatCount(line.receivedQuantity)}
                    </td>
                    <td className={table.number} data-label="Outstanding">
                      {formatCount(line.outstandingQuantity)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {order.cancellation && (
        <CancellationSection cancellation={order.cancellation} lines={order.lines} />
      )}
      {(receivable || order.approval) && (
        <div className={styles.columns}>
          {receivable && <ReceiptsSection order={order} />}
          {order.approval && <ApprovalPanel round={order.approval} />}
        </div>
      )}
    </>
  );
}

/** The vendor as the order was submitted (ADR-0005): name, contact and payment terms. */
function VendorAsSubmitted({ snapshot }: { snapshot: NonNullable<Order['vendorSnapshot']> }) {
  return (
    <div role="group" aria-label="Vendor as submitted" className={styles.snapshot}>
      <span>
        {snapshot.name} <StatusBadge>as submitted</StatusBadge>
      </span>
      <span>
        {snapshot.contactName} · {snapshot.contactEmail}
        {snapshot.contactPhone !== null && ` · ${snapshot.contactPhone}`}
      </span>
      <span>{formatPaymentTerms(snapshot.paymentTerms)}</span>
    </div>
  );
}
