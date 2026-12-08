import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const redditContext = vi.hoisted(() => ({ postId: 'post-a' }));
vi.mock('@devvit/web/client', () => ({ context: redditContext }));

const receipt = { status: 'JOURNEY_RECEIPT_VALID', message: '' };
const fetchTelemetry = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
  const path = String(input);
  const response = path.endsWith('/start') ? { journeyId: 'journey_1', receipt } : { receipt };
  void options;
  return new Response(JSON.stringify(response), { status: 200, headers: { 'content-type': 'application/json' } });
});

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  redditContext.postId = 'post-a';
  fetchTelemetry.mockClear();
  vi.stubGlobal('fetch', fetchTelemetry);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('daily journey lifecycle', () => {
  it('records ordered committed milestones and completion without personal data', async () => {
    const journey = await import('./daily-journey');
    await journey.startDailyJourney();
    journey.dailyJourneyReady();
    journey.dailyJourneyProgress(0.25, 'daily_scratch');
    journey.dailyJourneyProgress(0.5, 'daily_guess');
    journey.dailyJourneyProgress(0.25, 'daily_scratch');
    journey.dailyJourneyReveal();
    journey.finishDailyJourney(false);
    await vi.waitFor(() => expect(fetchTelemetry.mock.calls.some(([path]) => String(path).endsWith('/end'))).toBe(true));

    const calls = fetchTelemetry.mock.calls.map(([path, options]) => ({
      endpoint: String(path).split('/').pop(),
      body: options?.body ? JSON.parse(String(options.body)) : undefined,
    }));
    expect(calls.map((call) => call.endpoint)).toEqual(['start', 'app-ready', 'progress', 'progress', 'interaction', 'progress', 'end']);
    expect(calls.slice(2).map((call) => call.body)).toEqual([
      { journeyId: 'journey_1', progress: 0.25, action: 'daily_scratch' },
      { journeyId: 'journey_1', progress: 0.5, action: 'daily_guess' },
      { journeyId: 'journey_1', action: 'daily_reveal' },
      { journeyId: 'journey_1', progress: 0.9, action: 'daily_submit' },
      { journeyId: 'journey_1', complete: true },
    ]);
  });

  it('resumes the same post journey but starts a separate one for another post', async () => {
    let journey = await import('./daily-journey');
    await journey.startDailyJourney();
    vi.resetModules();
    journey = await import('./daily-journey');
    await journey.startDailyJourney();
    expect(fetchTelemetry).toHaveBeenCalledTimes(1);
    redditContext.postId = 'post-b';
    vi.resetModules();
    journey = await import('./daily-journey');
    await journey.startDailyJourney();
    expect(fetchTelemetry).toHaveBeenCalledTimes(2);
  });

  it('records timeout completion without a fallback guess interaction', async () => {
    const journey = await import('./daily-journey');
    await journey.startDailyJourney();
    journey.finishDailyJourney(true);
    await vi.waitFor(() => expect(fetchTelemetry.mock.calls.some(([path]) => String(path).endsWith('/end'))).toBe(true));
    const payloads = fetchTelemetry.mock.calls.slice(1).map(([, options]) => JSON.parse(String(options?.body)));
    expect(payloads).toEqual([
      { journeyId: 'journey_1', progress: 0.9, action: 'daily_timeout' },
      { journeyId: 'journey_1', complete: true },
    ]);
  });

  it('does not regress progress after restoring a previously placed guess', async () => {
    const journey = await import('./daily-journey');
    await journey.startDailyJourney();
    journey.restoreDailyJourneyProgress(true);
    journey.dailyJourneyProgress(0.25, 'daily_scratch');
    journey.finishDailyJourney(false);
    await vi.waitFor(() => expect(fetchTelemetry.mock.calls.some(([path]) => String(path).endsWith('/end'))).toBe(true));
    const payloads = fetchTelemetry.mock.calls.slice(1).map(([, options]) => JSON.parse(String(options?.body)));
    expect(payloads).toEqual([
      { journeyId: 'journey_1', progress: 0.9, action: 'daily_submit' },
      { journeyId: 'journey_1', complete: true },
    ]);
  });

  it('does not auto-start from passive progress and waits briefly for a pending splash start', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const journey = await import('./daily-journey');
    journey.dailyJourneyProgress(0.25, 'daily_scratch');
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchTelemetry).not.toHaveBeenCalled();
    await journey.startDailyJourney();
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchTelemetry.mock.calls.map(([path]) => String(path).split('/').pop())).toEqual(['start', 'progress']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports a missing journey without starting one from completion', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const journey = await import('./daily-journey');
    journey.finishDailyJourney(true);
    await vi.advanceTimersByTimeAsync(3100);
    expect(fetchTelemetry).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no active journey'));
  });

  it('reports a failed start without blocking play or creating a journey', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchTelemetry.mockRejectedValueOnce(new Error('offline'));
    const journey = await import('./daily-journey');
    await expect(journey.startDailyJourney()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    expect(localStorage.getItem('scratchmaps.daily.journey:post-a')).toBeNull();
  });
});
