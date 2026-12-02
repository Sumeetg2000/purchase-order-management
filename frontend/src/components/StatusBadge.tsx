import type { ReactNode } from 'react';
import { classes } from '../styles/classes';
import css from './ui.module.css';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const styles = classes(css, 'neutral', 'info', 'success', 'warning', 'danger');

/** A status as a small pill: the text says it, the colour only supports it. */
export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return <span className={styles[tone]}>{children}</span>;
}
