import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { classes } from '../styles/classes';
import controlsCss from '../styles/controls.module.css';

const controls = classes(controlsCss, 'primary');

interface SubmitButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type' | 'className' | 'children'
> {
  /** The form's request is running: the button is disabled and says so. */
  pending: boolean;
  /** What it says meanwhile, an "…ing" label: "Saving…", "Creating…". */
  pendingLabel: string;
  children: ReactNode;
}

/**
 * A form's primary submit button (ADR-0018): disabled while the form's request runs, with
 * a label that says what is happening, as a confirmation dialog's button does.
 */
export function SubmitButton({
  pending,
  pendingLabel,
  disabled,
  children,
  ...rest
}: SubmitButtonProps) {
  return (
    <button {...rest} type="submit" className={controls.primary} disabled={pending || disabled}>
      {pending ? pendingLabel : children}
    </button>
  );
}
