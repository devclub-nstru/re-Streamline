import crypto from 'node:crypto';
import { verifyOidcIdToken, type OidcIdTokenClaims } from '@streamline/auth';
import { prisma } from '@streamline/database';
import { config } from '../../config/env.js';
import { getPlatformSettings } from '../../lib/platform.js';
import { AuthenticationError } from './auth.service.js';

/**
 * Kael OpenID Connect sign-in (ADR-0016).
 *
 * Kael proves who the user is (Authorization Code + PKCE S256, confidential client). The API
 * then links or creates the local account and issues StreamLine's own session (access JWT +
 * rotating refresh token), so the realtime service, media auth and the sessions list keep
 * working unchanged.
 */

export interface KaelTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  id_token: string;
  refresh_token?: string;
  scope?: string;
}

const USERNAME_MAX = 30;

/** Handle from the email's local part: letters, numbers, underscores (3 to 30 chars). */
function baseUsername(email: string): string {
  let base = (email.split('@')[0] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, USERNAME_MAX - 5);
  if (base.length < 3) base = `user_${base}`.replace(/_$/, '');
  if (base.length < 3) base = 'user';
  return base;
}

async function uniqueUsername(email: string): Promise<string> {
  const base = baseUsername(email);
  const candidates = [base];
  for (let i = 0; i < 8; i++) candidates.push(`${base}_${crypto.randomInt(1000, 9999)}`);
  for (const username of candidates) {
    const taken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!taken) return username;
  }
  return `user_${crypto.randomBytes(6).toString('hex')}`;
}

export class KaelService {
  get enabled(): boolean {
    return config.kael.enabled;
  }

  authorizeUrl(params: { state: string; nonce: string; codeChallenge: string }): string {
    const url = new URL(`${config.kael.issuer}/oidc/authorize`);
    url.searchParams.set('client_id', config.kael.clientId);
    url.searchParams.set('redirect_uri', config.kael.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid profile email');
    url.searchParams.set('state', params.state);
    url.searchParams.set('nonce', params.nonce);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  /** Server-side code exchange (form-encoded, client_secret_post). */
  async exchangeCode(code: string, codeVerifier: string): Promise<KaelTokenResponse> {
    const res = await fetch(`${config.kael.issuer}/oidc/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.kael.redirectUri,
        client_id: config.kael.clientId,
        client_secret: config.kael.clientSecret,
        code_verifier: codeVerifier
      }),
      signal: AbortSignal.timeout(10_000)
    });
    const body = (await res.json().catch(() => ({}))) as Partial<KaelTokenResponse> & {
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !body.id_token) {
      throw new AuthenticationError(
        'KAEL_TOKEN_EXCHANGE_FAILED',
        body.error_description || body.error || `Kael token endpoint returned ${res.status}`,
        502
      );
    }
    return body as KaelTokenResponse;
  }

  async verifyIdToken(idToken: string, nonce: string): Promise<OidcIdTokenClaims> {
    try {
      return await verifyOidcIdToken(idToken, {
        issuer: config.kael.issuer,
        clientId: config.kael.clientId,
        nonce
      });
    } catch (err) {
      throw new AuthenticationError(
        'KAEL_INVALID_ID_TOKEN',
        err instanceof Error ? err.message : 'Invalid ID token',
        401
      );
    }
  }

  /**
   * Find the local account for a Kael identity, linking or creating it:
   * 1. by `kaelSub` (immutable), 2. by verified email (links an existing password account),
   * 3. otherwise create a new account (respects paused sign-ups and staff invites).
   */
  async resolveUser(claims: OidcIdTokenClaims) {
    const bySub = await prisma.user.findUnique({ where: { kaelSub: claims.sub } });
    if (bySub) return bySub;

    const email = claims.email?.trim().toLowerCase();
    if (!email) {
      throw new AuthenticationError(
        'KAEL_EMAIL_MISSING',
        'Kael did not share an email address',
        400
      );
    }
    if (claims.email_verified !== true) {
      throw new AuthenticationError(
        'KAEL_EMAIL_UNVERIFIED',
        'Verify your email on Kael first',
        403
      );
    }

    const byEmail = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }
    });
    if (byEmail) {
      if (byEmail.kaelSub && byEmail.kaelSub !== claims.sub) {
        throw new AuthenticationError(
          'KAEL_ACCOUNT_CONFLICT',
          'This email is linked to a different Kael account',
          409
        );
      }
      return prisma.user.update({
        where: { id: byEmail.id },
        data: { kaelSub: claims.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() }
      });
    }

    const invite = await prisma.staffInvite.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }
    });
    if (!invite && !(await getPlatformSettings()).signupsEnabled) {
      throw new AuthenticationError(
        'SIGNUPS_DISABLED',
        'New sign-ups are paused right now. Please try again later.',
        403
      );
    }
    const name = typeof claims.name === 'string' ? claims.name.trim().slice(0, 50) : '';
    const user = await prisma.user.create({
      data: {
        email,
        username: await uniqueUsername(email),
        passwordHash: null,
        kaelSub: claims.sub,
        emailVerifiedAt: new Date(),
        ...(name ? { displayName: name } : {}),
        // The sign-in screen states that continuing accepts the Terms and Guidelines.
        termsAcceptedAt: new Date(),
        ...(invite ? { role: invite.role } : {})
      }
    });
    if (invite)
      await prisma.staffInvite.delete({ where: { id: invite.id } }).catch(() => undefined);
    return user;
  }
}

export const kaelService = new KaelService();
