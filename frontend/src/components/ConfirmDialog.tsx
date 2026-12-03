import { useId, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  FieldError,
  Heading,
  Label,
  Modal,
  ModalOverlay,
  TextArea,
  TextField,
} from 'react-aria-components';
import type { FailureLike, FormFields } from '../errors/messages';
import { failureFrom } from '../errors/problem';
import { classes } from '../styles/classes';
import controlsCss from '../styles/controls.module.css';
import css from './ConfirmDialog.module.css';
import { ErrorState } from './ErrorState';

const styles = classes(
  css,
  'overlay',
  'modal',
  'dialog',
  'summary',
  'body',
  'warning',
  'reason',
  'actions',
);
const controls = classes(controlsCss, 'button', 'primary', 'danger');

/** One fact in the summary block: what it is, and its value (shown in bold). */
export interface SummaryItem {
  label: string;
  value: ReactNode;
}

export interface ConfirmDialogProps {
  /** A question naming the action and its subject: "Cancel PO-2026-27-000123?" */
  title: string;
  /** The subject's key facts, in an inset block above the consequence. */
  summary?: readonly SummaryItem[];
  /** The consequence: one short line, unless the action needs a little more. */
  children?: ReactNode;
  /** A warning the user must see before confirming, in a warning box. */
  warning?: ReactNode;
  /** The action, e.g. "Cancel order". Never "OK" or "Yes" (a lint rule checks literals). */
  confirmLabel: string;
  /** The safe button, which closes the dialog and has the initial focus: "Cancel". */
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  /**
   * When set, a reason field: required unless `optional`, and confirm stays disabled until
   * it is valid. An optional reason left blank is passed as "".
   */
  reason?: {
    label: string;
    minLength: number;
    maxLength: number;
    optional?: boolean;
    /**
     * With it, confirm stays pressable: a blank required reason marks the field invalid
     * and says this at the field, as does the server refusing `path` as REQUIRED or
     * TOO_SHORT. Without it, confirm stays disabled until the reason is valid.
     */
    required?: { message: string; path: string };
  };
  /** Keeps confirm disabled, e.g. until the dialog's own choice is made or its data loads. */
  confirmDisabled?: boolean;
  /** Called once per press, with the trimmed reason when one is required. */
  onConfirm: (reason?: string) => Promise<unknown>;
  /** Escape, an outside click and the safe button call it, except while pending. */
  onClose: () => void;
  /**
   * Shown inside the dialog with its mapped message and next step. A rejected onConfirm is
   * shown the same way when the caller passes no error.
   */
  error?: FailureLike | undefined;
  /** Labels for the dialog's fields, so a field error names the field it is about. */
  errorLabels?: FormFields['labels'];
  /** The dialog's own words for a problem, by its code (e.g. cancel's SELF_APPROVAL). */
  errorMessageFor?: FormFields['messageFor'];
  /** The dialog's own words for one field error, when it knows more (e.g. a date). */
  errorFieldText?: FormFields['fieldText'];
  /** Extra actions for the error, such as reloading after a version conflict. */
  errorActions?: readonly { label: string; onPress: () => void }[];
}

/** Whether a slot has something to show: `{cond && <p/>}` gives false when it hasn't. */
const shown = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false && node !== '';

/**
 * The one confirmation dialog (ADR-0018, contracts/ui-components.md). Render it to open
 * it; the caller unmounts it on close. Focus starts on the safe button, is trapped inside
 * and returns to the trigger.
 */
export function ConfirmDialog({
  title,
  summary = [],
  children,
  warning,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  reason,
  confirmDisabled = false,
  onConfirm,
  onClose,
  error,
  errorLabels,
  errorMessageFor,
  errorFieldText,
  errorActions = [],
}: ConfirmDialogProps) {
  const id = useId();
  const summaryId = `${id}-summary`;
  const bodyId = `${id}-body`;
  const warningId = `${id}-warning`;
  const hasBody = shown(children);
  const hasWarning = shown(warning);
  const describedBy = [summary.length > 0 && summaryId, hasBody && bodyId, hasWarning && warningId]
    .filter(Boolean)
    .join(' ');
  const [reasonText, setReasonText] = useState('');
  const [pending, setPending] = useState(false);
  // A rejected onConfirm, shown inside the dialog until the next attempt.
  const [failure, setFailure] = useState<FailureLike | undefined>();
  // The state update lands after the event, so a ref stops a second press of a double
  // click from calling onConfirm again.
  const pendingRef = useRef(false);

  // A blank required reason the user tried to confirm, and a server refusal of the reason
  // not yet answered by an edit (reason.required only).
  const [blankTried, setBlankTried] = useState(false);
  const [editedSinceError, setEditedSinceError] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const shownError = error ?? failure;
  const trimmed = reasonText.trim();
  const reasonValid =
    !reason ||
    (reason.optional === true && trimmed.length === 0) ||
    (trimmed.length >= reason.minLength && trimmed.length <= reason.maxLength);
  const required = reason?.required;
  const serverRefusedReason =
    required !== undefined &&
    shownError?.problem.code === 'VALIDATION_FAILED' &&
    (shownError.problem.details ?? []).length > 0 &&
    (shownError.problem.details ?? []).every(
      (d) => d.path === required.path && (d.code === 'REQUIRED' || d.code === 'TOO_SHORT'),
    );
  const reasonInvalid =
    required !== undefined &&
    ((blankTried && !reasonValid) || (serverRefusedReason && !editedSinceError));

  const confirm = async () => {
    if (pendingRef.current || confirmDisabled) return;
    if (!reasonValid) {
      if (required) {
        setBlankTried(true);
        reasonRef.current?.focus();
      }
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setFailure(undefined);
    setEditedSinceError(false);
    try {
      await onConfirm(reason ? trimmed : undefined);
    } catch (error) {
      // Never an unhandled rejection: the dialog stays open and says what happened.
      setFailure(failureFrom(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <ModalOverlay
      isOpen
      isDismissable={!pending}
      isKeyboardDismissDisabled={pending}
      onOpenChange={(open) => {
        if (!open && !pendingRef.current) onClose();
      }}
      className={styles.overlay}
    >
      <Modal className={styles.modal}>
        <Dialog
          role="alertdialog"
          {...(describedBy ? { 'aria-describedby': describedBy } : {})}
          className={styles.dialog}
        >
          <Heading slot="title">{title}</Heading>
          {summary.length > 0 && (
            <dl id={summaryId} className={styles.summary}>
              {summary.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {hasBody && (
            <div id={bodyId} className={styles.body}>
              {children}
            </div>
          )}
          {hasWarning && (
            <div id={warningId} role="note" className={styles.warning}>
              {warning}
            </div>
          )}
          {reason && (
            <TextField
              className={styles.reason}
              value={reasonText}
              onChange={(text) => {
                setReasonText(text);
                setEditedSinceError(true);
              }}
              maxLength={reason.maxLength}
              isDisabled={pending}
              isRequired={reason.optional !== true}
              isInvalid={reasonInvalid}
            >
              <Label>{reason.label}</Label>
              <TextArea ref={reasonRef} rows={3} />
              {required && <FieldError>{required.message}</FieldError>}
            </TextField>
          )}
          {shownError && !serverRefusedReason && (
            <ErrorState
              {...shownError}
              labels={errorLabels}
              messageFor={errorMessageFor}
              fieldText={errorFieldText}
            />
          )}
          <div className={styles.actions}>
            {errorActions.map((action) => (
              <Button
                key={action.label}
                className={controls.button}
                onPress={action.onPress}
                isDisabled={pending}
              >
                {action.label}
              </Button>
            ))}
            <Button
              // ADR-0018: focus starts on the safe button. This is focus management inside
              // a dialog the user just opened, not a page taking focus on load.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              className={controls.button}
              onPress={onClose}
              isDisabled={pending}
            >
              {cancelLabel}
            </Button>
            <Button
              className={tone === 'danger' ? controls.danger : controls.primary}
              onPress={() => void confirm()}
              isDisabled={pending || (!reasonValid && !required) || confirmDisabled}
            >
              {pending ? `${confirmLabel}…` : confirmLabel}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
