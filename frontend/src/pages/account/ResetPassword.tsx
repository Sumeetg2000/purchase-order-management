import type { ErrorCode } from '@po/contracts';
import { useState, type SyntheticEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useFragmentToken } from '../../auth/fragment-token';
import { api } from '../../api/app-client';
import { failureMessage } from '../../api/submit';
import { messageForProblem, sentenceFor } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { LOGIN_PATH } from '../../auth/return-to';
import { BackLink } from '../../components/BackLink';
import { AccountLayout } from '../../components/AccountLayout';
import { NewPasswordFields, useNewPassword } from '../../components/NewPasswordFields';
import { useFailureToast } from '../../components/Toasts';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import css from '../../components/FormField.module.css';
import { FORGOT_PASSWORD_PATH } from './forgot-password-link';

const styles = classes(css, 'form', 'notice', 'alert');
const controls = classes(controlsCss, 'primary');

const PASSWORD_PATH = 'body.newPassword';

/** Failures a new link fixes. A superseded link points to the latest email instead. */
const NEW_LINK_CODES: readonly string[] = [
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
] satisfies readonly ErrorCode[];

function RequestNewLink() {
  return <Link to={FORGOT_PASSWORD_PATH}>Request a new link</Link>;
}

/**
 * Reset or set a password from a one-time link (ADR-0017). The token is read once, then
 * removed from the address bar, so it stays out of history and any shared screenshot.
 */
export function ResetPassword() {
  const token = useFragmentToken();
  const newPassword = useNewPassword();
  const [done, setDone] = useState(false);
  const form = useApiForm();
  const fieldError = form.fieldError(PASSWORD_PATH);
  // A field's own error shows on the field; anything else on the form.
  const failure = fieldError === undefined ? form.failure : undefined;
  const navigate = useNavigate();
  useFailureToast(failure, (shown) =>
    NEW_LINK_CODES.includes(shown.problem.code)
      ? {
          // A new link is the next step, in place of the message's own.
          message: messageForProblem(shown.problem).message,
          action: {
            label: 'Request a new link',
            onAction: () => {
              void navigate(FORGOT_PASSWORD_PATH);
            },
          },
        }
      : { message: failureMessage(shown) },
  );

  async function setNewPassword(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !newPassword.matches()) return;
    const outcome = await form.send(() =>
      api.POST('/auth/reset-password', { body: { token, newPassword: newPassword.password } }),
    );
    if (outcome?.ok) setDone(true);
  }

  return (
    <AccountLayout>
      <title>Set a new password · Purchase Orders</title>
      <BackLink to={LOGIN_PATH} label="Back to log in" />
      <h1>Set a new password</h1>
      {done ? (
        <p role="status" className={styles.notice}>
          Your password is set. <Link to="/login">Log in</Link>
        </p>
      ) : !token ? (
        <p role="alert" className={styles.alert}>
          {sentenceFor({ code: 'INVALID_TOKEN' })} <RequestNewLink />
        </p>
      ) : (
        <form className={styles.form} onSubmit={(event) => void setNewPassword(event)}>
          <NewPasswordFields state={newPassword} label="New password" error={fieldError} />
          <button type="submit" className={controls.primary} disabled={form.pending}>
            Set password
          </button>
        </form>
      )}
    </AccountLayout>
  );
}
