import * as argon2 from 'argon2';
import { SignJWT, createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import crypto from 'node:crypto';

/**
 * Hash a plain text password using Argon2id
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4
  });
}

/**
 * Verify a plain text password against an Argon2id hash
 */
export async function verifyPassword(hash: string | null, plain: string): Promise<boolean> {
  // Accounts created through Kael sign-in have no local password.
  if (!hash) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export interface AccessTokenPayload extends JWTPayload {
  sub: string;
  email: string;
  username: string;
  tokenPurpose: 'access';
  /** The sign-in session (refresh-token family) this token belongs to. */
  sid?: string;
}

export interface SignTokenOptions {
  secret: string;
  issuer?: string;
  audience?: string;
  expiresIn?: string; // e.g. "10m"
}

export interface VerifyTokenOptions {
  secret: string;
  issuer?: string;
  audience?: string;
}

/**
 * Sign a short-lived JWT access token
 */
export async function signAccessToken(
  claims: { userId: string; email: string; username: string; sessionId?: string },
  options: SignTokenOptions
): Promise<string> {
  const secretKey = new TextEncoder().encode(options.secret);
  const issuer = options.issuer || 'streamline';
  const audience = options.audience || 'streamline-app';
  const expiresIn = options.expiresIn || '10m';

  return new SignJWT({
    email: claims.email,
    username: claims.username,
    tokenPurpose: 'access',
    ...(claims.sessionId ? { sid: claims.sessionId } : {})
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.userId)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime(expiresIn)
    .sign(secretKey);
}

/**
 * Cryptographically verify and validate an access token
 */
export async function verifyAccessToken(
  token: string,
  options: VerifyTokenOptions
): Promise<AccessTokenPayload> {
  const secretKey = new TextEncoder().encode(options.secret);
  const issuer = options.issuer || 'streamline';
  const audience = options.audience || 'streamline-app';

  const { payload } = await jwtVerify(token, secretKey, {
    algorithms: ['HS256'],
    issuer,
    audience
  });

  if (payload.tokenPurpose !== 'access') {
    throw new Error('Invalid token purpose');
  }

  if (!payload.sub) {
    throw new Error('Token subject missing');
  }

  return payload as AccessTokenPayload;
}

/**
 * Generate a cryptographically secure random opaque refresh token (64 bytes hex)
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(64).toString('hex');
}

/**
 * Create a deterministic SHA-256 hash of an opaque refresh token for storage and lookup
 */
export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface PublishTokenPayload extends JWTPayload {
  sub: string;
  streamId: string;
  tokenPurpose: 'publish';
  /** Browser publish session the token belongs to (see streams.publishSession). */
  session?: string;
}

/**
 * Sign a short-lived token that lets the browser Creator Studio publish one specific
 * stream to the media server (WHIP) without ever holding the long-lived stream key.
 */
export async function signPublishToken(
  claims: { userId: string; streamId: string; session?: string },
  options: SignTokenOptions
): Promise<string> {
  const secretKey = new TextEncoder().encode(options.secret);
  return new SignJWT({
    streamId: claims.streamId,
    tokenPurpose: 'publish',
    ...(claims.session ? { session: claims.session } : {})
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.userId)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setIssuer(options.issuer || 'streamline')
    .setAudience(options.audience || 'streamline-media')
    .setExpirationTime(options.expiresIn || '12h')
    .sign(secretKey);
}

export async function verifyPublishToken(
  token: string,
  options: VerifyTokenOptions
): Promise<PublishTokenPayload> {
  const secretKey = new TextEncoder().encode(options.secret);
  const { payload } = await jwtVerify(token, secretKey, {
    algorithms: ['HS256'],
    issuer: options.issuer || 'streamline',
    audience: options.audience || 'streamline-media'
  });
  if (payload.tokenPurpose !== 'publish' || !payload.sub || typeof payload.streamId !== 'string') {
    throw new Error('Invalid publish token');
  }
  return payload as PublishTokenPayload;
}

// ---------------------------------------------------------------------------
// Kael (OpenID Connect) sign-in helpers (ADR-0016)
// ---------------------------------------------------------------------------

/** Random URL-safe value for OIDC `state` / `nonce`. */
export function randomUrlToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** PKCE S256 pair: keep `verifier` server-side, send `challenge` to /oidc/authorize. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export interface OidcIdTokenClaims extends JWTPayload {
  sub: string;
  sid?: string;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Verify an OIDC ID token (RS256, typ "JWT") against the issuer's JWKS and check the nonce.
 */
export async function verifyOidcIdToken(
  idToken: string,
  options: { issuer: string; clientId: string; nonce: string; jwksUri?: string }
): Promise<OidcIdTokenClaims> {
  const jwksUri = options.jwksUri ?? `${options.issuer.replace(/\/+$/, '')}/.well-known/jwks.json`;
  let jwks = jwksCache.get(jwksUri);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(jwksUri));
    jwksCache.set(jwksUri, jwks);
  }
  const { payload } = await jwtVerify(idToken, jwks, {
    algorithms: ['RS256'],
    issuer: options.issuer,
    audience: options.clientId,
    typ: 'JWT'
  });
  if (!payload.sub) throw new Error('ID token subject missing');
  if (!options.nonce || payload.nonce !== options.nonce) throw new Error('ID token nonce mismatch');
  return payload as OidcIdTokenClaims;
}

export interface SuspensionTicketPayload extends JWTPayload {
  sub: string;
  tokenPurpose: 'suspension';
}

/**
 * Short-lived ticket issued when a suspended account signs in through Kael. It lets that
 * user read the suspension reason and file an appeal without a local password.
 */
export async function signSuspensionTicket(
  userId: string,
  options: SignTokenOptions
): Promise<string> {
  return new SignJWT({ tokenPurpose: 'suspension' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setIssuer(options.issuer || 'streamline')
    .setAudience(options.audience || 'streamline-suspension')
    .setExpirationTime(options.expiresIn || '30m')
    .sign(new TextEncoder().encode(options.secret));
}

export async function verifySuspensionTicket(
  token: string,
  options: VerifyTokenOptions
): Promise<SuspensionTicketPayload> {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(options.secret), {
    algorithms: ['HS256'],
    issuer: options.issuer || 'streamline',
    audience: options.audience || 'streamline-suspension'
  });
  if (payload.tokenPurpose !== 'suspension' || !payload.sub) {
    throw new Error('Invalid suspension ticket');
  }
  return payload as SuspensionTicketPayload;
}
