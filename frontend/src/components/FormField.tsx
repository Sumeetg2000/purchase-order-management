import type { ReactNode } from 'react';
import { FieldError, Input, Label, Text, TextArea, TextField } from 'react-aria-components';
import type { TextFieldProps } from 'react-aria-components';
import { classes } from '../styles/classes';
import css from './FormField.module.css';

const styles = classes(css, 'field', 'hint', 'error');

interface FormFieldProps extends Omit<TextFieldProps, 'children' | 'className'> {
  label: ReactNode;
  hint?: ReactNode;
  /**
   * The field's error. Pass the prop (even as undefined) to give the field an error slot;
   * leave it out for a field that never shows one, as on the login page.
   */
  error?: ReactNode;
  /** Rows for a multi-line field; a single-line input when left out. */
  rows?: number;
}

/** A labelled text field with an optional hint and inline error (React Aria). */
export function FormField({ label, hint, rows, ...props }: FormFieldProps) {
  const hasErrorSlot = 'error' in props;
  const { error, ...fieldProps } = props;
  return (
    <TextField {...fieldProps} className={styles.field}>
      <Label>{label}</Label>
      {rows === undefined ? <Input /> : <TextArea rows={rows} />}
      {hint !== undefined && (
        <Text slot="description" className={styles.hint}>
          {hint}
        </Text>
      )}
      {hasErrorSlot && <FieldError className={styles.error}>{error}</FieldError>}
    </TextField>
  );
}
