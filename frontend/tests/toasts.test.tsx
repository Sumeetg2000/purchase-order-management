import { act, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_TOASTS,
  TOAST_TIMEOUT_MS,
  ToastProvider,
  useFailureToast,
  useToast,
} from '../src/components/Toasts';
import { HEADER_HEIGHT_PROPERTY } from '../src/app/header-height';
import { axeViolations } from './support/axe';
import { fakeApi, json, ME } from './support/fake-api';
import { renderApp } from './support/render-app';

// Toasts (ADR-0018): a success is polite and closes itself after a while (not while
// hovered or focused); an error or warning is an alert that stays until dismissed or the
// action is retried. At most MAX_TOASTS, and a success never pushes out an error.

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let failed = 0;

function Harness() {
  const toast = useToast();
  return (
    <main id="main" tabIndex={-1}>
      <button
        type="button"
        onClick={() => {
          toast.success('PO-1 saved');
        }}
      >
        Save
      </button>
      <button
        type="button"
        onClick={() => {
          failed += 1;
          toast.problem(`Failure ${String(failed)}`, {
            action: {
              label: 'Reload',
              onAction: () => {
                toast.success('Reloaded');
              },
            },
          });
        }}
      >
        Fail
      </button>
    </main>
  );
}

/** A form whose failure lasts until it is sent again. */
function RetryForm() {
  const [failure, setFailure] = useState<string>();
  useFailureToast(failure, (message) => ({ message }));
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFailure('Too many attempts. Try again in 2 minutes.');
        }}
      >
        Send
      </button>
      <button
        type="button"
        onClick={() => {
          setFailure(undefined);
        }}
      >
        Retry
      </button>
    </>
  );
}

const notifications = () => screen.getByRole('status', { name: 'Notifications' });

function renderHarness() {
  failed = 0;
  render(
    <ToastProvider>
      <Harness />
      <RetryForm />
    </ToastProvider>,
  );
}

describe('[NFR-FE-05] toasts', () => {
  it('[NFR-FE-05] a saved name is confirmed in the Notifications toast, not in the form', async () => {
    fakeApi({
      'GET /me': () => json(200, ME),
      'GET /auth/sessions': () => json(200, { items: [], page: 1, pageSize: 20, total: 0 }),
      'PATCH /me': () => json(200, { ...ME, name: 'Asha R. Rao' }),
    });
    const { user } = renderApp('/profile');
    const name = await screen.findByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Asha R. Rao');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await within(notifications()).findByText('Name saved as Asha R. Rao')).toBeVisible();
    const details = screen.getByRole('region', { name: 'Your details' });
    expect(within(details).queryByText(/Name saved/)).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('[NFR-FE-05] a success closes itself after the timeout, but not while the pointer is on it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(notifications()).toHaveTextContent('PO-1 saved');
    await user.hover(notifications());
    act(() => {
      vi.advanceTimersByTime(TOAST_TIMEOUT_MS * 2);
    });
    expect(notifications()).toHaveTextContent('PO-1 saved');
    await user.unhover(notifications());
    act(() => {
      vi.advanceTimersByTime(TOAST_TIMEOUT_MS);
    });
    expect(notifications()).toBeEmptyDOMElement();
  });

  it('[NFR-FE-05] an error is an alert that stays past the timeout until dismissed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Failure 1');
    act(() => {
      vi.advanceTimersByTime(TOAST_TIMEOUT_MS * 3);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Failure 1');
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("[NFR-FE-05] an error's action runs and closes it", async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(notifications()).toHaveTextContent('Reloaded');
  });

  it('[NFR-FE-05] a failure toast goes when the action is retried', async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Too many attempts. Try again in 2 minutes.',
    );
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('[NFR-FE-05] at most three stack; a success never pushes out an error', async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    for (let i = 0; i < MAX_TOASTS; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Fail' }));
    }
    // The success made room for the third error. The newest is on top.
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Failure 3',
      'Failure 2',
      'Failure 1',
    ]);
    expect(notifications()).toBeEmptyDOMElement();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getAllByRole('alert')).toHaveLength(MAX_TOASTS);
    expect(notifications()).toBeEmptyDOMElement();
    // A fourth error drops the oldest.
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Failure 4',
      'Failure 3',
      'Failure 2',
    ]);
  });

  it('[NFR-FE-05] the newest toast is on top, a success included', async () => {
    const user = userEvent.setup();
    renderHarness();
    const card = () => notifications().parentElement;
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    // The success is the newest: shown above the error, though it stays last in the page.
    expect(card()).toHaveStyle({ order: '-1' });
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    expect(card()).not.toHaveStyle({ order: '-1' });
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Failure 2',
      'Failure 1',
    ]);
  });

  it('[NFR-FE-05] the stack sits below the app header, whose height the shell publishes', async () => {
    fakeApi({ 'GET /me': () => json(200, ME) });
    renderApp('/profile');
    await screen.findByRole('banner');
    expect(document.documentElement.style.getPropertyValue(HEADER_HEIGHT_PROPERTY)).toMatch(
      /^\d+(\.\d+)?px$/,
    );
    // The stylesheet reads the same property the shell sets.
    const sheet = readFileSync(resolve(__dirname, '../src/components/Toasts.module.css'), 'utf8');
    expect(sheet).toContain(`var(${HEADER_HEIGHT_PROPERTY}`);
  });

  it('[NFR-FE-05] Dismiss closes it from the keyboard and moves focus to the page', async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dismiss = screen.getByRole('button', { name: 'Dismiss notification' });
    dismiss.focus();
    await user.keyboard('{Enter}');
    expect(notifications()).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Dismiss notification' })).toBeNull();
    expect(document.getElementById('main')).toHaveFocus();
  });

  it('[NFR-FE-05] the same message again is shown again', async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(notifications()).toHaveTextContent('PO-1 saved');
  });
});
