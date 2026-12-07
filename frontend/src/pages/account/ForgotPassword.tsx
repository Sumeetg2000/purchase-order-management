import { EMAIL_MAX_LENGTH } from '@po/contracts';
import { useState, type SyntheticEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../../api/app-client';
import { failureMessage } from '../../api/submit';
import { LOGIN_PATH } from '../../auth/return-to';
import { messageForProblem } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { BackLink } from '../../components/BackLink';
import { AccountLayout } from '../../components/AccountLayout';
import { FormField } from '../../components/FormField';
import { useFailureToast } from '../../components/Toasts';
import { classes } from '../../styles/classes';
import css from '../../components/FormField.module.css';
import type { ForgotPasswordState } from './forgot-password-link';
import { SubmitButton } from '../../components/SubmitButton';

const styles = classes(css, 'form', 'notice');

/**
 * Asks for a password reset link (ADR-0017). Each refusal says what went wrong: an
 * unknown email offers signup, and a rate limit says how long to wait.
 */
export function ForgotPassword() {
  const state = useLocation().state as ForgotPasswordState | null;
  const [email, setEmail] = useState(state?.email ?? '');
  const [sentTo, setSentTo] = useState<string>();
  const form = useApiForm();
  const navigate = useNavigate();
  useFailureToast(form.failure, (shown) =>
    shown.problem.code === 'ACCOUNT_NOT_FOUND'
      ? {
          // Signup is the next step, in place of the message's own.
          message: messageForProblem(shown.problem).message,
          action: {
            label: 'Sign up',
            onAction: () => {
              void navigate('/signup');
            },
          },
        }
      : { message: failureMessage(shown, { labels: { 'body.email': 'Email' } }) },
  );

  async function send(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await form.send(() => api.POST('/auth/forgot-password', { body: { email } }));
    if (outcome?.ok) setSentTo(email);
  }

  return (
    <AccountLayout>
      <title>Reset your password · Purchase Orders</title>
      <BackLink to={LOGIN_PATH} label="Back to log in" />
      <h1>Reset your password</h1>
      {sentTo ? (
        <p role="status" className={styles.notice}>
          We sent a password reset link to {sentTo}. Check your email.
        </p>
      ) : (
        <form className={styles.form} onSubmit={(event) => void send(event)}>
          <p>
            Enter your account&apos;s email and we&apos;ll send you a link to choose a new password.
          </p>
          <FormField
            label="Email"
            type="email"
            autoComplete="email"
            maxLength={EMAIL_MAX_LENGTH}
            value={email}
            onChange={(value) => {
              setEmail(value);
              form.clearFailure();
            }}
            isRequired
          />
          <SubmitButton pending={form.pending} pendingLabel="Sending…">
            Send reset link
          </SubmitButton>
        </form>
      )}
    </AccountLayout>
  );
}
