import { within } from '@testing-library/react';
import { expect } from 'vitest';

/** The dialog's inset summary block: each term with its value, as "Term: value". */
export function summaryOf(dialog: HTMLElement): string[] {
  const block = dialog.querySelector('dl');
  if (!block) return [];
  return [...block.querySelectorAll('dt')].map(
    (term) => `${term.textContent}: ${term.nextElementSibling?.textContent ?? ''}`,
  );
}

/** The dialog's warning box, if it has one. */
export const warningOf = (dialog: HTMLElement) => within(dialog).queryByRole('note');

export interface DialogLayout {
  title: string;
  /** The summary block, as "Term: value", in order. */
  summary: readonly string[];
  /** Text the dialog says, outside the summary. */
  says?: readonly string[];
  confirm: string;
  cancel: string;
  danger: boolean;
}

/**
 * The confirmation dialog's layout (ADR-0018): a question naming the subject, the summary
 * block with its values in bold, the consequence, the safe button with focus, and the
 * action named on the confirm button, in the danger style when destructive.
 */
export function expectDialog(dialog: HTMLElement, layout: DialogLayout) {
  expect(dialog).toHaveAccessibleName(layout.title);
  expect(summaryOf(dialog)).toEqual(layout.summary);
  for (const text of layout.says ?? []) expect(dialog).toHaveTextContent(text);
  const buttons = within(dialog).getAllByRole('button');
  const confirm = within(dialog).getByRole('button', { name: layout.confirm });
  const cancel = within(dialog).getByRole('button', { name: layout.cancel });
  // The safe button comes before the action, and the action is last.
  expect(buttons.at(-1)).toBe(confirm);
  expect(buttons.at(-2)).toBe(cancel);
  expect(cancel).toHaveFocus();
  if (layout.danger) expect(confirm.className).toMatch(/danger/);
  else expect(confirm.className).not.toMatch(/danger/);
}
