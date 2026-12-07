import { EMAIL_MAX_LENGTH } from '@po/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { api } from '../../api/app-client';
import { failureMessage, type ApiFailure } from '../../api/submit';
import { CURRENT_USER_KEY } from '../../auth/current-user';
import { safeReturnTo, type LoginState } from '../../auth/return-to';
import { useFinishLogin } from '../../auth/finish-login';
import { messageForProblem } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { AccountLayout } from '../../components/AccountLayout';
import { FormField } from '../../components/FormField';
import { useFailureToast, useToast, type ToastAction } from '../../components/Toasts';
import { classes } from '../../styles/classes';
import css from '../../components/FormField.module.css';
import { FORGOT_PASSWORD_PATH, type ForgotPasswordState } from './forgot-password-link';
import { SubmitButton } from '../../components/SubmitButton';

const styles = classes(css, 'form');

/** The login's fields, for a field error said at form level: the page highlights none. */
const LABELS = { 'body.email': 'Email', 'body.password': 'Password' } as const;

/** Login: each failure says exactly what went wrong (ADR-0017, ADR-0018). */
export function Login() {
  const finishLogin = useFinishLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const state = location.state as LoginState | null;
  const ended = state?.ended;
  const loggedOut = state?.loggedOut === true;
  useEffect(() => {
    // Only now that the page behind the login has gone: earlier, its guard would send it
    // to login again by itself, with a page to return to.
    if (loggedOut) queryClient.setQueryData(CURRENT_USER_KEY, null);
  }, [loggedOut, queryClient]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const form = useApiForm();
  const { pending, failure } = form;
  const toast = useToast();

  async function logIn(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await form.send(() => api.POST('/auth/login', { body: { email, password } }));
    if (!outcome?.ok) return;
    await finishLogin(outcome.data, safeReturnTo(params.get('returnTo')));
  }

  async function resendVerification() {
    // The refusal that offers this stays on show while it is sent.
    const outcome = await form.send(
      () => api.POST('/auth/resend-verification', { body: { email } }),
      { keepFailure: true },
    );
    if (outcome?.ok) {
      form.clearFailure();
      toast.success(`New verification link sent to ${email}`);
    }
  }

  const forgotPassword = (label: string) => ({
    label,
    onAction: () => {
      void navigate(FORGOT_PASSWORD_PATH, { state: { email } satisfies ForgotPasswordState });
    },
  });

  /** Each refusal's own next step, as the toast's action in place of its message's. */
  function failureToast(shown: ApiFailure): { message: string; action?: ToastAction } {
    const { message } = messageForProblem(shown.problem);
    switch (shown.problem.code) {
      case 'ACCOUNT_NOT_FOUND':
        return {
          message,
          action: {
            label: 'Sign up',
            onAction: () => {
              void navigate('/signup');
            },
          },
        };
      case 'INCORRECT_PASSWORD':
        return { message, action: forgotPassword('Forgot your password?') };
      case 'PASSWORD_NOT_SET':
        return { message, action: forgotPassword('Reset your password') };
      case 'ACCOUNT_NOT_VERIFIED':
        return {
          message,
          action: {
            label: 'Send a new verification email',
            onAction: () => void resendVerification(),
          },
        };
      default:
        return { message: failureMessage(shown, { labels: LABELS }) };
    }
  }
  useFailureToast(failure, failureToast);
  // Why the last session ended: a warning until this page is left.
  useFailureToast(ended, (problem) => ({ message: messageForProblem(problem).message }), 'warning');

  return (
    <AccountLayout>
      <title>Log in · Purchase Orders</title>
      <h1>Log in</h1>
      <form className={styles.form} onSubmit={(event) => void logIn(event)}>
        <FormField
          label="Email"
          type="email"
          autoComplete="username"
          maxLength={EMAIL_MAX_LENGTH}
          value={email}
          onChange={setEmail}
          isRequired
        />
        <FormField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          isRequired
        />
        <SubmitButton pending={pending} pendingLabel="Logging in…">
          Log in
        </SubmitButton>
      </form>
      <p>
        <Link to={FORGOT_PASSWORD_PATH} state={{ email } satisfies ForgotPasswordState}>
          Forgot your password?
        </Link>
      </p>
      <p>
        New here? <Link to="/signup">Sign up</Link>
      </p>
    </AccountLayout>
  );
}
