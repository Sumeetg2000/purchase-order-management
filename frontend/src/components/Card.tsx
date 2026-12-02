import type { HTMLAttributes } from 'react';
import { classes } from '../styles/classes';
import css from './ui.module.css';

const styles = classes(css, 'card');

/** A white panel with a border, for a group of content on a page. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={className ? `${styles.card} ${className}` : styles.card} />;
}
