import { describe, expect, it } from 'vitest';
import { hashToken } from '../../src/tokens/one-time.js';
import { accountsHarness, type AccountsHarness } from '../support/accounts.js';

// Signup, verification and resend (ADR-0017 "Signup and verification", amended
// 2026-11-30: email-first; the link's owner chooses the password).

const NEW_PASSWORD = 'a fresh signup passphrase';

function signup(h: AccountsHarness, email: string, ip = '10.0.0.1', extra: object = {}) {
  return h.post('/auth/signup', { name: 'Ravi Kumar', email, ...extra }, ip);
}

/** The token in the newest verification email to an address. */
async function linkTokenFor(h: AccountsHarness, email: string): Promise<string> {
  const mail = (await h.sentMail()).filter((m) => m.to === email && m.template === 'verify_email');
  const token = /\/verify-email#token=([A-Za-z0-9_-]+)/.exec(mail.at(-1)?.text ?? '')?.[1];
  if (!token) throw new Error(`no verification link sent to ${email}`);
  return token;
}

const verify = (
  h: AccountsHarness,
  token: string,
  newPassword = NEW_PASSWORD,
  name = 'Ravi Kumar',
) => h.post('/auth/verify-email', { token, name, newPassword });

const lookup = (h: AccountsHarness, token: string) =>
  h.post('/auth/verify-email/lookup', { token });

const unusedLinks = async (h: AccountsHarness) =>
  h.query('SELECT used_at FROM one_time_tokens WHERE used_at IS NOT NULL');

describe('[FR-ACC-01] signup', () => {
  it('[FR-ACC-01] creates an unverified account with no role and sends a verification link', async () => {
    const h = await accountsHarness();
    const res = await signup(h, 'ravi@example.local');
    expect(res.status).toBe(202);
    expect(res.text).toBe('');
    expect(
      await h.query('SELECT name, email, roles, status FROM users WHERE email = $1', [
        'ravi@example.local',
      ]),
    ).toEqual([
      { name: 'Ravi Kumar', email: 'ravi@example.local', roles: [], status: 'UNVERIFIED' },
    ]);
    const [mail] = await h.sentMail();
    expect(mail).toMatchObject({ template: 'verify_email', to: 'ravi@example.local' });
    expect(mail?.text).toMatch(/^http:\/\/localhost:8080\/verify-email#token=[A-Za-z0-9_-]{43}$/m);
  });

  it("[FR-ACC-02] the verification email tells someone who didn't sign up that they can ignore it", async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const [mail] = await h.sentMail();
    const advice =
      "If you didn't sign up, ignore this email: nothing happens until the link is used.";
    expect(mail?.text).toContain(advice);
    expect(mail?.html).toContain(advice);
  });

  it('[FR-ACC-01] audits the signup as the user themself, with the email domain and no role', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    expect(
      await h.query(
        `SELECT action, actor_type, acting_role, actor_email, details FROM audit_entries`,
      ),
    ).toEqual([
      {
        action: 'USER_SIGNED_UP',
        actor_type: 'USER',
        acting_role: 'SELF',
        actor_email: 'ravi@example.local',
        details: { emailDomain: 'example.local', roles: [] },
      },
    ]);
  });

  it('[FR-ACC-01] matches the domain whatever its case, and stores the email lower-cased', async () => {
    const h = await accountsHarness();
    expect((await signup(h, 'Ravi@EXAMPLE.Local')).status).toBe(202);
    expect(await h.query('SELECT email FROM users')).toEqual([{ email: 'ravi@example.local' }]);
  });

  it('[FR-ACC-01] refuses a domain that is not allowed, creating nothing', async () => {
    const h = await accountsHarness();
    const res = await signup(h, 'ravi@elsewhere.example');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'SIGNUP_DOMAIN_NOT_ALLOWED' });
    expect(await h.query('SELECT 1 FROM users')).toEqual([]);
  });

  it.each(['ACTIVE', 'DEACTIVATED'])(
    '[FR-ACC-01] an email that has an account (%s) is 409 EMAIL_IN_USE, and nothing is created or sent',
    async (status) => {
      const h = await accountsHarness();
      const existing = await h.seedUser({ status });
      const res = await signup(h, existing.email);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'EMAIL_IN_USE' });
      expect(await h.query('SELECT 1 FROM users')).toHaveLength(1);
      expect(await h.sentMail()).toEqual([]);
    },
  );

  it('[FR-ACC-02] signing up again with an unverified email sends a new link and changes nothing else', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const first = await linkTokenFor(h, 'ravi@example.local');
    const again = await h.post('/auth/signup', {
      name: 'Someone Else',
      email: 'Ravi@example.local',
    });
    expect(again.status).toBe(202);
    expect(await h.query('SELECT name, status FROM users')).toEqual([
      { name: 'Ravi Kumar', status: 'UNVERIFIED' },
    ]);
    const second = await linkTokenFor(h, 'ravi@example.local');
    expect(second).not.toBe(first);
    expect((await verify(h, first)).body).toMatchObject({ code: 'TOKEN_SUPERSEDED' });
    expect((await verify(h, second)).status).toBe(200);
  });

  it('[FR-ACC-01] signup asks for no password: one in the body is refused, creating nothing', async () => {
    const h = await accountsHarness();
    const res = await signup(h, 'ravi@example.local', '10.0.0.1', { password: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'body.password', code: 'UNKNOWN_FIELD' }],
    });
    expect(await h.query('SELECT 1 FROM users')).toEqual([]);
  });

  it('[FR-ACC-01] the new account has no password until its link is used', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    expect(await h.query('SELECT password_hash FROM users')).toEqual([{ password_hash: null }]);
  });

  it('[FR-ACC-01] a new signup logging in before opening the link is told to verify, not to set a password', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const res = await h.login('ravi@example.local', NEW_PASSWORD);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_NOT_VERIFIED' });
  });

  it.each([
    ['roles', { roles: ['ADMIN'] }],
    ['status', { status: 'ACTIVE' }],
  ])('[FR-ACC-01] a body with %s is refused, creating nothing', async (field, extra) => {
    const h = await accountsHarness();
    const res = await signup(h, 'ravi@example.local', '10.0.0.1', extra);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: `body.${field}`, code: 'UNKNOWN_FIELD' }],
    });
    expect(await h.query('SELECT 1 FROM users')).toEqual([]);
  });

  it('[NFR-SEC-08] the 6th signup from one address within an hour is 429', async () => {
    const h = await accountsHarness();
    for (let i = 0; i < 5; i += 1) {
      expect((await signup(h, `r${String(i)}@example.local`, '10.7.7.7')).status).toBe(202);
    }
    const res = await signup(h, 'r6@example.local', '10.7.7.7');
    expect(res.status).toBe(429);
    expect(Number(res.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('[NFR-SEC-08] the 4th signup for one email within an hour is 429, whatever the address', async () => {
    const h = await accountsHarness();
    for (let i = 0; i < 3; i += 1) await signup(h, 'ravi@example.local', `10.0.3.${String(i)}`);
    expect((await signup(h, 'ravi@example.local', '10.0.4.1')).status).toBe(429);
  });

  it('[NFR-SEC-06] logs the signup as a security event', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    expect(h.logs.some((line) => line['event'] === 'signup')).toBe(true);
  });
});

describe('[FR-ACC-02] the link chooses the password and verifies the email', () => {
  it('[FR-ACC-02] sets the password, activates the account and answers its email, without a session', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const res = await verify(h, await linkTokenFor(h, 'ravi@example.local'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ email: 'ravi@example.local' });
    expect(res.get('Set-Cookie')).toBeUndefined();
    expect(await h.query('SELECT status, version FROM users')).toEqual([
      { status: 'ACTIVE', version: 2 },
    ]);
    expect((await h.login('ravi@example.local', NEW_PASSWORD)).status).toBe(200);
  });

  it('[FR-ACC-02] audits the verification as the user themself, by link, and never logs the password', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    await verify(h, await linkTokenFor(h, 'ravi@example.local'));
    expect(
      await h.query(
        `SELECT details, acting_role FROM audit_entries WHERE action = 'USER_EMAIL_VERIFIED'`,
      ),
    ).toEqual([{ details: { via: 'link' }, acting_role: 'SELF' }]);
    expect(h.logs.some((line) => line['event'] === 'email_verified')).toBe(true);
    expect(JSON.stringify(h.logs)).not.toContain(NEW_PASSWORD);
  });

  it.each([
    ['short', 'too short', 'PASSWORD_TOO_SHORT'],
    ['common', 'Password1234', 'PASSWORD_TOO_COMMON'],
  ])(
    '[FR-ACC-04] a %s password is refused on body.newPassword, activating nothing; the link stays unused',
    async (_case, password, code) => {
      const h = await accountsHarness();
      await signup(h, 'ravi@example.local');
      const token = await linkTokenFor(h, 'ravi@example.local');
      const res = await verify(h, token, password);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ path: 'body.newPassword', code }],
      });
      expect(await h.query('SELECT status, password_hash FROM users')).toEqual([
        { status: 'UNVERIFIED', password_hash: null },
      ]);
      expect(await unusedLinks(h)).toEqual([]);
      expect((await verify(h, token)).status).toBe(200);
    },
  );

  it('[FR-ACC-02] a body without newPassword, or with the old password field, is 400 and activates nothing', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    expect((await h.post('/auth/verify-email', { token, name: 'Ravi Kumar' })).status).toBe(400);
    expect(
      (await h.post('/auth/verify-email', { token, name: 'Ravi Kumar', password: NEW_PASSWORD }))
        .body,
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await h.query('SELECT status FROM users')).toEqual([{ status: 'UNVERIFIED' }]);
  });

  it('[FR-ACC-02] a link for an account deactivated since is 401 ACCOUNT_DEACTIVATED, and stays unused', async () => {
    const h = await accountsHarness();
    const user = await h.seedUser({ status: 'UNVERIFIED' });
    const token = await h.issue(user.id, 'VERIFY_EMAIL');
    await h.query('SET session_replication_role = replica');
    await h.query(`UPDATE users SET status = 'DEACTIVATED', deactivated_at = now() WHERE id = $1`, [
      user.id,
    ]);
    const res = await verify(h, token);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
    expect(await unusedLinks(h)).toEqual([]);
    expect(h.logs.some((line) => line['event'] === 'email_verified')).toBe(false);
  });

  it('[FR-ACC-02] a link for an account already active is 409 ACCOUNT_ALREADY_VERIFIED, and its password stays', async () => {
    const h = await accountsHarness();
    const user = await h.seedUser({ status: 'ACTIVE' });
    const token = await h.issue(user.id, 'VERIFY_EMAIL');
    const res = await verify(h, token);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_ALREADY_VERIFIED' });
    expect((await h.login(user.email, user.password)).status).toBe(200);
    expect((await h.login(user.email, NEW_PASSWORD)).body).toMatchObject({
      code: 'INCORRECT_PASSWORD',
    });
  });

  it('[FR-ACC-02] a squatter never holds a password or keeps their name: the mailbox owner chooses both from the link', async () => {
    const h = await accountsHarness();
    await h.post('/auth/signup', { name: 'Squatter', email: 'ravi@example.local' }, '10.9.9.9');
    // The real owner signs up too, and gets a link of their own; it shows the squatter's name.
    expect((await signup(h, 'ravi@example.local')).status).toBe(202);
    const token = await linkTokenFor(h, 'ravi@example.local');
    expect((await lookup(h, token)).body).toEqual({
      name: 'Squatter',
      email: 'ravi@example.local',
    });
    expect((await verify(h, token)).status).toBe(200);
    expect((await h.login('ravi@example.local', NEW_PASSWORD)).status).toBe(200);
    expect(await h.query('SELECT name FROM users')).toEqual([{ name: 'Ravi Kumar' }]);
  });

  it('[FR-ACC-02] a name edited on the page is saved and audited as a profile change', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    expect((await verify(h, token, NEW_PASSWORD, '  Ravi K.  ')).status).toBe(200);
    expect(await h.query('SELECT name FROM users')).toEqual([{ name: 'Ravi K.' }]);
    expect(
      await h.query(
        `SELECT details, acting_role FROM audit_entries WHERE action = 'USER_PROFILE_UPDATED'`,
      ),
    ).toEqual([{ details: { before: 'Ravi Kumar', after: 'Ravi K.' }, acting_role: 'SELF' }]);
  });

  it('[FR-ACC-02] the unchanged name writes no profile change', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    await verify(h, await linkTokenFor(h, 'ravi@example.local'));
    expect(
      await h.query(`SELECT 1 FROM audit_entries WHERE action = 'USER_PROFILE_UPDATED'`),
    ).toEqual([]);
  });

  it('[FR-ACC-02] a body without a name, or with an empty one, is 400 and activates nothing', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    const missing = await h.post('/auth/verify-email', { token, newPassword: NEW_PASSWORD });
    expect(missing.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [expect.objectContaining({ path: 'body.name' })],
    });
    expect((await verify(h, token, NEW_PASSWORD, '   ')).status).toBe(400);
    expect(await h.query('SELECT status FROM users')).toEqual([{ status: 'UNVERIFIED' }]);
    expect(await unusedLinks(h)).toEqual([]);
  });

  it('[FR-ACC-03] a used link is TOKEN_USED', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    await verify(h, token);
    expect((await verify(h, token)).body).toMatchObject({ code: 'TOKEN_USED' });
  });

  it('[FR-ACC-03] an expired link is TOKEN_EXPIRED', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    await h.query(
      `UPDATE one_time_tokens SET created_at = now() - interval '2 days',
                                  expires_at = now() - interval '1 second' WHERE token_hash = $1`,
      [hashToken(token)],
    );
    expect((await verify(h, token)).body).toMatchObject({ code: 'TOKEN_EXPIRED' });
  });

  it('[FR-ACC-03] an unknown token or a reset link is INVALID_TOKEN', async () => {
    const h = await accountsHarness();
    const user = await h.seedUser({ status: 'UNVERIFIED' });
    expect((await verify(h, 'not-a-real-token')).body).toMatchObject({ code: 'INVALID_TOKEN' });
    expect((await verify(h, await h.issue(user.id, 'RESET'))).body).toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('[FR-ACC-02] checks the link first, then deactivation, then the account state, then the password', async () => {
    const h = await accountsHarness();
    const user = await h.seedUser({ status: 'UNVERIFIED' });
    const token = await h.issue(user.id, 'VERIFY_EMAIL');
    await h.query('SET session_replication_role = replica');
    await h.query(`UPDATE users SET status = 'DEACTIVATED', deactivated_at = now() WHERE id = $1`, [
      user.id,
    ]);
    expect((await verify(h, 'not-a-real-token', 'Password1234')).body).toMatchObject({
      code: 'INVALID_TOKEN',
    });
    expect((await verify(h, token, 'Password1234')).body).toMatchObject({
      code: 'ACCOUNT_DEACTIVATED',
    });
    await h.query(`UPDATE users SET status = 'ACTIVE', deactivated_at = NULL WHERE id = $1`, [
      user.id,
    ]);
    expect((await verify(h, token, 'Password1234')).body).toMatchObject({
      code: 'ACCOUNT_ALREADY_VERIFIED',
    });
    await h.query(`UPDATE users SET status = 'UNVERIFIED' WHERE id = $1`, [user.id]);
    expect((await verify(h, token, 'Password1234')).body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'body.newPassword', code: 'PASSWORD_TOO_COMMON' }],
    });
    expect((await verify(h, token)).status).toBe(200);
  });
});

describe('[FR-ACC-02] looking up a verification link', () => {
  it("[FR-ACC-02] answers the account's name and email, and uses and changes nothing", async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const token = await linkTokenFor(h, 'ravi@example.local');
    const before = await h.query('SELECT count(*)::int AS n FROM audit_entries');
    const res = await lookup(h, token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: 'Ravi Kumar', email: 'ravi@example.local' });
    expect(res.get('Set-Cookie')).toBeUndefined();
    expect(await unusedLinks(h)).toEqual([]);
    expect(await h.query('SELECT count(*)::int AS n FROM audit_entries')).toEqual(before);
    expect(await h.query('SELECT status, version FROM users')).toEqual([
      { status: 'UNVERIFIED', version: 1 },
    ]);
    expect((await verify(h, token)).status).toBe(200);
  });

  it('[FR-ACC-03] refuses a link verify would refuse, with the same code', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const used = await linkTokenFor(h, 'ravi@example.local');
    await verify(h, used);
    expect((await lookup(h, used)).body).toMatchObject({ code: 'TOKEN_USED' });
    expect((await lookup(h, 'not-a-real-token')).body).toMatchObject({ code: 'INVALID_TOKEN' });

    const other = await h.seedUser({ status: 'UNVERIFIED' });
    expect((await lookup(h, await h.issue(other.id, 'RESET'))).body).toMatchObject({
      code: 'INVALID_TOKEN',
    });
    const superseded = await h.issue(other.id, 'VERIFY_EMAIL');
    const current = await h.issue(other.id, 'VERIFY_EMAIL');
    expect((await lookup(h, superseded)).body).toMatchObject({ code: 'TOKEN_SUPERSEDED' });
    await h.query(
      `UPDATE one_time_tokens SET created_at = now() - interval '2 days',
                                  expires_at = now() - interval '1 second' WHERE token_hash = $1`,
      [hashToken(current)],
    );
    expect((await lookup(h, current)).body).toMatchObject({ code: 'TOKEN_EXPIRED' });
  });

  it('[FR-ACC-02] a link for a deactivated account is 401, and for an active one 409', async () => {
    const h = await accountsHarness();
    const active = await h.seedUser({ status: 'ACTIVE' });
    const res = await lookup(h, await h.issue(active.id, 'VERIFY_EMAIL'));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_ALREADY_VERIFIED' });

    const gone = await h.seedUser({ status: 'UNVERIFIED' });
    const token = await h.issue(gone.id, 'VERIFY_EMAIL');
    await h.query('SET session_replication_role = replica');
    await h.query(`UPDATE users SET status = 'DEACTIVATED', deactivated_at = now() WHERE id = $1`, [
      gone.id,
    ]);
    const deactivated = await lookup(h, token);
    expect(deactivated.status).toBe(401);
    expect(deactivated.body).toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
  });

  it('[FR-ACC-02] a body without a token, or with another field, is 400', async () => {
    const h = await accountsHarness();
    expect((await h.post('/auth/verify-email/lookup', {})).status).toBe(400);
    expect((await h.post('/auth/verify-email/lookup', { token: 't', email: 'x' })).status).toBe(
      400,
    );
  });
});

describe('[FR-ACC-02] resend verification', () => {
  it('[FR-ACC-02] sends a new link, and the earlier one becomes TOKEN_SUPERSEDED', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    const first = await linkTokenFor(h, 'ravi@example.local');
    const res = await h.post('/auth/resend-verification', { email: 'Ravi@example.local' });
    expect(res.status).toBe(202);
    const second = await linkTokenFor(h, 'ravi@example.local');
    expect(second).not.toBe(first);
    expect((await verify(h, first)).body).toMatchObject({ code: 'TOKEN_SUPERSEDED' });
    expect((await verify(h, second)).status).toBe(200);
  });

  it.each([
    ['an unknown email', undefined, 404, 'ACCOUNT_NOT_FOUND'],
    ['an active account', 'ACTIVE', 409, 'ACCOUNT_ALREADY_VERIFIED'],
    ['a deactivated account', 'DEACTIVATED', 401, 'ACCOUNT_DEACTIVATED'],
  ])('[FR-ACC-02] for %s answers %s %s and sends nothing', async (_case, status, http, code) => {
    const h = await accountsHarness();
    const email = status ? (await h.seedUser({ status })).email : 'nobody@example.local';
    const res = await h.post('/auth/resend-verification', { email });
    expect(res.status).toBe(http);
    expect(res.body).toMatchObject({ code });
    expect(await h.sentMail()).toEqual([]);
  });

  it('[NFR-SEC-08] the 4th resend for one email within an hour is 429; one address may ask for many emails', async () => {
    const h = await accountsHarness();
    for (let i = 0; i < 12; i += 1) {
      expect(
        (
          await h.post(
            '/auth/resend-verification',
            { email: `n${String(i)}@example.local` },
            '10.8.8.8',
          )
        ).status,
      ).toBe(404);
    }
    const user = await h.seedUser({ status: 'UNVERIFIED' });
    for (let i = 0; i < 3; i += 1) {
      expect((await h.post('/auth/resend-verification', { email: user.email })).status).toBe(202);
    }
    expect((await h.post('/auth/resend-verification', { email: user.email })).status).toBe(429);
  });
});

describe('[FR-ACC-08] a verified user with no role', () => {
  it('[FR-ACC-08] logs in and reads their profile with no roles', async () => {
    const h = await accountsHarness();
    await signup(h, 'ravi@example.local');
    await verify(h, await linkTokenFor(h, 'ravi@example.local'));
    const jar = await h.loggedIn({
      id: '',
      email: 'ravi@example.local',
      name: '',
      password: NEW_PASSWORD,
    });
    expect((await h.get('/me', jar)).body).toMatchObject({ roles: [] });
    expect(
      await h.query('SELECT status FROM users WHERE email = $1', ['ravi@example.local']),
    ).toEqual([{ status: 'ACTIVE' }]);
  });
});
