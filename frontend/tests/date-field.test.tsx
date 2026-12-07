import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DateField } from '../src/components/DateField';
import { axeViolations } from './support/axe';

// The one date input (React Aria DatePicker, en-IN): it reads and types dd/mm/yyyy, and
// gives and takes ISO yyyy-mm-dd, or undefined when empty.

function Harness({ start }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <main>
      <DateField label="Created from" value={value} onChange={setValue} />
      <output aria-label="ISO">{value ?? 'none'}</output>
    </main>
  );
}

const iso = () => screen.getByRole('status', { name: 'ISO' });

describe('[NFR-FE-04] the date field', () => {
  it('[NFR-FE-04] an empty field shows dd/mm/yyyy; typing gives ISO', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const group = screen.getByRole('group', { name: 'Created from' });
    expect(group).toHaveTextContent('dd/mm/yyyy');
    await user.click(within(group).getByRole('spinbutton', { name: /^day/ }));
    await user.keyboard('05032027');
    expect(group).toHaveTextContent('05/03/2027');
    expect(iso()).toHaveTextContent('2027-03-05');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-04] an ISO value shows dd/mm/yyyy; emptying it gives undefined', async () => {
    const user = userEvent.setup();
    render(<Harness start="2026-04-01" />);
    const group = screen.getByRole('group', { name: 'Created from' });
    expect(group).toHaveTextContent('01/04/2026');
    await user.click(within(group).getByRole('spinbutton', { name: /^year/ }));
    await user.keyboard('{Backspace>12/}');
    expect(group).toHaveTextContent('dd/mm/yyyy');
    expect(iso()).toHaveTextContent('none');
  });

  it('[NFR-FE-04] the calendar picks a day', async () => {
    const user = userEvent.setup();
    render(<Harness start="2026-04-01" />);
    await user.click(screen.getByRole('button', { name: /Calendar/ }));
    const dialog = await screen.findByRole('dialog');
    const grid = within(dialog).getByRole('grid');
    await user.click(within(grid).getByRole('button', { name: /15 April 2026/ }));
    expect(iso()).toHaveTextContent('2026-04-15');
    expect(screen.getByRole('group', { name: 'Created from' })).toHaveTextContent('15/04/2026');
  });
});
