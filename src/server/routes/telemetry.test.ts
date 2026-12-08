import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  appReady: vi.fn(), startJourney: vi.fn(), journeyProgress: vi.fn(),
  journeyInteraction: vi.fn(), endJourney: vi.fn(),
}));
vi.mock('@devvit/analytics/server/reddit', () => ({ telemetry: calls }));

import { telemetryRoutes } from './telemetry';

const app = new Hono().route('/api/telemetry', telemetryRoutes);
const post = (path: string, body?: unknown) => app.request(`/api/telemetry/journey/${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

beforeEach(() => {
  vi.resetAllMocks();
  for (const call of Object.values(calls)) call.mockResolvedValue({ receipt: { status: 'JOURNEY_RECEIPT_VALID', message: '' } });
  calls.startJourney.mockResolvedValue({ journeyId: 'journey_1', receipt: { status: 'JOURNEY_RECEIPT_VALID', message: '' } });
});

describe('Hono telemetry routes', () => {
  it('forwards a daily journey through the public Devvit telemetry client', async () => {
    expect((await post('app-ready')).status).toBe(200);
    expect(await (await post('start')).json()).toMatchObject({ journeyId: 'journey_1' });
    expect((await post('progress', { journeyId: 'journey_1', progress: 0.5, action: 'daily_guess' })).status).toBe(200);
    expect((await post('interaction', { journeyId: 'journey_1', action: 'daily_reveal' })).status).toBe(200);
    expect((await post('end', { journeyId: 'journey_1', complete: true })).status).toBe(200);
    expect(calls.journeyProgress).toHaveBeenCalledWith({ journeyId: 'journey_1', progress: 0.5, action: 'daily_guess' });
    expect(calls.journeyInteraction).toHaveBeenCalledWith({ journeyId: 'journey_1', action: 'daily_reveal', actionDetails: '' });
    expect(calls.endJourney).toHaveBeenCalledWith({ journeyId: 'journey_1', complete: true });
  });

  it('rejects invalid progress, unapproved actions, and malformed JSON', async () => {
    expect((await post('progress', { journeyId: 'j', progress: 1.1, action: 'daily_guess' })).status).toBe(400);
    expect((await post('interaction', { journeyId: 'j', action: 'personal information' })).status).toBe(400);
    expect((await post('end', { complete: true })).status).toBe(400);
    const invalid = await app.request('/api/telemetry/journey/end', { method: 'POST', body: '{' });
    expect(invalid.status).toBe(400);
    expect(calls.journeyProgress).not.toHaveBeenCalled();
    expect(calls.journeyInteraction).not.toHaveBeenCalled();
    expect(calls.endJourney).not.toHaveBeenCalled();
  });
});
