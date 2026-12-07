import { useEffect, useRef, useState } from 'react';

/**
 * After a save the API refused (ADR-0018): focus moves to the form's first field marked
 * invalid, once its errors have rendered, so the user starts where the fix is. Put `ref` on
 * the form and call `focusFirstError` with the refusal.
 */
export function useFocusFirstError() {
  const ref = useRef<HTMLFormElement>(null);
  const [requests, setRequests] = useState(0);
  useEffect(() => {
    if (requests === 0) return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [requests]);
  return {
    ref,
    focusFirstError: () => {
      setRequests((count) => count + 1);
    },
  };
}
