import type { ReactNode } from 'react';
import { classes } from '../styles/classes';
import css from './AccountLayout.module.css';

const styles = classes(css, 'page', 'brand', 'mark', 'card');

/** The logged-out pages: the product name over a centred card. */
export function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <p className={styles.brand}>
        <span className={styles.mark} aria-hidden="true" />
        Purchase Orders
      </p>
      <div className={styles.card}>{children}</div>
    </div>
  );
}
