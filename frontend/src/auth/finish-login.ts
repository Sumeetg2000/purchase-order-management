import type { Me } from '@po/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { CURRENT_USER_KEY } from './current-user';
import { clearEndedSession } from './session-events';

/** What follows a successful login, wherever it happens: login or a verification link. */
export function useFinishLogin() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (me: Me, to: string) => {
    clearEndedSession();
    // Logging in is the only way another user arrives in this tab: nothing cached for the
    // previous one (their sessions, access request, admin lists) may show, even briefly.
    queryClient.clear();
    queryClient.setQueryData(CURRENT_USER_KEY, me);
    await navigate(to, { replace: true });
  };
}
