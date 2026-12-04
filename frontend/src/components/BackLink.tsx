import { Link } from 'react-router';
import { classes } from '../styles/classes';
import css from './BackLink.module.css';

const styles = classes(css, 'backRow', 'backLink');

interface BackLinkProps {
  to: string;
  /** What the link goes back to: "Orders", a PO number, "Back to log in". */
  label: string;
}

/**
 * The way back from a sub-page, shown above its title. Its name starts "Back to", so it
 * isn't mistaken for the navigation's link of the same label, and still holds what it shows.
 */
export function BackLink({ to, label }: BackLinkProps) {
  const name = label.startsWith('Back to') ? label : `Back to ${label}`;
  return (
    <div className={styles.backRow}>
      <Link to={to} className={styles.backLink} aria-label={name}>
        <span aria-hidden="true">{'← '}</span>
        {label}
      </Link>
    </div>
  );
}
