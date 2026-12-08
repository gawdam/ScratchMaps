import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => new Map<string, string>());
const hashes = vi.hoisted(() => new Map<string, Record<string, string>>());
const clock = vi.hoisted(() => ({ revision: 0 }));
const sortedScores = vi.hoisted(() => new Map<string, number>());
const getPostById = vi.hoisted(() => vi.fn());
const submitComment = vi.hoisted(() => vi.fn());
const getUserById = vi.hoisted(() => vi.fn(async (id: string) => ({ username: id.slice(3) })));
const context = vi.hoisted(() => ({
  postId: 't3_daily',
  userId: 't2_player',
  postData: { kind: 'daily-game', date: '2026-12-08' },
}));
vi.mock('@devvit/web/server', () => ({
  context,
  reddit: { getPostById, getUserById, submitComment },
  redis: {
    get: async (key: string) => storage.get(key),
    set: async (key: string, value: string) => { storage.set(key, value); },
    zRange: async () => [...sortedScores].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))
      .slice(0, 5).map(([member, score]) => ({ member, score })),
    zCard: async () => sortedScores.size,
    zRank: async (_key: string, id: string) => {
      const index = [...sortedScores].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
        .findIndex(([member]) => member === id);
      return index < 0 ? undefined : index;
    },
    zScore: async (_key: string, id: string) => sortedScores.get(id),
    hGet: async (key: string, id: string) => hashes.get(key)?.[id],
    hGetAll: async (key: string) => hashes.get(key) ?? {},
    hSet: async (key: string, values: Record<string, string>) => {
      hashes.set(key, { ...hashes.get(key), ...values });
      return Object.keys(values).length;
    },
    watch: async () => {
      const revision = clock.revision;
      const writes: [string, string][] = [];
      const hashWrites: [string, Record<string, string>][] = [];
      let increment: { userId: string; score: number } | undefined;
      let gameIncrement: { key: string; userId: string } | undefined;
      let versionIncrement: string | undefined;
      return {
        multi: async () => {},
        set: async (nextKey: string, nextValue: string) => { writes.push([nextKey, nextValue]); },
        incrBy: async (key: string) => { versionIncrement = key; },
        hSet: async (key: string, values: Record<string, string>) => { hashWrites.push([key, values]); },
        zIncrBy: async (_key: string, userId: string, score: number) => { increment = { userId, score }; },
        hIncrBy: async (key: string, userId: string) => { gameIncrement = { key, userId }; },
        exec: async () => {
          if (revision !== clock.revision) return [];
          for (const [key, value] of writes) storage.set(key, value);
          for (const [key, values] of hashWrites) hashes.set(key, { ...hashes.get(key), ...values });
          const replies: (string | number | null)[] = [...writes.map(() => 'OK'), ...hashWrites.map(() => 1)];
          if (increment && gameIncrement) {
            const score = (sortedScores.get(increment.userId) ?? 0) + increment.score;
            sortedScores.set(increment.userId, score);
            const count = Number(hashes.get(gameIncrement.key)?.[gameIncrement.userId] ?? 0) + 1;
            hashes.set(gameIncrement.key, { ...hashes.get(gameIncrement.key), [gameIncrement.userId]: String(count) });
            replies.push(score, count);
          }
          if (versionIncrement) {
            const version = Number(storage.get(versionIncrement) ?? 0) + 1;
            storage.set(versionIncrement, String(version));
            replies.push(version);
          }
          if (writes.length || hashWrites.length || increment) clock.revision += 1;
          return replies;
        },
        discard: async () => {},
        unwatch: async () => {},
      };
    },
  },
}));

import { finishDailyGame, getDailyLeaderboard, getDailyResults, getDailyResultUsername, getDailyState, saveDailyProgress, startDailySession } from './daily-game';
import { shareScore } from './share-score';
import { getGlobalLeaderboard } from './global-leaderboard';
import { appRouter } from '../trpc';
import type { DailyProgress } from '../../shared/daily-game';
import { shareScoreSchema } from '../../shared/share-score';

const progress: DailyProgress = {
  elapsedMs: 1200, cover: null, revealed: false,
  guess: null, filters: [], visibleLayers: [], mapCenter: [0, 0], mapZoom: 2, dialogOpen: true, eraserSize: 36,
};
const result = { distanceKm: 20, timeTaken: 10, base: 5000, hintCost: 0, multiplier: 2, final: 10_000 };
const guess: [number, number] = [10, 20];

beforeEach(() => {
  storage.clear();
  hashes.clear();
  sortedScores.clear();
  clock.revision = 0;
  context.postId = 't3_daily';
  context.userId = 't2_player';
  context.postData.kind = 'daily-game';
  context.postData.date = '2026-12-08';
  submitComment.mockReset().mockResolvedValue({});
});

describe('sharing scores', () => {
  it('posts the saved daily score as the user, including only selected fields', async () => {
    const game = await startDailySession();
    await finishDailyGame(game.session, result, guess);
    await appRouter.createCaller({}).shareScore({
      message: '  Rivers and mountains!  ', shareScore: true, shareMultiplier: true, shareTime: true,
      result: { mode: 'daily' },
    });
    expect(submitComment).toHaveBeenCalledWith({
      id: 't3_daily', runAs: 'USER',
      text: 'Rivers and mountains!\n\nScratch Maps\n\n- Score: 10,000p\n- Multiplier: 2.00x\n- Time: 10 seconds',
    });
    await shareScore(shareScoreSchema.parse({
      message: 'Coastline', shareScore: false, shareMultiplier: true, shareTime: false,
      result: { mode: 'daily' },
    }));
    expect(submitComment).toHaveBeenLastCalledWith({
      id: 't3_daily', runAs: 'USER', text: 'Coastline\n\nScratch Maps\n\n- Multiplier: 2.00x',
    });
  });

  it('supports regular scores and a comment without score details', async () => {
    context.postData.kind = 'navigation';
    const regular = { mode: 'regular', score: 7500, multiplier: 1.5, timeTaken: 30 };
    await shareScore(shareScoreSchema.parse({
      message: 'A river', shareScore: true, shareMultiplier: false, shareTime: true, result: regular,
    }));
    expect(submitComment).toHaveBeenLastCalledWith({
      id: 't3_daily', runAs: 'USER', text: 'A river\n\nScratch Maps\n\n- Score: 7,500p\n- Time: 30 seconds',
    });
    await shareScore(shareScoreSchema.parse({
      message: 'A river', shareScore: false, shareMultiplier: false, shareTime: false, result: regular,
    }));
    expect(submitComment).toHaveBeenLastCalledWith({ id: 't3_daily', runAs: 'USER', text: 'A river' });
  });

  it('rejects empty comments, unavailable times, unfinished daily games and mismatched games', async () => {
    const input = {
      message: 'Clues', shareScore: true, shareMultiplier: true, shareTime: true, result: { mode: 'daily' },
    };
    expect(() => shareScoreSchema.parse({ ...input, message: '   ' })).toThrow();
    expect(() => shareScoreSchema.parse({
      ...input, result: { mode: 'regular', score: 100, multiplier: 1 },
    })).toThrow('Time is unavailable');
    await expect(shareScore(shareScoreSchema.parse(input))).rejects.toThrow('Complete the daily game');
    await expect(shareScore(shareScoreSchema.parse({
      ...input, result: { mode: 'regular', score: 100, multiplier: 1, timeTaken: 10 },
    }))).rejects.toThrow('does not match');
    context.userId = '';
    await expect(shareScore(shareScoreSchema.parse(input))).rejects.toThrow('Sign in');
    expect(submitComment).not.toHaveBeenCalled();
  });

  it('propagates comment posting errors', async () => {
    context.postData.kind = 'navigation';
    submitComment.mockRejectedValue(new Error('Reddit rejected the comment'));
    await expect(shareScore(shareScoreSchema.parse({
      message: 'A river', shareScore: true, shareMultiplier: false, shareTime: false,
      result: { mode: 'regular', score: 100, multiplier: 1 },
    }))).rejects.toThrow('Reddit rejected the comment');
  });
});

describe('daily game storage', () => {
  it('totals new daily results across posts exactly once and includes the current player outside the top five', async () => {
    for (let i = 0; i < 6; i += 1) {
      context.userId = `t2_player${i}`;
      const session = await startDailySession();
      await finishDailyGame(session.session, { ...result, final: 1000 * (6 - i) }, guess);
    }
    context.postId = 't3_other';
    const session = await startDailySession();
    await finishDailyGame(session.session, { ...result, final: 500 }, guess);
    await getDailyState();
    await getDailyState();
    const board = await getGlobalLeaderboard();
    expect(board.top.map((entry) => entry.score)).toEqual([6000, 5000, 4000, 3000, 2000]);
    expect(board.own).toMatchObject({ rank: 6, score: 1500, games: 2, isOwn: true });
    expect(hashes.get('leaderboard:daily:games')?.t2_player5).toBe('2');
    expect(storage.get('leaderboard:daily:version')).toBe('7');
    context.userId = 't2_new';
    expect((await getGlobalLeaderboard()).own).toBeNull();
  });

  it('does not count older results when those players return', async () => {
    storage.set('daily:t3_old:t2_player', JSON.stringify({ session: null, progress: null, result, counted: true, ranked: true }));
    context.postId = 't3_old';
    await getDailyState();
    expect((await getGlobalLeaderboard()).top).toEqual([]);
  });

  it('records simultaneous completions for the same player on different posts, including a zero score', async () => {
    const first = await startDailySession();
    context.postId = 't3_other';
    const second = await startDailySession();
    context.postId = 't3_daily';
    const firstFinish = finishDailyGame(first.session, { ...result, final: 0 }, guess);
    context.postId = 't3_other';
    const secondFinish = finishDailyGame(second.session, { ...result, final: 500 }, guess);
    await Promise.all([firstFinish, secondFinish]);
    expect((await getGlobalLeaderboard()).own).toMatchObject({ score: 500, games: 2, rank: 1 });
    expect(storage.get('leaderboard:daily:version')).toBe('2');
    await expect(finishDailyGame(second.session, result, guess)).rejects.toThrow('already completed');
    expect((await getGlobalLeaderboard()).own).toMatchObject({ score: 500, games: 2 });
    expect(storage.get('leaderboard:daily:version')).toBe('2');
  });
  it('resumes progress on the account and rejects the previous session', async () => {
    const first = await startDailySession();
    await saveDailyProgress(first.session, progress);
    const second = await startDailySession();
    expect(second.progress).toEqual(progress);
    await expect(saveDailyProgress(first.session, progress)).rejects.toThrow('another window');
    await finishDailyGame(second.session, result, guess);
    expect((await getDailyState()).result).toEqual(result);
    expect((await getDailyState()).stats).toEqual({ played: 1, highscore: 10_000 });
    await expect(startDailySession()).rejects.toThrow('already completed');
    await expect(finishDailyGame(second.session, result, guess)).rejects.toThrow('already completed');
    expect((await getDailyState()).stats.played).toBe(1);
  });

  it('keeps attempts separate for each player and post', async () => {
    const first = await startDailySession();
    await finishDailyGame(first.session, result, guess);
    context.userId = 't2_other';
    expect((await getDailyState()).result).toBeNull();
    context.userId = 't2_player';
    context.postId = 't3_other';
    expect((await getDailyState()).result).toBeNull();
  });

  it('resumes older saves without the removed population filter and accepts both paid filters', async () => {
    storage.set('daily:t3_daily:t2_player', JSON.stringify({
      session: 'old-session',
      progress: { ...progress, filters: ['population', 'temperature'], visibleLayers: ['population', 'temperature'] },
      result: null,
    }));
    const resumed = await startDailySession();
    expect(resumed.progress?.filters).toEqual(['temperature']);
    expect(resumed.progress?.visibleLayers).toEqual(['temperature']);
    await finishDailyGame(resumed.session, { ...result, hintCost: 1000 }, guess);
    expect((await getDailyState()).result?.hintCost).toBe(1000);
  });

  it('rejects requests from non-daily posts', async () => {
    context.postData.kind = 'navigation';
    await expect(getDailyState()).rejects.toThrow('not a daily game');
  });

  it('only accepts the latest concurrent session and one concurrent result', async () => {
    const sessions = await Promise.all([startDailySession(), startDailySession()]);
    const saves = await Promise.allSettled(sessions.map(({ session }) => saveDailyProgress(session, progress)));
    expect(saves.filter((save) => save.status === 'fulfilled')).toHaveLength(1);
    const winner = sessions[saves.findIndex((save) => save.status === 'fulfilled')];
    if (!winner) throw new Error('No active session.');
    const finishes = await Promise.allSettled([
      finishDailyGame(winner.session, result, guess),
      finishDailyGame(winner.session, { ...result, final: 1 }, [30, 40]),
    ]);
    expect(finishes.filter((finish) => finish.status === 'fulfilled')).toHaveLength(1);
    expect((await getDailyState()).result).not.toBeNull();
    expect((await getDailyState()).stats.played).toBe(1);
    const savedGuess = (await getDailyResults()).ownGuess;
    expect([guess, [30, 40]]).toContainEqual(savedGuess);
    expect(Object.keys(hashes.get('daily:guesses:t3_daily') ?? {})).toHaveLength(1);
  });

  it('counts completed players and retains the highest score per post', async () => {
    const first = await startDailySession();
    await finishDailyGame(first.session, { ...result, final: 0 }, guess);
    expect((await getDailyState()).stats).toEqual({ played: 1, highscore: 0 });
    context.userId = 't2_other';
    const second = await startDailySession();
    await finishDailyGame(second.session, { ...result, final: 7500 }, guess);
    expect((await getDailyState()).stats).toEqual({ played: 2, highscore: 7500 });
    context.postId = 't3_other';
    expect((await getDailyState()).stats).toEqual({ played: 0, highscore: null });
  });

  it('atomically records simultaneous results from different players', async () => {
    const first = await startDailySession();
    context.userId = 't2_other';
    const second = await startDailySession();
    context.userId = 't2_player';
    const firstFinish = finishDailyGame(first.session, { ...result, final: 7500 }, guess);
    context.userId = 't2_other';
    const secondFinish = finishDailyGame(second.session, { ...result, final: 9000 }, [30, 40]);
    await Promise.all([firstFinish, secondFinish]);
    expect((await getDailyState()).stats).toEqual({ played: 2, highscore: 9000 });
    expect(await getDailyResults()).toEqual({ ownUserId: 't2_other', ownGuess: [30, 40], guesses: [{ userId: 't2_player', location: guess }] });
    expect((await getDailyLeaderboard()).top.map((entry) => entry.score)).toEqual([9000, 7500]);
  });

  it('counts old results once when their players return', async () => {
    storage.set('daily:t3_daily:t2_player', JSON.stringify({ session: null, progress: null, result }));
    expect((await getDailyState()).stats).toEqual({ played: 1, highscore: 10_000 });
    expect((await getDailyState()).stats).toEqual({ played: 1, highscore: 10_000 });
    expect((await getDailyLeaderboard()).own).toMatchObject({ rank: 1, topPercent: 100, score: 10_000 });
    expect(Object.keys(hashes.get('daily:leaderboard:t3_daily') ?? {})).toHaveLength(1);
  });

  it('ranks by score then time, limits the top five, and includes the current player separately', async () => {
    const players = [
      { id: 'a', score: 9000, time: 90 },
      { id: 'b', score: 9000, time: 10 },
      { id: 'c', score: 9000, time: 10 },
      { id: 'd', score: 8000, time: 1 },
      { id: 'e', score: 7000, time: 1 },
      { id: 'f', score: 6000, time: 1 },
    ];
    for (const player of players) {
      context.userId = `t2_${player.id}`;
      const session = await startDailySession();
      await finishDailyGame(session.session, { ...result, final: player.score, timeTaken: player.time }, guess);
    }
    const leaderboard = await getDailyLeaderboard();
    expect(leaderboard.top.map((entry) => [entry.username, entry.rank])).toEqual([
      ['b', 1], ['c', 2], ['a', 3], ['d', 4], ['e', 5],
    ]);
    expect(leaderboard.own).toMatchObject({ username: 'f', rank: 6, topPercent: 100, score: 6000, isOwn: true });
    expect(leaderboard.total).toBe(6);
    context.userId = 't2_a';
    expect((await getDailyLeaderboard()).own).toMatchObject({ rank: 3, topPercent: 50 });
    context.postId = 't3_other';
    await expect(getDailyLeaderboard()).rejects.toThrow('Complete the daily game');
  });

  it('registers a previously counted result in the leaderboard without recounting it', async () => {
    storage.set('daily:t3_daily:t2_player', JSON.stringify({ session: null, progress: null, result, counted: true }));
    storage.set('daily:stats:t3_daily', JSON.stringify({ played: 1, highscore: 10_000 }));
    expect((await getDailyLeaderboard()).own.rank).toBe(1);
    expect((await getDailyState()).stats.played).toBe(1);
  });

  it('marks rankings as incomplete when older players cannot yet be indexed', async () => {
    const session = await startDailySession();
    await finishDailyGame(session.session, result, guess);
    storage.set('daily:stats:t3_daily', JSON.stringify({ played: 2, highscore: 10_000 }));
    const board = await getDailyLeaderboard();
    expect(board.unranked).toBe(1);
    expect(board.own).toMatchObject({ rank: 1, topPercent: 100, incomplete: true });
  });

  it('backfills previously recorded guesses even when those players have not returned', async () => {
    context.userId = 't2_viewer';
    const session = await startDailySession();
    await finishDailyGame(session.session, { ...result, final: 5000 }, guess);
    storage.set('daily:t3_daily:t2_old', JSON.stringify({
      session: null, progress: null, result: { ...result, final: 9000 }, counted: true,
    }));
    hashes.set('daily:guesses:t3_daily', {
      ...hashes.get('daily:guesses:t3_daily'), t2_old: JSON.stringify([1, 2]),
    });
    const board = await getDailyLeaderboard();
    expect(board.top.map((entry) => entry.username)).toEqual(['old', 'viewer']);
    expect(board.own).toMatchObject({ rank: 2, topPercent: 100 });
    expect(storage.get('daily:leaderboard-migrated:t3_daily')).toBe('1');
  });

  it('rejects leaderboard access before completion', async () => {
    await expect(getDailyLeaderboard()).rejects.toThrow('Complete the daily game');
  });

  it('only exposes results to completed players and isolates posts', async () => {
    await expect(getDailyResults()).rejects.toThrow('Complete the daily game');
    const first = await startDailySession();
    await finishDailyGame(first.session, result, guess);
    context.userId = 't2_other';
    await expect(getDailyResults()).rejects.toThrow('Complete the daily game');
    const second = await startDailySession();
    await finishDailyGame(second.session, result, [30, 40]);
    expect(await getDailyResults()).toEqual({ ownUserId: 't2_other', ownGuess: [30, 40], guesses: [{ userId: 't2_player', location: guess }] });
    context.postId = 't3_other';
    await expect(getDailyResults()).rejects.toThrow('Complete the daily game');
  });

  it('does not invent locations for old completed games', async () => {
    storage.set('daily:t3_daily:t2_player', JSON.stringify({ session: null, progress, result }));
    expect(await getDailyResults()).toEqual({ ownUserId: 't2_player', ownGuess: null, guesses: [] });
  });

  it('resolves usernames only for saved locations after completing the game', async () => {
    await expect(getDailyResultUsername('t2_other')).rejects.toThrow('Complete the daily game');
    const game = await startDailySession();
    await finishDailyGame(game.session, result, guess);
    hashes.set('daily:guesses:t3_daily', { ...hashes.get('daily:guesses:t3_daily'), t2_other: JSON.stringify([1, 2]) });
    expect(await appRouter.createCaller({}).daily.resultUsername('t2_other')).toBe('other');
    await expect(getDailyResultUsername('t2_missing')).rejects.toThrow('Player location not found');
    await expect(appRouter.createCaller({}).daily.resultUsername('invalid')).rejects.toThrow();
    context.postId = 't3_other';
    await expect(getDailyResultUsername('t2_other')).rejects.toThrow('Complete the daily game');
  });

  it('uses the post creation date for older daily posts', async () => {
    context.postData.date = '';
    getPostById.mockResolvedValue({ createdAt: new Date('2026-12-08T23:59:00Z') });
    const value = context.postData;
    Reflect.deleteProperty(value, 'date');
    expect((await getDailyState()).date).toBe('2026-12-08');
    expect(getPostById).toHaveBeenCalledWith('t3_daily');
  });
});
