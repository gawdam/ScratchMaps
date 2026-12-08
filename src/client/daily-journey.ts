import { context } from '@devvit/web/client';
import { createTelemetryClient, type TelemetryClient } from '@devvit/analytics/client/reddit';
import type { TelemetryJourneyEventResponse } from '@devvit/analytics/shared/reddit';

let client: TelemetryClient | undefined;
let queue = Promise.resolve();
let highestProgress = 0;
let missingJourneyReported = false;
const reported = new Set<string>();

const getClient = (): TelemetryClient | undefined => {
  if (!context.postId) {
    if (!reported.has('missing-post')) console.error('Cannot track the daily journey without a post ID.');
    reported.add('missing-post');
    return undefined;
  }
  try {
    client ??= createTelemetryClient({ storageKey: `scratchmaps.daily.journey:${context.postId}` });
  } catch (error) {
    console.error('Unable to initialize daily journey tracking:', error);
    return undefined;
  }
  return client;
};

const reportReceipt = (response: TelemetryJourneyEventResponse) => {
  const { status, message } = response.receipt;
  if (status !== 'JOURNEY_RECEIPT_VALID' && !reported.has(status)) {
    reported.add(status);
    console.warn('Daily journey event was not recorded:', status, message);
  }
};

const run = (action: () => Promise<TelemetryJourneyEventResponse>): Promise<void> =>
  Promise.resolve().then(action).then(reportReceipt).catch((error: unknown) => { console.error('Daily journey event failed:', error); });

const enqueue = (action: () => Promise<void>) => {
  queue = queue.then(action).catch((error: unknown) => { console.error('Daily journey event failed:', error); });
};

export const startDailyJourney = (): Promise<void> => {
  const telemetry = getClient();
  if (!telemetry) return Promise.resolve();
  return Promise.resolve().then(async () => {
    if (!telemetry.getActiveJourneyId()) await run(() => telemetry.startJourney());
  }).catch((error: unknown) => { console.error('Daily journey start failed:', error); });
};

export const dailyJourneyReady = () => {
  const telemetry = getClient();
  if (telemetry) void run(() => telemetry.appReady());
};

const hasActiveJourney = async (telemetry: TelemetryClient): Promise<boolean> => {
  if (telemetry.getActiveJourneyId()) return true;
  if (missingJourneyReported) return false;
  // The splash may have expanded while its start request was still in flight.
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    if (telemetry.getActiveJourneyId()) return true;
  }
  missingJourneyReported = true;
  console.warn('Daily journey events could not be recorded because no active journey was available.');
  return false;
};

type Milestone = 'daily_scratch' | 'daily_guess';
export const restoreDailyJourneyProgress = (hasGuess: boolean) => {
  if (hasGuess) highestProgress = Math.max(highestProgress, 0.5);
};

export const dailyJourneyProgress = (progress: number, action: Milestone) => {
  if (progress <= highestProgress) return;
  highestProgress = progress;
  const telemetry = getClient();
  if (!telemetry) return;
  enqueue(async () => {
    if (await hasActiveJourney(telemetry)) await run(() => telemetry.progress({ progress, action }));
  });
};

export const dailyJourneyReveal = () => {
  const telemetry = getClient();
  if (!telemetry) return;
  enqueue(async () => {
    if (await hasActiveJourney(telemetry)) await run(() => telemetry.interaction({ action: 'daily_reveal' }));
  });
};

export const finishDailyJourney = (timedOut: boolean) => {
  const telemetry = getClient();
  if (!telemetry) return;
  enqueue(async () => {
    if (!await hasActiveJourney(telemetry)) return;
    await run(() => telemetry.progress({ progress: 0.9, action: timedOut ? 'daily_timeout' : 'daily_submit' }));
    await run(() => telemetry.endJourney({ complete: true }));
  });
};
