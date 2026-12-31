import { Router, type CookieOptions, type Request, type Response } from 'express';
import {
  createPkcePair,
  randomUrlToken,
  signSuspensionTicket,
  verifySuspensionTicket
} from '@streamline/auth';
import { accountAppealSchema } from '@streamline/validation';
import { config } from '../../config/env.js';
import { isSuspended } from '../../lib/platform.js';
import { reportError } from '../../lib/monitoring.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { authService, AuthenticationError } from './auth.service.js';
import { sessionMeta, setAuthCookies } from './auth.controller.js';
import { kaelService } from './kael.service.js';

/**
 * Kael OIDC sign-in (ADR-0016), mounted under /auth:
 *   GET  /auth/kael/login               -> redirect to Kael (PKCE S256 + state + nonce)
 *   GET  /auth/kael/callback            -> code exchange, link/create account, session cookies
 *   GET  /auth/kael/suspension          -> suspension details (suspension ticket cookie)
 *   POST /auth/kael/suspension/appeal   -> file an appeal (suspension ticket cookie)
 */

const STATE = 'kael_state';
const NONCE = 'kael_nonce';
const VERIFIER = 'kael_verifier';
const NEXT = 'kael_next';
const TICKET = 'kael_suspension';
const FLOW_MAX_AGE = 10 * 60 * 1000;
const TICKET_MAX_AGE = 30 * 60 * 1000;

/** Flow cookies only travel to /auth/kael/*. Lax so they survive the top-level redirect back. */
function flowCookie(maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: 'lax',
    path: `${config.cookie.refreshPath}/kael`,
    ...(maxAge ? { maxAge } : {})
  };
}

/** Same rule as the web app's safeNext: only same-site absolute paths. */
function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return '/';
  if (next.startsWith('/\\')) return '/';
  return next.slice(0, 500);
}

function toLogin(res: Response, error: string, next?: string) {
  const url = new URL('/login', config.frontendUrl);
  url.searchParams.set('error', error);
  if (next && next !== '/') url.searchParams.set('next', next);
  res.redirect(url.toString());
}

export function createKaelRouter(): Router {
  const router = Router();
  const limiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many sign-in attempts. Please try again after 15 minutes.'
  });

  router.get('/kael/login', limiter, (req: Request, res: Response) => {
    const next = safeNext(req.query.next);
    if (!kaelService.enabled) {
      toLogin(res, 'kael_unavailable', next);
      return;
    }
    const { verifier, challenge } = createPkcePair();
    const state = randomUrlToken();
    const nonce = randomUrlToken();
    const opts = flowCookie(FLOW_MAX_AGE);
    res.cookie(STATE, state, opts);
    res.cookie(NONCE, nonce, opts);
    res.cookie(VERIFIER, verifier, opts);
    res.cookie(NEXT, next, opts);
    res.redirect(kaelService.authorizeUrl({ state, nonce, codeChallenge: challenge }));
  });

  router.get('/kael/callback', limiter, async (req: Request, res: Response) => {
    const savedState = req.cookies?.[STATE] as string | undefined;
    const nonce = req.cookies?.[NONCE] as string | undefined;
    const verifier = req.cookies?.[VERIFIER] as string | undefined;
    const next = safeNext(req.cookies?.[NEXT]);
    for (const name of [STATE, NONCE, VERIFIER, NEXT]) res.clearCookie(name, flowCookie());

    const { code, state, error } = req.query;
    if (typeof error === 'string' && error) {
      toLogin(res, error === 'access_denied' ? 'access_denied' : 'kael_error', next);
      return;
    }
    // Drop bogus callbacks before spending a token request.
    if (typeof code !== 'string' || !savedState || !nonce || !verifier || state !== savedState) {
      toLogin(res, 'invalid_state', next);
      return;
    }

    try {
      const tokens = await kaelService.exchangeCode(code, verifier);
      const claims = await kaelService.verifyIdToken(tokens.id_token, nonce);
      const user = await kaelService.resolveUser(claims);

      if (isSuspended(user)) {
        const ticket = await signSuspensionTicket(user.id, {
          secret: config.jwt.secret,
          issuer: config.jwt.issuer
        });
        res.cookie(TICKET, ticket, flowCookie(TICKET_MAX_AGE));
        toLogin(res, 'suspended', next);
        return;
      }

      await authService.clearExpiredSuspension(user);
      const session = await authService.createSession(user, sessionMeta(req));
      setAuthCookies(res, session.accessToken, session.refreshToken);
      res.clearCookie(TICKET, flowCookie());
      res.redirect(new URL(next, config.frontendUrl).toString());
    } catch (err) {
      if (err instanceof AuthenticationError) {
        if ((err.status ?? 400) >= 500) reportError(err, '[Kael] callback');
        toLogin(res, err.code.toLowerCase(), next);
        return;
      }
      reportError(err, '[Kael] callback');
      toLogin(res, 'kael_error', next);
    }
  });

  const ticketUser = async (req: Request): Promise<string> => {
    const ticket = req.cookies?.[TICKET] as string | undefined;
    if (!ticket) {
      throw new AuthenticationError('UNAUTHENTICATED', 'Sign in with Kael again', 401);
    }
    try {
      const payload = await verifySuspensionTicket(ticket, {
        secret: config.jwt.secret,
        issuer: config.jwt.issuer
      });
      return payload.sub;
    } catch {
      throw new AuthenticationError('UNAUTHENTICATED', 'Sign in with Kael again', 401);
    }
  };

  const handle =
    (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
      try {
        res.json({ success: true, data: await fn(req) });
      } catch (err) {
        if (err instanceof AuthenticationError) {
          res
            .status(err.status ?? 401)
            .json({ success: false, error: { code: err.code, message: err.message } });
          return;
        }
        if (err instanceof Error && err.name === 'ZodError') {
          res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message:
                (err as { issues?: { message: string }[] }).issues?.[0]?.message ?? 'Invalid input'
            }
          });
          return;
        }
        reportError(err, '[Kael] suspension');
        res.status(500).json({
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
        });
      }
    };

  router.get(
    '/kael/suspension',
    limiter,
    handle(async (req) => authService.suspensionForUser(await ticketUser(req)))
  );
  router.post(
    '/kael/suspension/appeal',
    limiter,
    handle(async (req) => {
      const { message } = accountAppealSchema.pick({ message: true }).parse(req.body ?? {});
      return authService.appealSuspensionForUser(await ticketUser(req), message);
    })
  );

  return router;
}
