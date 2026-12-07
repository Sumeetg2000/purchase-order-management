import { parseDate, type CalendarDate } from '@internationalized/date';
import { useState } from 'react';
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  I18nProvider,
  Label,
  Popover,
} from 'react-aria-components';
import { classes } from '../styles/classes';
import css from './DateField.module.css';

const styles = classes(
  css,
  'field',
  'group',
  'input',
  'segment',
  'toggle',
  'popover',
  'calendar',
  'calendarHeader',
  'nav',
  'cell',
);

/** The dates' locale (ADR-0010): Indian English, read and typed dd/mm/yyyy. */
export const DATE_LOCALE = 'en-IN';

/**
 * The first year a typed date is taken from: the year segment holds 2, 20 and 202 on the
 * way to 2026, and those half-typed years are not sent.
 */
const FIRST_TYPED_YEAR = 1000;

/** An ISO `yyyy-mm-dd` as a calendar date, or null when absent or not a date. */
function toDate(iso: string | undefined): CalendarDate | null {
  if (iso === undefined) return null;
  try {
    return parseDate(iso);
  } catch {
    return null;
  }
}

export interface DateFieldProps {
  label: string;
  /** ISO `yyyy-mm-dd`, or undefined when empty. */
  value: string | undefined;
  /** Called with the ISO date, or undefined once the field is emptied. */
  onChange: (iso: string | undefined) => void;
  /** The earliest and latest dates allowed, ISO. */
  min?: string | undefined;
  max?: string | undefined;
  isRequired?: boolean | undefined;
  isInvalid?: boolean | undefined;
  /** The id of a message about this field, e.g. a range error shown beside it. */
  'aria-describedby'?: string | undefined;
  /** The form field name, for a field inside a form. */
  name?: string | undefined;
  className?: string | undefined;
}

/**
 * The one date input (React Aria DatePicker): dd/mm/yyyy segments to type in, and a
 * calendar. The page keeps ISO `yyyy-mm-dd`, in the URL and in the API.
 */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  isRequired,
  isInvalid,
  'aria-describedby': describedBy,
  name,
  className,
}: DateFieldProps) {
  // The date being typed: it holds a half-typed year the page doesn't see, and follows
  // the page's value when that changes another way (a link, Back, Clear filters).
  const [date, setDate] = useState(() => toDate(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setDate(toDate(value));
  }
  return (
    <I18nProvider locale={DATE_LOCALE}>
      <DatePicker
        className={className === undefined ? styles.field : `${styles.field} ${className}`}
        value={date}
        onChange={(next) => {
          setDate(next);
          const iso = next === null ? undefined : next.toString();
          if (iso === value || (next !== null && next.year < FIRST_TYPED_YEAR)) return;
          setShown(iso);
          onChange(iso);
        }}
        minValue={toDate(min)}
        maxValue={toDate(max)}
        {...(isRequired === undefined ? {} : { isRequired })}
        {...(isInvalid === undefined ? {} : { isInvalid })}
        {...(describedBy === undefined ? {} : { 'aria-describedby': describedBy })}
        {...(name === undefined ? {} : { name })}
        validationBehavior="aria"
        granularity="day"
        shouldForceLeadingZeros
      >
        <Label>{label}</Label>
        <Group className={styles.group}>
          <DateInput className={styles.input}>
            {(segment) => <DateSegment className={styles.segment} segment={segment} />}
          </DateInput>
          <Button className={styles.toggle}>
            <CalendarIcon />
          </Button>
        </Group>
        <Popover className={styles.popover}>
          <Dialog>
            <Calendar className={styles.calendar}>
              <header className={styles.calendarHeader}>
                <Button className={styles.nav} slot="previous">
                  ‹
                </Button>
                <Heading />
                <Button className={styles.nav} slot="next">
                  ›
                </Button>
              </header>
              <CalendarGrid>
                {(date) => <CalendarCell className={styles.cell} date={date} />}
              </CalendarGrid>
            </Calendar>
          </Dialog>
        </Popover>
      </DatePicker>
    </I18nProvider>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M6 2a1 1 0 0 1 1 1v1h6V3a1 1 0 1 1 2 0v1h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1V3a1 1 0 0 1 1-1Zm10 7H4v7h12V9Z"
      />
    </svg>
  );
}
