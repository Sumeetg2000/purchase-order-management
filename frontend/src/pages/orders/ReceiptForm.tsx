import { lineNumber, RECEIPT_NOTE_MAX, RECEIPT_TIME_ZONE } from '@po/contracts';
import { useId, useRef, useState } from 'react';
import { DateField } from '../../components/DateField';
import { formatDate } from '../../format/date';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import { ReceiptDialog, type ReceiptLinePlan } from './ReceiptDialog';
import type { Order } from './queries';
import css from './orders.module.css';
import tableFrameCss from '../../styles/table.module.css';
import { formatCount } from '../../format/number';

const controls = classes(controlsCss, 'button', 'primary');
const styles = classes(
  css,
  'lines',
  'number',
  'hint',
  'section',
  'receiptField',
  'noteField',
  'fieldError',
  'actions',
);
const tableFrame = classes(tableFrameCss, 'frame', 'stack', 'number', 'subtleLink');

const INDIA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: RECEIPT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** A moment's calendar date in India (`YYYY-MM-DD`): receipt dates are India dates. */
const indiaDate = (at: Date): string => INDIA_DATE.format(at);

export interface ReceiptFormProps {
  order: Order;
  onClose: () => void;
  onReload: () => void;
  onRecorded: () => void;
}

/**
 * Record receipt (contracts/ui.md): one quantity per line still to come (blank: not in
 * this delivery), the receipt date (today in India by default, from the approval date to
 * today) and an optional note. Continue opens the dialog, which says what the receipt does
 * and sends it.
 */
export function ReceiptForm({ order, onClose, onReload, onRecorded }: ReceiptFormProps) {
  const today = indiaDate(new Date());
  const approvedOn = order.approvedAt === null ? today : indiaDate(new Date(order.approvedAt));
  const open = order.lines
    .map((line, position) => ({ line, position }))
    .filter(({ line }) => line.outstandingQuantity > 0);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [receivedOn, setReceivedOn] = useState(today);
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [exceeding, setExceeding] = useState<ReadonlySet<string>>(new Set());
  const [blank, setBlank] = useState(false);
  const blankId = useId();
  const [dateRefused, setDateRefused] = useState(false);
  const dateErrorId = useId();
  const dateOk = receivedOn !== '' && approvedOn <= receivedOn && receivedOn <= today;
  const firstQuantity = useRef<HTMLInputElement>(null);
  const noteId = useId();

  const plan: ReceiptLinePlan[] = open.flatMap(({ line, position }) => {
    const quantity = Number(quantities[line.id] ?? '');
    return Number.isInteger(quantity) && quantity > 0
      ? [
          {
            lineId: line.id,
            position,
            quantity,
            receivedSoFar: line.receivedQuantity,
            outstandingAfter: line.outstandingQuantity - quantity,
          },
        ]
      : [];
  });
  const trimmedNote = note.trim();

  return (
    <>
      <form
        aria-label="Record receipt"
        className={styles.section}
        onSubmit={(event) => {
          event.preventDefault();
          if (!dateOk) {
            setDateRefused(true);
            return;
          }
          if (plan.length > 0) {
            setConfirming(true);
            return;
          }
          setBlank(true);
          firstQuantity.current?.focus();
        }}
      >
        <h2>Record receipt</h2>
        <p className={styles.hint}>
          Enter what arrived. Leave a line blank if it wasn't in this delivery.
        </p>
        <div className={`${tableFrame.frame} ${tableFrame.stack}`}>
          <table className={styles.lines} aria-label="Lines to receive">
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col" className={tableFrame.number}>
                  Outstanding
                </th>
                <th scope="col">Quantity received</th>
              </tr>
            </thead>
            <tbody>
              {open.map(({ line, position }, index) => {
                const label = `Line ${String(lineNumber(position))}, ${line.description}: quantity received (${formatCount(line.outstandingQuantity)} outstanding)`;
                return (
                  <tr key={line.id}>
                    <td data-cell="title">
                      Line {lineNumber(position)}: {line.description}
                    </td>
                    <td className={styles.number} data-label="Outstanding">
                      {formatCount(line.outstandingQuantity)}
                    </td>
                    <td data-cell="field" data-label="Quantity received">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={line.outstandingQuantity}
                        step={1}
                        ref={index === 0 ? firstQuantity : undefined}
                        aria-label={label}
                        aria-invalid={blank || exceeding.has(line.id) ? true : undefined}
                        aria-describedby={blank ? blankId : undefined}
                        value={quantities[line.id] ?? ''}
                        onChange={(event) => {
                          const value = event.target.value;
                          setQuantities((was) => ({ ...was, [line.id]: value }));
                          setBlank(false);
                          // A corrected line is no longer the one the server refused.
                          setExceeding((was) => {
                            if (!was.has(line.id)) return was;
                            const rest = new Set(was);
                            rest.delete(line.id);
                            return rest;
                          });
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <DateField
          label="Receipt date"
          className={styles.receiptField}
          name="receivedOn"
          min={approvedOn}
          max={today}
          isRequired
          isInvalid={dateRefused && !dateOk ? true : undefined}
          aria-describedby={dateRefused && !dateOk ? dateErrorId : undefined}
          value={receivedOn === '' ? undefined : receivedOn}
          onChange={(date) => {
            setReceivedOn(date ?? '');
          }}
        />
        {dateRefused && !dateOk && (
          <p id={dateErrorId} role="alert" className={styles.fieldError}>
            Enter a receipt date from {formatDate(approvedOn)} to today.
          </p>
        )}
        <p className={`${styles.receiptField} ${styles.noteField}`}>
          <label htmlFor={noteId}>Note (optional)</label>
          <textarea
            id={noteId}
            maxLength={RECEIPT_NOTE_MAX}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </p>
        <p className={styles.actions}>
          {blank && (
            <span id={blankId} role="alert" className={styles.fieldError}>
              Enter a quantity for at least one line.
            </span>
          )}{' '}
          <button type="submit" className={controls.primary}>
            Continue
          </button>{' '}
          <button type="button" className={controls.button} onClick={onClose}>
            Cancel
          </button>
        </p>
      </form>
      {confirming && (
        <ReceiptDialog
          order={order}
          plan={plan}
          body={{
            receivedOn,
            ...(trimmedNote === '' ? {} : { note: trimmedNote }),
            lines: plan.map(({ lineId, quantity }) => ({ lineId, quantity })),
          }}
          onClose={() => {
            setConfirming(false);
          }}
          onReload={onReload}
          onExceeded={(lineIds) => {
            setExceeding(new Set(lineIds));
          }}
          onRecorded={() => {
            setConfirming(false);
            onRecorded();
          }}
        />
      )}
    </>
  );
}
