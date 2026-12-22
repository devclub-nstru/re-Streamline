import express, { Router, type Request, type Response } from 'express';
import {
  MEETING_CODE,
  createMeetingSchema,
  meetingAdmitSchema,
  updateMeetingSchema
} from '@streamline/validation';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { reportError } from '../../lib/monitoring.js';
import { MeetingError, meetingsService as svc } from './meetings.service.js';
import { meetingRtc } from './meetings.livekit.js';

function fail(res: Response, err: unknown): void {
  if (err instanceof MeetingError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  reportError(err, '[Meetings] Unexpected error');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
}

const invalid = (res: Response, details: unknown) =>
  res.status(400).json({
    success: false,
    error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details }
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A code in the URL, or a 404 response. */
function codeOf(req: Request, res: Response): string | null {
  const code = String(req.params.code ?? '').toLowerCase();
  if (MEETING_CODE.test(code)) return code;
  res.status(404).json({
    success: false,
    error: { code: 'MEETING_NOT_FOUND', message: 'This meeting does not exist' }
  });
  return null;
}

/** /meetings — private meeting rooms (ADR-0014). Everything needs a signed-in user. */
export function createMeetingsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  const createLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 30,
    message: 'Too many meetings started. Try again later.'
  });
  // The waiting screen asks again every 2.5 s, and the lobby refreshes the meeting. Limits are
  // per path and IP, and behind NAT or in LAN mode a whole group shares one IP: 20 people
  // waiting for one meeting make ~500 requests a minute.
  const pollLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 600 });
  const hostLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120 });

  router.get('/', async (req, res) => {
    try {
      res.json({ success: true, data: { meetings: await svc.listHosted(req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/', createLimiter, async (req, res) => {
    const parsed = createMeetingSchema.safeParse(req.body);
    if (!parsed.success) return void invalid(res, parsed.error.format());
    try {
      res.status(201).json({
        success: true,
        data: { meeting: await svc.create(req.user!, parsed.data) }
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/:code', pollLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      res.json({ success: true, data: { meeting: await svc.get(code, req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.patch('/:code', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    const parsed = updateMeetingSchema.safeParse(req.body);
    if (!parsed.success) return void invalid(res, parsed.error.format());
    try {
      res.json({
        success: true,
        data: { meeting: await svc.update(code, req.user!.id, parsed.data) }
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/join', pollLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      res.json({ success: true, data: await svc.join(code, req.user!) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/:code/join', async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      await svc.cancelRequest(code, req.user!.id);
      res.status(204).end();
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/:code/requests', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      res.json({ success: true, data: { requests: await svc.requests(code, req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/requests/admit-all', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      res.json({ success: true, data: { admitted: await svc.admitAll(code, req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/requests/:userId', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    if (!UUID.test(req.params.userId)) return void invalid(res, { userId: 'Invalid user' });
    const parsed = meetingAdmitSchema.safeParse(req.body);
    if (!parsed.success) return void invalid(res, parsed.error.format());
    try {
      await svc.answer(code, req.user!.id, req.params.userId, parsed.data.admit);
      res.json({ success: true, data: {} });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/participants/:userId/remove', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    if (!UUID.test(req.params.userId)) return void invalid(res, { userId: 'Invalid user' });
    try {
      await svc.remove(code, req.user!.id, req.params.userId);
      res.json({ success: true, data: {} });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/participants/:userId/mute', hostLimiter, async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    if (!UUID.test(req.params.userId)) return void invalid(res, { userId: 'Invalid user' });
    try {
      res.json({
        success: true,
        data: { muted: await svc.mute(code, req.user!.id, req.params.userId) }
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:code/end', async (req, res) => {
    const code = codeOf(req, res);
    if (!code) return;
    try {
      await svc.end(code, req.user!.id);
      res.json({ success: true, data: {} });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}

/**
 * /internal/meetings/livekit — LiveKit webhooks, signed with the LiveKit API key (JWT in
 * Authorization with a body hash), so no shared secret in the URL is needed.
 */
export function createMeetingsWebhookRouter(): Router {
  const router = Router();
  router.post(
    '/livekit',
    express.raw({ type: 'application/webhook+json', limit: '256kb' }),
    async (req, res) => {
      const body = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      let event;
      try {
        event = await meetingRtc().receiveWebhook(body, req.get('Authorization'));
      } catch {
        res.status(401).json({
          success: false,
          error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature rejected' }
        });
        return;
      }
      try {
        await svc.onRtcEvent(event.event, event.room?.name, event.participant?.identity);
        res.json({ success: true, data: {} });
      } catch (err) {
        fail(res, err);
      }
    }
  );
  return router;
}
