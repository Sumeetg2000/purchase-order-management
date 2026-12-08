import { PASSWORD_MAX_LENGTH } from '@po/contracts';
import { useState, type SyntheticEvent } from 'react';
import { FieldError, Input, Label, TextField } from 'react-aria-components';
import { api } from '../../api/app-client';
import { failureMessage, fieldFailure } from '../../api/submit';
import { NewPasswordFields, useNewPassword } from '../../components/NewPasswordFields';
import { useFailureToast, useToast } from '../../components/Toasts';
import { useApiForm } from '../../hooks/useApiForm';
import { classes } from '../../styles/classes';
import css from './profile.module.css';
import { SubmitButton } from '../../components/SubmitButton';
import { useFocusFirstError } from '../../hooks/useFocusFirstError';

const styles = classes(css, 'section', 'form', 'field', 'fieldError', 'hint');

const FIELDS = { current: 'body.currentPassword', next: 'body.newPassword' } as const;

/**
 * Change password (ADR-0018): sent with no confirmation dialog; a hint under the form says
 * the user's other sessions end. A field's error shows at the field; any other failure in
 * an error toast.
 */
export function PasswordSection() {
  const [current, setCurrent] = useState('');
  const next = useNewPassword();
  const form = useApiForm();
  const { ref: refusedForm, focusFirstError } = useFocusFirstError();
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof typeof FIELDS, string | undefined>>
  >({});
  const toast = useToast();
  const onField =
    form.failure !== undefined &&
    (fieldFailure(form.failure, FIELDS.current) !== undefined ||
      fieldFailure(form.failure, FIELDS.next) !== undefined);
  useFailureToast(onField ? undefined : form.failure, (shown) => ({
    message: failureMessage(shown),
  }));

  async function change(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!next.matches()) return;
    setFieldErrors({});
    const outcome = await form.send(() =>
      api.POST('/auth/change-password', {
        body: { currentPassword: current, newPassword: next.password },
      }),
    );
    if (!outcome) return;
    if (!outcome.ok) {
      const errors = {
        current: fieldFailure(outcome, FIELDS.current),
        next: fieldFailure(outcome, FIELDS.next),
      };
      if (errors.current || errors.next) {
        // A field's own error belongs on the form, next to the field.
        setFieldErrors(errors);
        focusFirstError();
      }
      return;
    }
    setFieldErrors({});
    setCurrent('');
    next.clear();
    toast.success('Password changed. Your other sessions were logged out');
  }

  return (
    <section className={styles.section} aria-labelledby="profile-password">
      <h2 id="profile-password">Change password</h2>
      <form ref={refusedForm} className={styles.form} onSubmit={(event) => void change(event)}>
        <TextField
          className={styles.field}
          type="password"
          value={current}
          onChange={(value) => {
            setCurrent(value);
            setFieldErrors((errors) => ({ ...errors, current: undefined }));
          }}
          maxLength={PASSWORD_MAX_LENGTH}
          isInvalid={fieldErrors.current !== undefined}
          isRequired
        >
          <Label>Current password</Label>
          <Input autoComplete="current-password" />
          <FieldError className={styles.fieldError}>{fieldErrors.current}</FieldError>
        </TextField>
        <NewPasswordFields
          state={next}
          label="New password"
          error={fieldErrors.next}
          onPasswordChange={() => {
            setFieldErrors((errors) => ({ ...errors, next: undefined }));
          }}
        />
        <div>
          <SubmitButton
            pending={form.pending}
            pendingLabel="Changing…"
            aria-describedby="profile-password-hint"
          >
            Change password
          </SubmitButton>
        </div>
        <p id="profile-password-hint" className={styles.hint}>
          Changing it logs out your other sessions.
        </p>
      </form>
    </section>
  );
}
