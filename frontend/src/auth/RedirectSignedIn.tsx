import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { useCurrentUser } from './current-user';
import { safeReturnTo, type LoginState } from './return-to';

/**
 * The logged-out pages (login, signup, forgot and reset password): a user who is already
 * logged in goes on to the page to return to, or Home (ADR-0018). Not after a logout: the
 * login page forgets that user itself once it shows.
 */
export function RedirectSignedIn() {
  const location = useLocation();
  const [params] = useSearchParams();
  const user = useCurrentUser();
  const loggedOut = (location.state as LoginState | null)?.loggedOut === true;
  // While the user is read the page shows: most who come here are logged out.
  if (!loggedOut && user.data)
    return <Navigate to={safeReturnTo(params.get('returnTo'))} replace />;
  return <Outlet />;
}
