import { EMAIL_MAX_LENGTH, USER_NAME_MAX_LENGTH } from '@po/contracts';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/app-client';
import { failureMessage } from '../../api/submit';
import { messageForProblem } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { LOGIN_PATH } from '../../auth/return-to';
import { BackLink } from '../../components/BackLink';
import { AccountLayout } from '../../components/AccountLayout';
import { FormField } from '../../components/FormField';
import { useFailureToast } from '../../components/Toasts';
import { classes } from '../../styles/classes';
import css from '../../components/FormField.module.css';
import { FORGOT_PASSWORD_PATH, type ForgotPasswordState } from './forgot-password-link';
import { SubmitButton } from '../../components/SubmitButton';
import { useFocusFirstError } from '../../hooks/useFocusFirstError';

const styles = classes(css, 'form', 'notice', 'alert');

/** Field paths the API may name, and each one's label here. */
const FIELDS = { name: 'body.name', email: 'body.email' } as const;

/** Signup with a work email (ADR-0017): a new account has no role and must be verified. */
export function Signup() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const form = useApiForm();
  const { ref: refusedForm, focusFirstError } = useFocusFirstError();
  const { failure, fieldError } = form;

  async function signUp(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await form.send(() => api.POST('/auth/signup', { body: { name, email } }));
    if (outcome?.ok) setSentTo(email);
    else if (outcome) focusFirstError();
  }

  const formFailure =
    failure && !Object.values(FIELDS).some((path) => fieldError(path)) ? failure : undefined;
  // An email in use is the email field's own error, said under it with its next step.
  const emailInUse = formFailure?.problem.code === 'EMAIL_IN_USE' ? formFailure : undefined;
  useFailureToast(emailInUse ? undefined : formFailure, (shown) => ({
    message: failureMessage(shown),
  }));

  return (
    <AccountLayout>
      <title>Sign up · Purchase Orders</title>
      <BackLink to={LOGIN_PATH} label="Back to log in" />
      <h1>Sign up</h1>
      {sentTo ? (
        <p role="status" className={styles.notice}>
          Check your email. We sent a verification link to {sentTo}. Open it to choose your
          password.
        </p>
      ) : (
        <form ref={refusedForm} className={styles.form} onSubmit={(event) => void signUp(event)}>
          <FormField
            label="Name"
            error={fieldError(FIELDS.name)}
            autoComplete="name"
            maxLength={USER_NAME_MAX_LENGTH}
            value={name}
            onChange={setName}
            isInvalid={fieldError(FIELDS.name) !== undefined}
            isRequired
          />
          <FormField
            label="Work email"
            error={fieldError(FIELDS.email)}
            type="email"
            autoComplete="email"
            maxLength={EMAIL_MAX_LENGTH}
            value={email}
            onChange={setEmail}
            isInvalid={fieldError(FIELDS.email) !== undefined}
            isRequired
          />
          {emailInUse && (
            <p role="alert" className={styles.alert}>
              {/* The link is the next step, in place of the message's own. */}
              {messageForProblem(emailInUse.problem).message}{' '}
              <Link to={FORGOT_PASSWORD_PATH} state={{ email } satisfies ForgotPasswordState}>
                Reset your password
              </Link>
            </p>
          )}
          <SubmitButton pending={form.pending} pendingLabel="Signing up…">
            Sign up
          </SubmitButton>
        </form>
      )}
      <p>
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AccountLayout>
  );
}
