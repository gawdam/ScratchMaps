import { Context, runWithContext } from '@devvit/server';
import { context, reddit, redis } from '@devvit/web/server';
import { Header } from '@devvit/shared-types/Header.js';
import { expect, vi } from 'vitest';
import { test } from '../test';
import { finishDailyGame, getDailyResults, getDailyState, saveDailyProgress, startDailySession } from './daily-game';
import { getGlobalLeaderboard } from './global-leaderboard';

test('stores and reads a daily attempt through the Devvit Redis client', async ({ headers }) => {
  const request = Context({
    ...headers,
    [Header.Post]: 't3_daily',
    [Header.PostData]: JSON.stringify({ developerData: { kind: 'daily-game', seed: 'test', date: '2026-12-08' } }),
  });
  await runWithContext(request, async () => {
    const first = await startDailySession();
    const progress = {
      elapsedMs: 1200, cover: null, revealed: false, guess: null,
      filters: [], visibleLayers: [], mapCenter: [0, 0], mapZoom: 2, dialogOpen: true, eraserSize: 36,
    };
    await saveDailyProgress(first.session, {
      ...progress,
      mapCenter: [0, 0],
    });
    const resumed = await startDailySession();
    expect(resumed.progress).toEqual(progress);
    await expect(saveDailyProgress(first.session, { ...progress, mapCenter: [0, 0] })).rejects.toThrow('another window');
    const score = { distanceKm: 20, timeTaken: 10, base: 5000, hintCost: 0, multiplier: 2, final: 10_000 };
    await finishDailyGame(resumed.session, score, [10, 20]);
    expect((await getDailyState()).result).toEqual(score);
    expect((await getDailyState()).stats).toEqual({ played: 1, highscore: 10_000 });
    expect(await getDailyResults()).toEqual({ ownUserId: context.userId, ownGuess: [10, 20], guesses: [] });
    const leaderboard = await redis.hGetAll('daily:leaderboard:t3_daily');
    expect(context.userId).toBeDefined();
    expect(Object.values(leaderboard)).toEqual([JSON.stringify({ score: 10_000, timeTaken: 10 })]);
    expect(await redis.zScore('leaderboard:daily:scores', context.userId ?? '')).toBe(10_000);
    expect(await redis.hGet('leaderboard:daily:games', context.userId ?? '')).toBe('1');
    expect(await redis.get('leaderboard:daily:version')).toBe('1');
    await getDailyState();
    expect(await redis.hGet('leaderboard:daily:games', context.userId ?? '')).toBe('1');
    vi.spyOn(reddit, 'getUserById').mockResolvedValue(undefined);
    expect(await getGlobalLeaderboard()).toMatchObject({
      top: [{ username: '[deleted]', rank: 1, score: 10_000, games: 1, isOwn: true }],
      own: { rank: 1, score: 10_000, games: 1 },
    });
  });
});
