import type { ReactNode } from 'react';
import { classes } from '../styles/classes';
import type { BadgeTone } from './StatusBadge';
import css from './Timeline.module.css';

const styles = classes(css, 'timeline', 'item', 'title', 'meta');

interface TimelineProps {
  /** `ol` for events in order; `dl` for named steps (a term and its state). */
  as?: 'ol' | 'ul' | 'dl';
  'aria-label'?: string;
  children: ReactNode;
}

/** A vertical timeline: a line down the left, a dot per entry. */
export function Timeline({ as: Tag = 'ol', children, ...props }: TimelineProps) {
  return (
    <Tag {...props} className={styles.timeline}>
      {children}
    </Tag>
  );
}

interface TimelineItemProps {
  /** `div` inside a `dl` (a term and its description); `li` otherwise. */
  as?: 'li' | 'div';
  /** The dot's colour; the entry's words always say the same. */
  tone?: BadgeTone;
  children: ReactNode;
}

export function TimelineItem({ as: Tag = 'li', tone = 'neutral', children }: TimelineItemProps) {
  return (
    <Tag className={styles.item} data-tone={tone}>
      {children}
    </Tag>
  );
}

/** The entry's first line, and the small muted line under it. */
export const timelineText = { title: styles.title, meta: styles.meta };
