import type { SummaryItem } from '../../components/ConfirmDialog';

/** A user in a confirmation dialog's summary block (ADR-0018): name and email. */
export function userSummary(user: { name: string; email: string }): SummaryItem[] {
  return [
    { label: 'Name', value: user.name },
    { label: 'Email', value: user.email },
  ];
}
