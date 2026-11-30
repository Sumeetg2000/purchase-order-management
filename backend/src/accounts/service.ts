import {
  AppError,
  SELF_ACTING_ROLE,
  USER_STATUS,
  type EmailBody,
  type SignupBody,
  type TokenBody,
  type VerificationDetails,
  type VerifiedEmail,
  type VerifyEmailBody,
} from '@po/contracts';
import type { AppPrismaClient } from '../db/client.js';
import { violatedConstraint } from '../db/errors.js';
import { revokeUserSessions } from '../auth/repository.js';
import { commonPasswordError, hashPassword } from '../auth/passwords.js';
import { writeAudit } from '../audit/write.js';
import {
  actAs,
  withDatabase,
  type AuditedTransaction,
  type TransactionHooks,
  type TransactionRunner,
} from '../db/transaction.js';
import type { Clock } from '../lib/clock.js';
import type { RequestContext } from '../lib/request-context.js';
import type { MailDispatcher } from '../mail/dispatcher.js';
import { logSecurityEvent } from '../observability/security-log.js';
import type { RateLimiter } from '../rate-limit/service.js';
import { emailOneTimeLink } from '../tokens/email-link.js';
import { SYSTEM_ACTOR, userActor } from '../users/actor.js';
import { consumeToken, inspectToken, type TokenPurpose } from '../tokens/one-time.js';
import {
  activateUser,
  createSignupUser,
  findProfile,
  lockUser,
  lockUserByEmail,
  setPasswordAfterReset,
  updateUserName,
  type ProfileUser,
} from '../users/repository.js';

// Account self-service (ADR-0017): signup, verification by link, forgot-password, and
// setting a password by link.

interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

export interface AccountsService {
  /**
   * Sets a new password from a reset or set-password link: every session ends, any
   * lockout clears, and an unverified user becomes active, since the link proved they
   * control the mailbox.
   */
  resetPassword(input: ResetPasswordInput, ctx: RequestContext): Promise<void>;
  /**
   * Creates an UNVERIFIED account with no role and no password, and emails a verification
   * link. Signing up again with an address still unverified only sends a new link.
   */
  signup(input: SignupBody, ctx: RequestContext): Promise<void>;
  /**
   * Sets the password chosen from a verification link and activates the account, so only
   * the mailbox owner ever sets one. Answers the account's email; doesn't log in.
   */
  verifyEmail(input: VerifyEmailBody, ctx: RequestContext): Promise<VerifiedEmail>;
  /**
   * Who a verification link is for, refused as verify would refuse it, without using it:
   * the page shows the name so a squatter's never sticks.
   */
  lookupVerification(input: TokenBody): Promise<VerificationDetails>;
  /** Emails a new verification link to an unverified account; the old one stops working. */
  resendVerification(input: EmailBody, ctx: RequestContext): Promise<void>;
  /**
   * Emails a reset link to an unverified or active account; earlier reset links stop
   * working. Nothing else changes until the link is used.
   */
  forgotPassword(input: EmailBody, ctx: RequestContext): Promise<void>;
}

interface AccountsServiceDependencies {
  prisma: AppPrismaClient;
  transactions: TransactionRunner;
  rateLimiter: RateLimiter;
  mail: MailDispatcher;
  clock: Clock;
  /** APP_ORIGIN, for the links in emails. */
  appOrigin: string;
  /** SIGNUP_ALLOWED_DOMAINS, lower-cased. */
  signupDomains: readonly string[];
}

export function createAccountsService(deps: AccountsServiceDependencies): AccountsService {
  /** Issues a one-time token and emails its link once the transaction commits. */
  function emailLink(
    tx: AuditedTransaction,
    hooks: TransactionHooks,
    purpose: TokenPurpose,
    user: ProfileUser,
    ctx: RequestContext,
  ) {
    return emailOneTimeLink(tx, hooks, purpose, user, {
      mail: deps.mail,
      appOrigin: deps.appOrigin,
      logger: ctx.logger,
    });
  }

  return {
    signup: async (input, ctx) => {
      const email = input.email.toLowerCase();
      // Counted before anything else, so refused attempts count too (research R8).
      await deps.rateLimiter.hitAll([
        ['signup-ip', ctx.ip],
        ['signup-email', email],
      ]);
      const domain = email.slice(email.lastIndexOf('@') + 1);
      if (!deps.signupDomains.includes(domain)) throw new AppError('SIGNUP_DOMAIN_NOT_ALLOWED');
      const userId = await deps.transactions.run(
        // The system creates the account; then the new user acts for their own audit.
        { actor: SYSTEM_ACTOR, requestId: ctx.requestId, logger: ctx.logger },
        async (tx, hooks) => {
          // Under the user's lock, like resend: an address still unverified only gets a new
          // link, so its owner can claim it whoever signed up first (ADR-0017 "Squatting").
          const existing = await lockUserByEmail(tx, email);
          if (existing) {
            if (existing.status !== USER_STATUS.UNVERIFIED) throw new AppError('EMAIL_IN_USE');
            await emailLink(tx, hooks, 'VERIFY_EMAIL', existing, ctx);
            return undefined;
          }
          let user: ProfileUser;
          try {
            user = await createSignupUser(tx, { name: input.name, email });
          } catch (error) {
            // Someone else took the email since the lookup above.
            if (violatedConstraint(error) === 'users_email_key') {
              throw new AppError('EMAIL_IN_USE', { cause: error });
            }
            throw error;
          }
          await actAs(tx, userActor({ ...user, userId: user.id }, SELF_ACTING_ROLE), ctx.requestId);
          await writeAudit(tx, {
            action: 'USER_SIGNED_UP',
            entityType: 'user',
            entityId: user.id,
            details: { emailDomain: domain, roles: [] },
          });
          await emailLink(tx, hooks, 'VERIFY_EMAIL', user, ctx);
          return user.id;
        },
      );
      if (userId) {
        logSecurityEvent(ctx.logger, 'signup', { userId, ip: ctx.ip, userAgent: ctx.userAgent });
      }
    },

    verifyEmail: async (input, ctx) => {
      const common = commonPasswordError('body.newPassword', input.newPassword);
      const verified = await deps.transactions.run(
        { actor: SYSTEM_ACTOR, requestId: ctx.requestId, logger: ctx.logger },
        async (tx) => {
          const consumed = await consumeToken(tx, 'VERIFY_EMAIL', input.token);
          if (!consumed.ok) throw new AppError(consumed.code);
          const user = await lockUser(tx, consumed.userId);
          if (!user) throw new Error(`token for a user that does not exist: ${consumed.userId}`);
          // Each refusal below rolls back, so the link stays unused for the owner's retry.
          if (user.status === USER_STATUS.DEACTIVATED) throw new AppError('ACCOUNT_DEACTIVATED');
          // Active already (a reset verified it): the link may not replace that password.
          if (user.status !== USER_STATUS.UNVERIFIED) {
            throw new AppError('ACCOUNT_ALREADY_VERIFIED');
          }
          if (common) throw new AppError('VALIDATION_FAILED', { details: [common] });
          // Hashed only once the link proved valid, as reset-password does.
          const passwordHash = await hashPassword(input.newPassword);
          await actAs(tx, userActor({ ...user, userId: user.id }, SELF_ACTING_ROLE), ctx.requestId);
          await setPasswordAfterReset(tx, user.id, passwordHash);
          await activateUser(tx, user.id);
          // The name the mailbox owner confirmed, not whatever the first signup typed.
          if (input.name !== user.name) {
            await updateUserName(tx, user.id, input.name);
            await writeAudit(tx, {
              action: 'USER_PROFILE_UPDATED',
              entityType: 'user',
              entityId: user.id,
              details: { before: user.name, after: input.name },
            });
          }
          await writeAudit(tx, {
            action: 'USER_EMAIL_VERIFIED',
            entityType: 'user',
            entityId: user.id,
            details: { via: 'link' },
          });
          return { userId: user.id, email: user.email };
        },
      );
      logSecurityEvent(ctx.logger, 'email_verified', {
        userId: verified.userId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { email: verified.email };
    },

    lookupVerification: async (input) => {
      const checked = await withDatabase(() =>
        inspectToken(deps.prisma, 'VERIFY_EMAIL', input.token),
      );
      if (!checked.ok) throw new AppError(checked.code);
      const user = await withDatabase(() => findProfile(deps.prisma, checked.userId));
      if (!user) throw new Error(`token for a user that does not exist: ${checked.userId}`);
      // The same refusals, in the same order, as verifyEmail.
      if (user.status === USER_STATUS.DEACTIVATED) throw new AppError('ACCOUNT_DEACTIVATED');
      if (user.status !== USER_STATUS.UNVERIFIED) throw new AppError('ACCOUNT_ALREADY_VERIFIED');
      return { name: user.name, email: user.email };
    },

    resendVerification: async (input, ctx) => {
      const email = input.email.toLowerCase();
      await deps.rateLimiter.hit('resend-email', email);
      await deps.transactions.run(
        { actor: SYSTEM_ACTOR, requestId: ctx.requestId, logger: ctx.logger },
        async (tx, hooks) => {
          // Checked under the user's lock, so a verification, reset or deactivation running
          // at the same time can't be followed by a link the account no longer needs.
          const user = await lockUserByEmail(tx, email);
          if (!user) throw new AppError('ACCOUNT_NOT_FOUND');
          if (user.status === USER_STATUS.DEACTIVATED) throw new AppError('ACCOUNT_DEACTIVATED');
          if (user.status === USER_STATUS.ACTIVE) throw new AppError('ACCOUNT_ALREADY_VERIFIED');
          await emailLink(tx, hooks, 'VERIFY_EMAIL', user, ctx);
        },
      );
    },

    forgotPassword: async (input, ctx) => {
      const email = input.email.toLowerCase();
      // Per email only (ADR-0017), counted before the lookup so unknown emails count too.
      await deps.rateLimiter.hit('forgot-email', email);
      const userId = await deps.transactions.run(
        { actor: SYSTEM_ACTOR, requestId: ctx.requestId, logger: ctx.logger },
        async (tx, hooks) => {
          // Checked under the user's lock, so a deactivation running at the same time can't
          // be followed by a link the account can't use.
          const user = await lockUserByEmail(tx, email);
          if (!user) throw new AppError('ACCOUNT_NOT_FOUND');
          if (user.status === USER_STATUS.DEACTIVATED) throw new AppError('ACCOUNT_DEACTIVATED');
          await emailLink(tx, hooks, 'RESET', user, ctx);
          return user.id;
        },
      );
      logSecurityEvent(ctx.logger, 'password_reset_requested', {
        userId,
        by: 'USER',
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    },

    resetPassword: async (input, ctx) => {
      const common = commonPasswordError('body.newPassword', input.newPassword);
      if (common) throw new AppError('VALIDATION_FAILED', { details: [common] });
      const now = deps.clock.now();

      const userId = await deps.transactions.run(
        // The system consumes the token; from then on the user it names acts.
        { actor: SYSTEM_ACTOR, requestId: ctx.requestId, logger: ctx.logger },
        async (tx) => {
          const consumed = await consumeToken(tx, 'RESET', input.token);
          if (!consumed.ok) throw new AppError(consumed.code);
          // Hashed only once the link proved valid, so a junk token costs no hashing. The
          // token's row stays locked for the few tens of milliseconds this takes.
          const passwordHash = await hashPassword(input.newPassword);
          const user = await lockUser(tx, consumed.userId);
          if (!user) throw new Error(`token for a user that does not exist: ${consumed.userId}`);
          // Deactivated since the link was sent: refused, and the rollback leaves it unused,
          // as verify-email does.
          if (user.status === USER_STATUS.DEACTIVATED) throw new AppError('ACCOUNT_DEACTIVATED');
          await actAs(tx, userActor({ ...user, userId: user.id }, SELF_ACTING_ROLE), ctx.requestId);
          await setPasswordAfterReset(tx, user.id, passwordHash);
          if (user.status === USER_STATUS.UNVERIFIED) {
            await activateUser(tx, user.id);
            await writeAudit(tx, {
              action: 'USER_EMAIL_VERIFIED',
              entityType: 'user',
              entityId: user.id,
              details: { via: 'reset' },
            });
          }
          await revokeUserSessions(tx, { id: user.id, reason: 'PASSWORD_RESET', now });
          return user.id;
        },
      );
      logSecurityEvent(ctx.logger, 'password_reset_completed', {
        userId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    },
  };
}
