import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/app-client';
import { failureMessage } from '../../api/submit';
import { useFragmentToken } from '../../auth/fragment-token';
import { messageForProblem, sentenceFor } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { AccountLayout } from '../../components/AccountLayout';
import { NewPasswordFields, useNewPassword } from '../../components/NewPasswordFields';
import { useFinishLogin } from '../../auth/finish-login';
import { FormField } from '../../components/FormField';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import css from '../../components/FormField.module.css';

const styles = classes(css, 'form', 'notice', 'alert');
const controls = classes(controlsCss, 'primary');

const PASSWORD_PATH = 'body.newPassword';

/**
 * The verification link's page: its mailbox owner chooses the password, which confirms the
 * email (ADR-0017 "Squatting"), then is logged in. The token is read once and removed from
 * the address bar; a refused password leaves the link usable. An expired link offers a new
 * one.
 */
export function VerifyEmail() {
  const token = useFragmentToken();
  const newPassword = useNewPassword();
  const [done, setDone] = useState(false);
  const form = useApiForm();
  const finishLogin = useFinishLogin();
  const fieldError = form.fieldError(PASSWORD_PATH);
  // A field's own error shows on the field; anything else on the form.
  const failure = fieldError === undefined ? form.failure : undefined;

  async function choose(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !newPassword.matches()) return;
    const password = newPassword.password;
    const outcome = await form.send(() =>
      api.POST('/auth/verify-email', { body: { token, newPassword: password } }),
    );
    if (!outcome?.ok) return;
    // Logged in as after the login page; a no-role account goes on to Access pending.
    const login = await api
      .POST('/auth/login', { body: { email: outcome.data.email, password } })
      .catch(() => undefined);
    if (login?.data) {
      await finishLogin(login.data, '/');
      return;
    }
    setDone(true);
  }

  return (
    <AccountLayout>
      <title>Choose your password · Purchase Orders</title>
      <h1>Choose your password</h1>
      {!token ? (
        <p role="alert" className={styles.alert}>
          {sentenceFor({ code: 'INVALID_TOKEN' })}
        </p>
      ) : done ? (
        <p role="status" className={styles.notice}>
          Your email is confirmed and your password is set. <Link to="/login">Log in</Link>
        </p>
      ) : (
        <>
          <form className={styles.form} onSubmit={(event) => void choose(event)}>
            <p>Choose a password to confirm your email and finish signing up.</p>
            <NewPasswordFields
              state={newPassword}
              label="Password"
              error={fieldError}
              onPasswordChange={() => {
                // The field's error no longer applies; a form-level one stays.
                if (fieldError !== undefined) form.clearFailure();
              }}
            />
            {failure && (
              <p role="alert" className={styles.alert}>
                {failure.problem.code === 'TOKEN_EXPIRED'
                  ? // The form below is the next step, in place of the message's own.
                    messageForProblem(failure.problem).message
                  : failureMessage(failure)}
              </p>
            )}
            <button type="submit" className={controls.primary} disabled={form.pending}>
              Set password
            </button>
          </form>
          {failure?.problem.code === 'TOKEN_EXPIRED' && <ResendForm />}
        </>
      )}
    </AccountLayout>
  );
}

/** Asks for a new verification link, to the address the user gives. */
function ResendForm() {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const form = useApiForm();
  const failure =
    form.failure && failureMessage(form.failure, { labels: { 'body.email': 'Work email' } });

  async function resend(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await form.send(() =>
      api.POST('/auth/resend-verification', { body: { email } }),
    );
    if (outcome?.ok) setSentTo(email);
  }

  if (sentTo) {
    return (
      <p role="status" className={styles.notice}>
        We sent a new verification link to {sentTo}.
      </p>
    );
  }
  return (
    <form className={styles.form} onSubmit={(event) => void resend(event)}>
      <FormField
        label="Work email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
        isRequired
      />
      {failure && (
        <p role="alert" className={styles.alert}>
          {failure}
        </p>
      )}
      <button type="submit" className={controls.primary} disabled={form.pending}>
        Send a new link
      </button>
    </form>
  );
}
