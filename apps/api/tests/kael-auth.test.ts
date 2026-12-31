import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { SignJWT, exportJWK, generateKeyPair, type KeyLike } from 'jose';
import type { Application } from 'express';

/**
 * Kael OIDC sign-in (ADR-0016) against a local fake Kael: JWKS + token endpoint.
 * Config is read at import time, so env is set before the app is imported.
 */
describe('Kael OIDC sign-in', () => {
  const CLIENT_ID = 'kael_test_client';
  const CLIENT_SECRET = 'kaelsec_test';
  const REDIRECT_URI = 'http://localhost:4000/auth/kael/callback';
  const testId = Date.now();

  let server: http.Server;
  let issuer = '';
  let privateKey: KeyLike;
  let app: Application;
  let prisma: typeof import('@streamline/database').prisma;
  /** code -> what the next token request should return. */
  const codes = new Map<
    string,
    { challenge: string; nonce: string; sub: string; email: string; verified?: boolean }
  >();

  before(async () => {
    const keys = await generateKeyPair('RS256');
    privateKey = keys.privateKey;
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

    server = http.createServer((req, res) => {
      if (req.url === '/.well-known/jwks.json') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      if (req.url === '/oidc/token' && req.method === 'POST') {
        let raw = '';
        req.on('data', (c) => (raw += c));
        req.on('end', async () => {
          const form = new URLSearchParams(raw);
          const entry = codes.get(form.get('code') ?? '');
          const challenge = crypto
            .createHash('sha256')
            .update(form.get('code_verifier') ?? '')
            .digest('base64url');
          res.setHeader('Content-Type', 'application/json');
          if (
            !entry ||
            form.get('client_id') !== CLIENT_ID ||
            form.get('client_secret') !== CLIENT_SECRET ||
            form.get('redirect_uri') !== REDIRECT_URI ||
            challenge !== entry.challenge
          ) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'invalid_grant' }));
            return;
          }
          const idToken = await new SignJWT({
            nonce: entry.nonce,
            sid: crypto.randomUUID(),
            email: entry.email,
            email_verified: entry.verified ?? true,
            name: 'Kael Tester'
          })
            .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'k1' })
            .setIssuer(issuer)
            .setAudience(CLIENT_ID)
            .setSubject(entry.sub)
            .setIssuedAt()
            .setExpirationTime('1h')
            .sign(privateKey);
          res.end(
            JSON.stringify({
              access_token: 'at',
              token_type: 'Bearer',
              expires_in: 3600,
              id_token: idToken,
              refresh_token: 'rt'
            })
          );
        });
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    process.env.KAEL_ISSUER = issuer;
    process.env.KAEL_CLIENT_ID = CLIENT_ID;
    process.env.KAEL_CLIENT_SECRET = CLIENT_SECRET;
    process.env.KAEL_REDIRECT_URI = REDIRECT_URI;
    app = (await import('../src/app.js')).createApp();
    prisma = (await import('@streamline/database')).prisma;
  });

  after(() => server.close());

  /** Runs /auth/kael/login, then the callback as Kael would redirect back. */
  async function signIn(user: { sub: string; email: string; verified?: boolean }, next = '/') {
    const agent = request.agent(app);
    const login = await agent.get(`/auth/kael/login?next=${encodeURIComponent(next)}`);
    assert.equal(login.status, 302);
    const authorize = new URL(login.headers.location);
    assert.equal(authorize.origin + authorize.pathname, `${issuer}/oidc/authorize`);
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authorize.searchParams.get('client_id'), CLIENT_ID);
    const code = crypto.randomUUID();
    codes.set(code, {
      challenge: authorize.searchParams.get('code_challenge')!,
      nonce: authorize.searchParams.get('nonce')!,
      ...user
    });
    const cb = await agent.get(
      `/auth/kael/callback?code=${code}&state=${authorize.searchParams.get('state')}`
    );
    return { agent, cb };
  }

  it('creates an account on first sign-in and issues StreamLine session cookies', async () => {
    const sub = crypto.randomUUID();
    const email = `kael_new_${testId}@streamline.live`;
    const { agent, cb } = await signIn({ sub, email }, '/studio');
    assert.equal(cb.status, 302);
    assert.equal(new URL(cb.headers.location).pathname, '/studio');
    const cookies = cb.headers['set-cookie'] as unknown as string[];
    assert.ok(cookies.some((c) => c.startsWith('access_token=') && c.includes('HttpOnly')));
    assert.ok(cookies.some((c) => c.startsWith('refresh_token=') && c.includes('HttpOnly')));

    const me = await agent.get('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, email);
    assert.equal(me.body.data.user.emailVerified, true);
    const row = await prisma.user.findUniqueOrThrow({ where: { email } });
    assert.equal(row.kaelSub, sub);
    assert.equal(row.passwordHash, null);

    // Second sign-in finds the same account by sub.
    const again = await signIn({ sub, email });
    assert.equal(new URL(again.cb.headers.location).pathname, '/');
    assert.equal(await prisma.user.count({ where: { kaelSub: sub } }), 1);
  });

  it('links an existing password account by verified email', async () => {
    const email = `kael_link_${testId}@streamline.live`;
    const signup = await request(app)
      .post('/auth/signup')
      .set('Origin', 'http://localhost:3000')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email, username: `kael_link_${testId}`.slice(0, 30), password: 'SuperSecure123!' });
    assert.equal(signup.status, 201);
    const sub = crypto.randomUUID();
    const { agent } = await signIn({ sub, email });
    const me = await agent.get('/auth/me');
    assert.equal(me.body.data.user.id, signup.body.data.user.id);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { email } })).kaelSub, sub);
  });

  it('rejects unverified emails, bad state and Kael errors', async () => {
    const { cb } = await signIn({
      sub: crypto.randomUUID(),
      email: `kael_unverified_${testId}@streamline.live`,
      verified: false
    });
    assert.equal(new URL(cb.headers.location).searchParams.get('error'), 'kael_email_unverified');

    const agent = request.agent(app);
    await agent.get('/auth/kael/login');
    const bad = await agent.get('/auth/kael/callback?code=x&state=wrong');
    assert.equal(new URL(bad.headers.location).searchParams.get('error'), 'invalid_state');

    const denied = await request(app).get('/auth/kael/callback?error=access_denied&state=x');
    assert.equal(new URL(denied.headers.location).searchParams.get('error'), 'access_denied');
  });

  it('suspended accounts get a ticket to read the reason and appeal', async () => {
    const sub = crypto.randomUUID();
    const email = `kael_susp_${testId}@streamline.live`;
    await signIn({ sub, email });
    await prisma.user.update({
      where: { email },
      data: { suspendedAt: new Date(), suspensionCategory: 'spam', suspensionReason: 'test' }
    });
    const { agent, cb } = await signIn({ sub, email });
    assert.equal(new URL(cb.headers.location).searchParams.get('error'), 'suspended');
    const cookies = cb.headers['set-cookie'] as unknown as string[];
    assert.ok(!cookies.some((c) => c.startsWith('access_token=') && !c.includes('access_token=;')));

    const info = await agent.get('/auth/kael/suspension');
    assert.equal(info.status, 200);
    assert.equal(info.body.data.category, 'spam');
    const appeal = await agent
      .post('/auth/kael/suspension/appeal')
      .set('Origin', 'http://localhost:3000')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ message: 'This was a mistake, please review my account.' });
    assert.equal(appeal.status, 200);
    assert.equal(appeal.body.data.appeal.status, 'PENDING');

    assert.equal((await request(app).get('/auth/kael/suspension')).status, 401);
  });
});
