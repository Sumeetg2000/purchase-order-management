import type { ReactNode } from 'react';
import { classes } from '../styles/classes';
import css from './ui.module.css';

const styles = classes(css, 'pageHeader', 'titleRow', 'description', 'headerActions');

interface PageHeaderProps {
  /** A back link, shown above the title on sub-pages. */
  back?: ReactNode;
  title: ReactNode;
  /** Status pills beside the title, outside the heading so its name stays the title. */
  status?: ReactNode;
  description?: ReactNode;
  /** Buttons or links, shown on the right (below the title on narrow screens). */
  actions?: ReactNode;
}

/** The top of every page: an optional back link, its one h1, an optional line under it, and its actions. */
export function PageHeader({ back, title, status, description, actions }: PageHeaderProps) {
  return (
    <div className={styles.pageHeader}>
      <div>
        {back}
        <div className={styles.titleRow}>
          <h1>{title}</h1>
          {status}
        </div>
        {description !== undefined && <p className={styles.description}>{description}</p>}
      </div>
      {actions !== undefined && <div className={styles.headerActions}>{actions}</div>}
    </div>
  );
}
