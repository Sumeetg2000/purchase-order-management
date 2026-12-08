import { PASSWORD_MAX_LENGTH } from '@po/contracts';
import { useState, type ReactNode } from 'react';
import { PASSWORD_RULE, PASSWORDS_DONT_MATCH } from '../errors/messages';
import { classes } from '../styles/classes';
import controlsCss from '../styles/controls.module.css';
import { FormField } from './FormField';
import css from './FormField.module.css';

const styles = classes(css, 'passwordToggle');
const controls = classes(controlsCss, 'link');

/** A new password and its confirmation, as every set-password form holds them. */
export function useNewPassword() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mismatch, setMismatch] = useState(false);
  return {
    password,
    confirm,
    mismatch,
    setPassword,
    setConfirm: (value: string) => {
      setConfirm(value);
      setMismatch(false);
    },
    /** True when the two match; otherwise shows the mismatch, and the form sends nothing. */
    matches: () => {
      const same = password === confirm;
      setMismatch(!same);
      return same;
    },
    clear: () => {
      setPassword('');
      setConfirm('');
      setMismatch(false);
    },
  };
}

interface NewPasswordFieldsProps {
  state: ReturnType<typeof useNewPassword>;
  label: string;
  /** The server's error for the password field, if any. */
  error: ReactNode;
  /** Called on every change of the password, e.g. to clear that error. */
  onPasswordChange?: () => void;
}

/** Password, Confirm password and one show/hide toggle for both (ADR-0018). */
export function NewPasswordFields({
  state,
  label,
  error,
  onPasswordChange,
}: NewPasswordFieldsProps) {
  const [shown, setShown] = useState(false);
  const type = shown ? 'text' : 'password';
  return (
    <>
      <FormField
        label={label}
        hint={PASSWORD_RULE}
        error={error}
        type={type}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH}
        value={state.password}
        onChange={(value) => {
          state.setPassword(value);
          onPasswordChange?.();
        }}
        isInvalid={error !== undefined}
        isRequired
      />
      <FormField
        label="Confirm password"
        error={state.mismatch ? PASSWORDS_DONT_MATCH : undefined}
        type={type}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH}
        value={state.confirm}
        onChange={state.setConfirm}
        isInvalid={state.mismatch}
        isRequired
      />
      <p className={styles.passwordToggle}>
        <button
          type="button"
          className={controls.link}
          onClick={() => {
            setShown((value) => !value);
          }}
        >
          {shown ? 'Hide passwords' : 'Show passwords'}
        </button>
      </p>
    </>
  );
}
