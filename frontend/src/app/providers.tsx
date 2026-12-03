import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from '../components/Toasts';
import { isRetryable } from '../errors/messages';
import { problemFrom } from '../errors/problem';
import { DEFAULT_STALE_TIME_MS } from './stale-times';

/**
 * Retries are automatic only for temporary failures (an unreachable API, 503-class codes);
 * anything else is shown at once.
 */
const MAX_AUTOMATIC_RETRIES = 2;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        retry: (failures, error) =>
          failures < MAX_AUTOMATIC_RETRIES && isRetryable(problemFrom(error).code),
      },
    },
  });
}

/**
 * App-wide providers: the TanStack Query client, and the toast, above the routes so a
 * confirmation survives navigation and account pages can show one too.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}
