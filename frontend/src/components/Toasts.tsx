import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { classes } from '../styles/classes';
import css from './Toasts.module.css';

const styles = classes(css, 'region', 'toast', 'icon', 'body', 'action', 'dismiss');

/** How long a success toast stays, unless the pointer or focus is on it (ADR-0018). */
export const TOAST_TIMEOUT_MS = 6000;
/** At most this many toasts on screen; errors outrank a success. */
export const MAX_TOASTS = 3;

/** An error or warning toast stays until dismissed or the action is retried. */
export type ProblemTone = 'error' | 'warning';
type ToastTone = 'success' | ProblemTone;

export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ProblemToastOptions {
  tone?: ProblemTone;
  action?: ToastAction;
}

export interface Toasts {
  /** A short confirmation of an action, naming what it acted on. Replaces an earlier one. */
  success: (message: string) => void;
  /** A failure or warning: returns its id, for `dismiss` when the action is retried. */
  problem: (message: string, options?: ProblemToastOptions) => number;
  dismiss: (id: number) => void;
}

interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
}

const ToastContext = createContext<Toasts | null>(null);

export function useToast(): Toasts {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error('useToast is used outside a ToastProvider');
  return toasts;
}

/** Drops the oldest toast over the limit: a success first, then the oldest problem. */
function capped(list: Toast[]): Toast[] {
  if (list.length <= MAX_TOASTS) return list;
  const success = list.find((toast) => toast.tone === 'success');
  const drop = success ?? list[0];
  return capped(list.filter((toast) => toast !== drop));
}

/**
 * The app's toasts (ADR-0018), above the routes so they survive navigation. Successes go
 * through one polite live region that is always in the page; errors and warnings are
 * alerts. The newest is on top.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const count = useRef(0);
  const toasts = useMemo<Toasts>(
    () => ({
      success: (message) => {
        count.current += 1;
        const toast: Toast = { id: count.current, tone: 'success', message };
        setList((now) => {
          const problems = now.filter((shown) => shown.tone !== 'success');
          // A success never pushes out an open error.
          return problems.length >= MAX_TOASTS ? problems : [...problems, toast];
        });
      },
      problem: (message, { tone = 'error', action } = {}) => {
        count.current += 1;
        const toast: Toast = { id: count.current, tone, message, ...(action ? { action } : {}) };
        setList((now) => capped([...now, toast]));
        return toast.id;
      },
      dismiss: (id) => {
        setList((now) => now.filter((shown) => shown.id !== id));
      },
    }),
    [],
  );
  return (
    <ToastContext value={toasts}>
      {children}
      <ToastRegion list={list} onDismiss={toasts.dismiss} />
    </ToastContext>
  );
}

/**
 * Shows a form's failure as an error toast while it lasts: a retry clears the failure and
 * so the toast; so does leaving the form. `describe` returns undefined for a failure the
 * form shows by its field instead.
 */
export function useFailureToast<F>(
  failure: F | undefined,
  describe: (failure: F) => { message: string; action?: ToastAction } | undefined,
  tone: ProblemTone = 'error',
) {
  const { problem, dismiss } = useToast();
  const describeNow = useRef(describe);
  useEffect(() => {
    describeNow.current = describe;
  });
  useEffect(() => {
    if (failure === undefined) return;
    const shown = describeNow.current(failure);
    if (!shown) return;
    const id = problem(shown.message, shown.action ? { tone, action: shown.action } : { tone });
    return () => {
      dismiss(id);
    };
  }, [failure, problem, dismiss, tone]);
}

function ToastRegion({ list, onDismiss }: { list: Toast[]; onDismiss: (id: number) => void }) {
  const region = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const success = list.find((toast) => toast.tone === 'success');
  // Newest first, in the page as on screen.
  const problems = list.filter((toast) => toast.tone !== 'success').reverse();
  // The success live region stays last in the page, so it is never moved; when it holds
  // the newest message it is shown first.
  const successOnTop = success !== undefined && problems.every((toast) => toast.id < success.id);

  const dismiss = useCallback(
    (id: number) => {
      // Focus on a button of the toast would be lost with it: move it to the page's main
      // content, or let it go back to the document on the account pages, which have none.
      const active = document.activeElement;
      if (active instanceof HTMLElement && region.current?.contains(active)) {
        const main = document.getElementById('main');
        if (main) main.focus();
        else active.blur();
        setFocused(false);
      }
      onDismiss(id);
    },
    [onDismiss],
  );

  useEffect(() => {
    if (!success || hovered || focused) return;
    const timer = setTimeout(() => {
      dismiss(success.id);
    }, TOAST_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [success, hovered, focused, dismiss]);

  const close = (toast: Toast) => (
    <button
      type="button"
      className={styles.dismiss}
      aria-label="Dismiss notification"
      onClick={() => {
        dismiss(toast.id);
      }}
    >
      <span aria-hidden="true">×</span>
    </button>
  );

  return (
    <div
      ref={region}
      className={styles.region}
      onPointerEnter={() => {
        setHovered(true);
      }}
      onPointerLeave={() => {
        setHovered(false);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {problems.map((toast) => (
        <div key={toast.id} className={styles.toast} data-tone={toast.tone}>
          <ToneIcon tone={toast.tone} />
          <div className={styles.body}>
            <p role="alert">{toast.message}</p>
            {toast.action && (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  toast.action?.onAction();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
          {close(toast)}
        </div>
      ))}
      {/* Always in the page, so what is put in it is announced. */}
      <div
        className={styles.toast}
        data-tone="success"
        data-open={success ? '' : undefined}
        style={successOnTop ? { order: -1 } : undefined}
      >
        {success && <ToneIcon tone="success" />}
        <div role="status" aria-label="Notifications" className={styles.body}>
          {success && <p key={success.id}>{success.message}</p>}
        </div>
        {success && close(success)}
      </div>
    </div>
  );
}

/** The tone's mark, beside its colour: never colour alone. */
function ToneIcon({ tone }: { tone: ToastTone }) {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="9" fill="currentColor" />
      {tone === 'success' ? (
        <path d="M6 10.5l2.5 2.5L14 7.5" fill="none" stroke="#fff" strokeWidth="2" />
      ) : tone === 'error' ? (
        <path d="M7 7l6 6M13 7l-6 6" fill="none" stroke="#fff" strokeWidth="2" />
      ) : (
        <path d="M10 5.5v5.5M10 13.5v1.5" fill="none" stroke="#fff" strokeWidth="2" />
      )}
    </svg>
  );
}
