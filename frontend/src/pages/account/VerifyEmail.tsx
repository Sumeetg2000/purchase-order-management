import type { VerificationDetails } from '@po/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/app-client';
import { dataOrThrow } from '../../api/client';
import { failureMessage } from '../../api/submit';
import { useFragmentToken } from '../../auth/fragment-token';
import { messageForProblem, sentenceFor, type FailureLike } from '../../errors/messages';
import { useApiForm } from '../../hooks/useApiForm';
import { AccountLayout } from '../../components/AccountLayout';
import { NewPasswordFields, useNewPassword } from '../../components/NewPasswordFields';
import { useFinishLogin } from '../../auth/finish-login';
import { FormField } from '../../components/FormField';
import { Loading } from '../../components/Loading';
import { failureFrom } from '../../errors/problem';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import css from '../../components/FormField.module.css';

const styles = classes(css, 'form', 'notice', 'alert');
const controls = classes(controlsCss, 'primary');

const PASSWORD_PATH = 'body.newPassword';
const NAME_PATH = 'body.name';

/** The codes that refuse the link itself, whether on arrival or at submit. */
const LINK_REFUSALS: ReadonlySet<string> = new Set([
  'TOKEN_EXPIRED',
  'TOKEN_USED',
  'TOKEN_SUPERSEDED',
  'INVALID_TOKEN',
  'ACCOUNT_DEACTIVATED',
  'ACCOUNT_ALREADY_VERIFIED',
]);

/** Who the link is for, checked before the form shows; a refused link says why at once. */
function useVerificationLink(token: string | undefined) {
  return useQuery({
    queryKey: ['verification-link', token],
    queryFn: async (): Promise<VerificationDetails> =>
      dataOrThrow(await api.POST('/auth/verify-email/lookup', { body: { token: token ?? '' } })),
    enabled: token !== undefined,
    // The token is a secret: nothing keeps it once the page is gone.
    gcTime: 0,
    staleTime: Infinity,
  });
}

/** A refused link's message; an expired one leaves out its own next step, the form below. */
function LinkFailure({ failure }: { failure: FailureLike }) {
  const expired = failure.problem.code === 'TOKEN_EXPIRED';
  return (
    <>
      <p role="alert" className={styles.alert}>
        {expired ? messageForProblem(failure.problem).message : failureMessage(failure)}
      </p>
      {expired && <ResendForm />}
    </>
  );
}

/**
 * The verification link's page: its mailbox owner confirms the name and chooses the
 * password, which confirms the email (ADR-0017 "Squatting"), then is logged in. The token
 * is read once and removed from the address bar; a refused password leaves the link usable.
 * An expired link offers a new one.
 */
export function VerifyEmail() {
  const token = useFragmentToken();
  const link = useVerificationLink(token);

  let body;
  if (!token) {
    body = (
      <p role="alert" className={styles.alert}>
        {sentenceFor({ code: 'INVALID_TOKEN' })}
      </p>
    );
  } else if (link.isPending) {
    body = <Loading label="Checking your link…" />;
  } else if (link.isError) {
    body = <LinkFailure failure={failureFrom(link.error)} />;
  } else {
    body = <ChooseForm token={token} details={link.data} />;
  }
  return (
    <AccountLayout>
      <title>Choose your password · Purchase Orders</title>
      <h1>Choose your password</h1>
      {body}
    </AccountLayout>
  );
}

/** Name (pre-filled from the signup, editable), password and confirmation. */
function ChooseForm({ token, details }: { token: string; details: VerificationDetails }) {
  const [name, setName] = useState(details.name);
  const newPassword = useNewPassword();
  const [done, setDone] = useState(false);
  const form = useApiForm();
  const finishLogin = useFinishLogin();
  const fieldError = form.fieldError(PASSWORD_PATH);
  const nameError = form.fieldError(NAME_PATH);
  // A field's own error shows on the field; anything else on the form.
  const failure = fieldError === undefined && nameError === undefined ? form.failure : undefined;

  async function choose(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newPassword.matches()) return;
    const password = newPassword.password;
    const outcome = await form.send(() =>
      api.POST('/auth/verify-email', { body: { token, name, newPassword: password } }),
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

  if (done) {
    return (
      <p role="status" className={styles.notice}>
        Your email is confirmed and your password is set. <Link to="/login">Log in</Link>
      </p>
    );
  }
  // A link refused at submit (used in another tab meanwhile, say) is said as on arrival.
  if (failure && LINK_REFUSALS.has(failure.problem.code)) return <LinkFailure failure={failure} />;
  return (
    <form className={styles.form} onSubmit={(event) => void choose(event)}>
      <p>
        Confirm your name and choose a password to finish signing up as{' '}
        <strong>{details.email}</strong>.
      </p>
      <FormField
        label="Name"
        autoComplete="name"
        value={name}
        onChange={(value) => {
          setName(value);
          if (nameError !== undefined) form.clearFailure();
        }}
        error={nameError}
        isInvalid={nameError !== undefined}
        isRequired
      />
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
          {failureMessage(failure)}
        </p>
      )}
      <button type="submit" className={controls.primary} disabled={form.pending}>
        Set password
      </button>
    </form>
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
