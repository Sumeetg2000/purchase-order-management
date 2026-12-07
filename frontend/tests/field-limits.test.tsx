import { EMAIL_MAX_LENGTH, PASSWORD_MAX_LENGTH, USER_NAME_MAX_LENGTH } from '@po/contracts';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, problem } from './support/fake-api';
import { renderApp } from './support/render-app';

// Each account field stops at the contract's limit, so what is typed is what the API takes
// (ADR-0018): email 254, name 100, a new password 128.

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function loggedOut() {
  fakeApi({ 'GET /me': () => problem(401, 'UNAUTHENTICATED') });
}

const limit = (label: string) => screen.getByLabelText(label).getAttribute('maxlength');

describe('[NFR-FE-08] field limits from the contract', () => {
  it('[NFR-FE-08] sign up: name and email', async () => {
    loggedOut();
    renderApp('/signup');
    await screen.findByLabelText('Work email');
    expect(limit('Name')).toBe(String(USER_NAME_MAX_LENGTH));
    expect(limit('Work email')).toBe(String(EMAIL_MAX_LENGTH));
  });

  it('[NFR-FE-08] log in and forgot password: email', async () => {
    loggedOut();
    renderApp('/login');
    await screen.findByLabelText('Email');
    expect(limit('Email')).toBe(String(EMAIL_MAX_LENGTH));
    vi.unstubAllGlobals();
    loggedOut();
    renderApp('/forgot-password');
    expect((await screen.findAllByLabelText('Email')).at(-1)).toHaveAttribute(
      'maxlength',
      String(EMAIL_MAX_LENGTH),
    );
  });

  it('[NFR-FE-08] reset password: the new password and its confirmation', async () => {
    loggedOut();
    window.history.replaceState(null, '', `/reset-password#token=${'A'.repeat(43)}`);
    renderApp(`/reset-password#token=${'A'.repeat(43)}`);
    await screen.findByLabelText('New password');
    expect(limit('New password')).toBe(String(PASSWORD_MAX_LENGTH));
    expect(limit('Confirm password')).toBe(String(PASSWORD_MAX_LENGTH));
  });
});
