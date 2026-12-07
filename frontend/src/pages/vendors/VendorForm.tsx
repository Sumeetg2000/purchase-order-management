import {
  CONTACT_NAME_MAX,
  CONTACT_PHONE_MAX,
  EMAIL_MAX_LENGTH,
  PAYMENT_TERM_TYPES,
  etagFor,
  VENDOR_NAME_MAX,
  type PaymentTermType,
} from '@po/contracts';
import { useState, type SyntheticEvent } from 'react';
import {
  FieldError,
  Input,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
  TextField,
} from 'react-aria-components';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../../api/app-client';
import { useSectionBack, type Back } from '../../app/navigation-memory';
import { BackLink } from '../../components/BackLink';
import type { paths } from '../../api/schema';
import { failureMessage, fieldFailure, type ApiFailure } from '../../api/submit';
import { messageFor } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { useQueryStates } from '../../hooks/useQueryStates';
import { hasChanged } from '../../forms/changed';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import { PAYMENT_TERM_LABELS } from './payment-terms';
import { useVendor, useVendorSaved, type Vendor } from './queries';
import css from './vendors.module.css';
import { useFailureToast, useToast } from '../../components/Toasts';
import { SubmitButton } from '../../components/SubmitButton';
import { useFocusFirstError } from '../../hooks/useFocusFirstError';

const styles = classes(css, 'form', 'field', 'fieldError', 'radios', 'actions');
const controls = classes(controlsCss, 'button', 'primary');

/** The form's text, field by field; numbers stay text until sent. */
interface Draft {
  name: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  type: PaymentTermType;
  netDays: string;
  advancePercent: string;
}

type TextKey = Exclude<keyof Draft, 'type'>;

/** Each field's error message, if it has one. */
type FieldErrors = Partial<Record<TextKey, string | undefined>>;

type VendorBody = NonNullable<
  paths['/vendors']['post']['requestBody']
>['content']['application/json'];

const EMPTY: Draft = {
  name: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  type: 'NET',
  netDays: '',
  advancePercent: '',
};

/** Where the API reports each field's error (ADR-0007 paths). */
const FIELD_PATHS = {
  name: 'body.name',
  contactName: 'body.contactName',
  contactEmail: 'body.contactEmail',
  contactPhone: 'body.contactPhone',
  netDays: 'body.paymentTerms.netDays',
  advancePercent: 'body.paymentTerms.advancePercent',
} as const satisfies Record<TextKey, string>;

const TEXT_KEYS = Object.keys(FIELD_PATHS) as TextKey[];

/** Paths with no text field of their own, named when their error is said at form level. */
const UNMAPPED_LABELS = {
  body: 'Vendor',
  'body.paymentTerms': 'Payment terms',
  'body.paymentTerms.type': 'Payment terms',
} as const;

/** The form's text for a stored vendor; a missing phone is an empty field. */
function draftOf(vendor: Vendor): Draft {
  const terms = vendor.paymentTerms;
  return {
    name: vendor.name,
    contactName: vendor.contactName,
    contactEmail: vendor.contactEmail,
    contactPhone: vendor.contactPhone ?? '',
    type: terms.type,
    netDays: terms.type === 'ADVANCE' ? '' : String(terms.netDays),
    advancePercent: terms.type === 'PARTIAL_ADVANCE' ? String(terms.advancePercent) : '',
  };
}

/** Whole numbers are sent as numbers; anything else as typed, for the API to name. */
function numberOrText(text: string): number | string | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
}

function bodyOf(draft: Draft): VendorBody {
  const netDays = numberOrText(draft.netDays);
  const advancePercent = numberOrText(draft.advancePercent);
  const paymentTerms =
    draft.type === 'NET'
      ? { type: draft.type, netDays }
      : draft.type === 'ADVANCE'
        ? { type: draft.type }
        : { type: draft.type, advancePercent, netDays };
  // The API checks every field and names any it refuses; the form doesn't repeat that.
  return {
    name: draft.name,
    contactName: draft.contactName,
    contactEmail: draft.contactEmail,
    // A blank phone is no phone: null, never "" (research R6).
    contactPhone: draft.contactPhone.trim() === '' ? null : draft.contactPhone,
    paymentTerms,
  } as VendorBody;
}

/** Each field's own error from a failure; a duplicate name is the name field's. */
function fieldErrorsOf(failure: ApiFailure): FieldErrors {
  const errors: FieldErrors = {};
  for (const key of TEXT_KEYS) {
    const message = fieldFailure(failure, FIELD_PATHS[key]);
    if (message) errors[key] = message;
  }
  if (failure.problem.code === 'DUPLICATE_VENDOR_NAME') {
    errors.name = messageFor('DUPLICATE_VENDOR_NAME').message;
  }
  return errors;
}

/**
 * The failure said at form level, if any: one with no field error, or one whose field
 * errors include a path with no field here (an unmapped path), with the highlighted ones
 * left to their fields.
 */
function formLevelMessage(failure: ApiFailure): string | undefined {
  const found = fieldErrorsOf(failure);
  const highlighted: readonly string[] = TEXT_KEYS.filter((key) => found[key] !== undefined).map(
    (key) => FIELD_PATHS[key],
  );
  const unshown = (failure.problem.details ?? []).some(
    (detail) => !highlighted.includes(detail.path),
  );
  return highlighted.length === 0 || unshown
    ? failureMessage(failure, { highlighted, labels: UNMAPPED_LABELS })
    : undefined;
}

interface VendorEditorProps {
  /** The back link above the heading; it goes through the unsaved-changes guard. */
  back: Back;
  heading: string;
  submitLabel: string;
  /** What the submit button says while the request runs. */
  pendingLabel: string;
  initial: Draft;
  /** An edit: Save stays disabled until a value differs from the loaded one. */
  editing?: boolean;
  /** Where Cancel goes. */
  cancelTo: string;
  send: (body: VendorBody) => Promise<{ data?: Vendor; error?: unknown; response: Response }>;
  /** The toast once saved, naming the vendor. */
  savedMessage: (vendor: Vendor) => string;
  /** Refetches the vendor after a version conflict; edit only. */
  reload?: () => void;
}

/**
 * The vendor form for both add and edit (specs/003-vendors/contracts/ui.md): fields for
 * the chosen payment-term type only, field errors by code, the duplicate link, no double
 * submit, the unsaved-changes guard. Saves with no dialog.
 */
function VendorEditor({
  back,
  heading,
  submitLabel,
  pendingLabel,
  initial,
  editing = false,
  cancelTo,
  send,
  savedMessage,
  reload,
}: VendorEditorProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const saved = useVendorSaved();
  const form = useApiForm();
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const { ref: refusedForm, focusFirstError } = useFocusFirstError();
  const [existing, setExisting] = useState<{ id: string; name: string }>();
  const changed = hasChanged(draft, initial);
  const guard = useUnsavedChangesGuard(changed);
  useFailureToast(form.failure, (shown) => {
    const message = formLevelMessage(shown);
    if (message === undefined) return undefined;
    const conflict = shown.problem.code === 'VERSION_CONFLICT';
    return conflict && reload
      ? {
          message,
          action: {
            label: 'Reload',
            // Discards the edits only once the guard's prompt says so (ui.md).
            onAction: () => {
              guard.confirmDiscard(reload);
            },
          },
        }
      : { message };
  });

  function change(key: TextKey, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    // An edited field's earlier error no longer applies.
    setErrors((current) => ({ ...current, [key]: undefined }));
    if (key === 'name') setExisting(undefined);
  }

  async function save(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    setExisting(undefined);
    const body = bodyOf(draft);
    const outcome = await form.send(() => send(body));
    if (!outcome) return;
    if (!outcome.ok) {
      setErrors(fieldErrorsOf(outcome));
      setExisting(outcome.problem.existingVendor);
      focusFirstError();
      return;
    }
    guard.release();
    saved(outcome.data);
    toast.success(savedMessage(outcome.data));
    void navigate(`/vendors/${outcome.data.id}`);
  }

  const text = (key: TextKey, label: string, options: TextOptions = {}) => (
    <TextField
      className={styles.field}
      value={draft[key]}
      onChange={(value) => {
        change(key, value);
      }}
      isInvalid={errors[key] !== undefined}
      isRequired={options.required ?? true}
      {...(options.maxLength === undefined ? {} : { maxLength: options.maxLength })}
      {...(options.type === undefined ? {} : { type: options.type })}
    >
      <Label>{label}</Label>
      <Input
        {...(options.autoComplete === undefined ? {} : { autoComplete: options.autoComplete })}
        {...(options.inputMode === undefined ? {} : { inputMode: options.inputMode })}
      />
      <FieldError className={styles.fieldError}>{errors[key]}</FieldError>
      {key === 'name' && existing && (
        <Link to={`/vendors/${existing.id}`}>Open {existing.name}</Link>
      )}
    </TextField>
  );

  return (
    <>
      <title>{`${heading} · Purchase Orders`}</title>
      <BackLink {...back} />
      <h1>{heading}</h1>
      <form ref={refusedForm} className={styles.form} onSubmit={(event) => void save(event)}>
        {text('name', 'Vendor name', { maxLength: VENDOR_NAME_MAX, autoComplete: 'off' })}
        {text('contactName', 'Contact name', { maxLength: CONTACT_NAME_MAX, autoComplete: 'off' })}
        {text('contactEmail', 'Contact email', {
          maxLength: EMAIL_MAX_LENGTH,
          type: 'email',
          autoComplete: 'off',
        })}
        {text('contactPhone', 'Contact phone (optional)', {
          required: false,
          maxLength: CONTACT_PHONE_MAX,
          type: 'tel',
          autoComplete: 'off',
        })}
        <RadioGroup
          className={styles.radios}
          value={draft.type}
          orientation="horizontal"
          onChange={(value) => {
            const type = PAYMENT_TERM_TYPES.find((known) => known === value);
            if (type) setDraft((current) => ({ ...current, type }));
          }}
        >
          <Label>Payment terms</Label>
          {PAYMENT_TERM_TYPES.map((type) => (
            <RadioField key={type} value={type}>
              <RadioButton>{PAYMENT_TERM_LABELS[type]}</RadioButton>
            </RadioField>
          ))}
        </RadioGroup>
        {draft.type === 'PARTIAL_ADVANCE' &&
          text('advancePercent', 'Advance percent', { inputMode: 'numeric' })}
        {draft.type !== 'ADVANCE' && text('netDays', 'Net days', { inputMode: 'numeric' })}
        <div className={styles.actions}>
          <SubmitButton
            pending={form.pending}
            pendingLabel={pendingLabel}
            disabled={editing && !changed}
          >
            {submitLabel}
          </SubmitButton>
          <Link to={cancelTo} className={controls.button}>
            Cancel
          </Link>
        </div>
      </form>
      {guard.dialog}
    </>
  );
}

interface TextOptions {
  required?: boolean;
  maxLength?: number;
  type?: 'email' | 'tel';
  autoComplete?: string;
  inputMode?: 'numeric';
}

/** Add a vendor, Buyers only. */
export function NewVendor() {
  const back = useSectionBack('vendors');
  return (
    <VendorEditor
      back={back}
      heading="Add vendor"
      submitLabel="Add vendor"
      pendingLabel="Adding…"
      initial={EMPTY}
      cancelTo="/vendors"
      send={(body) => api.POST('/vendors', { body })}
      savedMessage={(vendor) => `${vendor.name} created`}
    />
  );
}

/**
 * Edit a vendor, Buyers only: a full replacement sent with If-Match. The form keeps the
 * version it started from: a background refetch that finds a newer one neither resets the
 * edits nor moves their If-Match (the save is then refused as stale and offers Reload);
 * only Reload, after the guard's prompt, starts the form afresh from what is stored now.
 */
export function EditVendor() {
  const { id = '' } = useParams();
  const vendor = useVendor(id);
  const states = useQueryStates(vendor, { loadingLabel: 'Loading the vendor' });
  const [editing, setEditing] = useState<Vendor>();
  if (states.view) {
    return (
      <>
        <title>Edit vendor · Purchase Orders</title>
        <BackLink to={`/vendors/${id}`} label="Vendor" />
        <h1>Edit vendor</h1>
        {states.view}
      </>
    );
  }
  // The first version loaded is the one edited; React re-renders at once with it set.
  if (editing === undefined) setEditing(states.data);
  const current = editing ?? states.data;
  return (
    <VendorEditor
      key={current.version}
      back={{ to: `/vendors/${id}`, label: current.name }}
      heading="Edit vendor"
      submitLabel="Save changes"
      pendingLabel="Saving…"
      initial={draftOf(current)}
      editing
      cancelTo={`/vendors/${id}`}
      savedMessage={(vendor) => `${vendor.name} saved`}
      send={(body) =>
        api.PUT('/vendors/{id}', {
          params: { path: { id }, header: { 'If-Match': etagFor(current.version) } },
          body,
        })
      }
      reload={() =>
        void vendor.refetch().then((result) => {
          if (result.data) setEditing(result.data);
        })
      }
    />
  );
}
