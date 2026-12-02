import { Link } from 'react-router';
import { classes } from '../styles/classes';
import css from '../styles/page.module.css';

const styles = classes(css, 'message');

/** A page for a role the user doesn't hold. It only hides: the API refuses anyway. */
export function Forbidden() {
  return (
    <div className={styles.message}>
      <title>No access · Purchase Orders</title>
      <h1>You don&apos;t have access to this page</h1>
      <p>Your role doesn&apos;t include this page. Ask an administrator if you need it.</p>
      <p>
        <Link to="/">Go to the home page</Link>
      </p>
    </div>
  );
}
