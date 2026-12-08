import { randomUUID } from 'node:crypto';
import { context, reddit, redis } from '@devvit/web/server';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { dailyGuessSchema, dailyProgressSchema, dailyResultSchema, type DailyLeaderboard, type DailyProgress, type DailyResult } from '../../shared/daily-game';
import { leaderboardGamesKey, leaderboardScoresKey, leaderboardVersionKey } from './global-leaderboard';

const stateSchema = z.object({
  session: z.string().nullable(),
  progress: dailyProgressSchema.nullable(),
  result: dailyResultSchema.nullable(),
  counted: z.boolean().default(false),
  ranked: z.boolean().default(false),
});
type State = z.infer<typeof stateSchema>;
const statsSchema = z.object({ played: z.number().int().min(0), highscore: z.number().int().min(0).nullable() });
type Stats = z.infer<typeof statsSchema>;

const keyForCurrentUser = () => {
  if (!context.postId || context.postData?.kind !== 'daily-game') {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'This is not a daily game post.' });
  }
  if (!context.userId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in to play the daily game.' });
  return `daily:${context.postId}:${context.userId}`;
};

const readState = async (key: string): Promise<State> => {
  const value = await redis.get(key);
  return value === undefined || value === null
    ? { session: null, progress: null, result: null, counted: false, ranked: false }
    : stateSchema.parse(JSON.parse(value));
};

const readStats = async (key: string): Promise<Stats> => {
  const value = await redis.get(key);
  return value == null ? { played: 0, highscore: null } : statsSchema.parse(JSON.parse(value));
};

const changeState = async <T>(
  key: string,
  change: (state: State, stats: Stats | undefined) => {
    state: State; value: T; stats?: Stats;
    guess?: { key: string; userId: string; value: z.infer<typeof dailyGuessSchema> };
    ranking?: { key: string; userId: string; result: DailyResult };
    globalRanking?: { userId: string; score: number };
  },
  statsKey?: string
): Promise<T> => {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const transaction = await redis.watch(...(statsKey ? [key, statsKey] : [key]));
    let queued = false;
    let closed = false;
    try {
      const current = await readState(key);
      const stats = statsKey ? await readStats(statsKey) : undefined;
      const next = change(current, stats);
      await transaction.multi();
      queued = true;
      await transaction.set(key, JSON.stringify(next.state));
      if (statsKey && next.stats) await transaction.set(statsKey, JSON.stringify(next.stats));
      if (next.guess) await transaction.hSet(next.guess.key, { [next.guess.userId]: JSON.stringify(next.guess.value) });
      if (next.ranking) await transaction.hSet(next.ranking.key, {
        [next.ranking.userId]: JSON.stringify({ score: next.ranking.result.final, timeTaken: next.ranking.result.timeTaken }),
      });
      if (next.globalRanking) {
        await transaction.zIncrBy(leaderboardScoresKey, next.globalRanking.userId, next.globalRanking.score);
        await transaction.hIncrBy(leaderboardGamesKey, next.globalRanking.userId, 1);
        await transaction.incrBy(leaderboardVersionKey, 1);
      }
      const replies = await transaction.exec();
      queued = false;
      closed = true;
      const setCount = 1 + (statsKey && next.stats ? 1 : 0);
      const hashCount = (next.guess ? 1 : 0) + (next.ranking ? 1 : 0);
      const expectedReplies = setCount + hashCount + (next.globalRanking ? 3 : 0);
      if (replies.length === expectedReplies
        && replies.slice(0, setCount).every((reply) => reply === 'OK')
        && replies.slice(setCount, setCount + hashCount).every((reply) => reply === 0 || reply === 1)
        && replies.slice(setCount + hashCount).every((reply) => typeof reply === 'number')) return next.value;
    } finally {
      if (!closed) {
        if (!queued) await transaction.multi();
        await transaction.discard();
      }
    }
  }
  throw new TRPCError({ code: 'CONFLICT', message: 'Unable to save the daily game. Please retry.' });
};

const registerLegacyResult = async (key: string, postId: string, userId: string) => {
  await changeState(key, (current, stats) => {
    if (!stats) throw new Error('Missing daily game statistics.');
    if (!current.result) return { state: current, value: undefined };
    return {
      state: { ...current, counted: true, ranked: true }, value: undefined,
      ...(!current.counted ? {
        stats: { played: stats.played + 1, highscore: Math.max(stats.highscore ?? 0, current.result.final) },
      } : {}),
      ...(!current.ranked ? { ranking: { key: `daily:leaderboard:${postId}`, userId, result: current.result } } : {}),
    };
  }, `daily:stats:${postId}`);
};

export const getDailyState = async () => {
  const key = keyForCurrentUser();
  const postId = context.postId;
  const userId = context.userId;
  if (!postId || !userId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing daily game context.' });
  const [state, date] = await Promise.all([
    readState(key),
    typeof context.postData?.date === 'string'
      ? Promise.resolve(context.postData.date)
      : reddit.getPostById(postId).then((post) => post.createdAt.toISOString().slice(0, 10)),
  ]);
  const statsKey = `daily:stats:${postId}`;
  if (state.result && (!state.counted || !state.ranked)) await registerLegacyResult(key, postId, userId);
  const stats = await readStats(statsKey);
  return { progress: state.progress, result: state.result, stats, date };
};

export const startDailySession = async () => {
  const key = keyForCurrentUser();
  const session = randomUUID();
  return changeState(key, (state) => {
    if (state.result) throw new TRPCError({ code: 'CONFLICT', message: 'You already completed this daily game.' });
    return { state: { ...state, session }, value: { session, progress: state.progress } };
  });
};

const assertSession = (state: State, session: string) => {
  if (state.result) throw new TRPCError({ code: 'CONFLICT', message: 'You already completed this daily game.' });
  if (state.session !== session) throw new TRPCError({ code: 'CONFLICT', message: 'This game was opened in another window.' });
};

export const saveDailyProgress = async (session: string, progress: DailyProgress) => {
  return changeState(keyForCurrentUser(), (state) => {
    assertSession(state, session);
    return { state: { ...state, progress }, value: true };
  });
};

export const getDailyResults = async () => {
  const key = keyForCurrentUser();
  const state = await readState(key);
  if (!state.result) throw new TRPCError({ code: 'FORBIDDEN', message: 'Complete the daily game to view results.' });
  if (!context.postId || !context.userId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing daily game context.' });
  const entries = await redis.hGetAll(`daily:guesses:${context.postId}`);
  const own = entries[context.userId];
  return {
    ownUserId: context.userId,
    ownGuess: own === undefined ? null : dailyGuessSchema.parse(JSON.parse(own)),
    guesses: Object.entries(entries)
      .filter(([userId]) => userId !== context.userId)
      .map(([userId, value]) => ({ userId, location: dailyGuessSchema.parse(JSON.parse(value)) })),
  };
};

export const getDailyResultUsername = async (userId: string) => {
  const state = await readState(keyForCurrentUser());
  if (!state.result) throw new TRPCError({ code: 'FORBIDDEN', message: 'Complete the daily game to view results.' });
  if (!context.postId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing daily game context.' });
  if (!/^t2_[a-z0-9]+$/i.test(userId)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid player ID.' });
  const guess = await redis.hGet(`daily:guesses:${context.postId}`, userId);
  if (guess == null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Player location not found.' });
  const id: `t2_${string}` = `t2_${userId.slice(3)}`;
  const user = await reddit.getUserById(id);
  return user?.username ?? '[deleted]';
};

export const getCompletedDailyResult = async (): Promise<DailyResult> => {
  const state = await readState(keyForCurrentUser());
  if (!state.result) throw new TRPCError({ code: 'FORBIDDEN', message: 'Complete the daily game before sharing your score.' });
  return state.result;
};

const leaderboardValueSchema = z.object({
  score: dailyResultSchema.shape.final,
  timeTaken: dailyResultSchema.shape.timeTaken,
});

const migratePreviousGuesses = async (postId: string, stored: Record<string, string>) => {
  const marker = `daily:leaderboard-migrated:${postId}`;
  if (await redis.get(marker)) return;
  const guesses = await redis.hGetAll(`daily:guesses:${postId}`);
  const missing = Object.keys(guesses).filter((id) => !Object.hasOwn(stored, id));
  for (let offset = 0; offset < missing.length; offset += 10) {
    const batch = missing.slice(offset, offset + 10);
    const states = await Promise.all(batch.map((id) => readState(`daily:${postId}:${id}`)));
    const values: Record<string, string> = {};
    for (const [index, id] of batch.entries()) {
      const result = states[index]?.result;
      if (!result) throw new Error('A saved daily guess has no completed result.');
      values[id] = JSON.stringify({ score: result.final, timeTaken: result.timeTaken });
    }
    await redis.hSet(`daily:leaderboard:${postId}`, values);
    Object.assign(stored, values);
  }
  await redis.set(marker, '1');
};

export const getDailyLeaderboard = async (): Promise<DailyLeaderboard> => {
  const key = keyForCurrentUser();
  const postId = context.postId;
  const userId = context.userId;
  if (!postId || !userId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing daily game context.' });
  const state = await readState(key);
  if (!state.result) throw new TRPCError({ code: 'FORBIDDEN', message: 'Complete the daily game to view the leaderboard.' });
  if (!state.counted || !state.ranked) await registerLegacyResult(key, postId, userId);
  const stored = await redis.hGetAll(`daily:leaderboard:${postId}`);
  await migratePreviousGuesses(postId, stored);
  const entries = Object.entries(stored).map(([id, value]) => ({
    id, ...leaderboardValueSchema.parse(JSON.parse(value)),
  })).sort((a, b) => b.score - a.score || a.timeTaken - b.timeTaken || a.id.localeCompare(b.id));
  const stats = await readStats(`daily:stats:${postId}`);
  const unranked = Math.max(0, stats.played - entries.length);
  const ownIndex = entries.findIndex((entry) => entry.id === userId);
  if (ownIndex < 0) throw new Error('The completed player is missing from the leaderboard.');
  const getEntry = async (index: number) => {
    const entry = entries[index];
    if (!entry || !entry.id.startsWith('t2_')) throw new Error('Invalid leaderboard player.');
    const id: `t2_${string}` = `t2_${entry.id.slice(3)}`;
    const user = await reddit.getUserById(id);
    return {
      username: user?.username ?? '[deleted]', score: entry.score, timeTaken: entry.timeTaken,
      rank: index + 1, topPercent: Math.ceil((index + 1) * 100 / entries.length), isOwn: entry.id === userId,
      incomplete: unranked > 0,
    };
  };
  const [top, outsideTop] = await Promise.all([
    Promise.all(entries.slice(0, 5).map((_, index) => getEntry(index))),
    ownIndex >= 5 ? getEntry(ownIndex) : Promise.resolve(undefined),
  ]);
  const own = outsideTop ?? top[ownIndex];
  if (!own) throw new Error('The completed player is missing from the leaderboard.');
  return { top, own, total: entries.length, unranked };
};

export const finishDailyGame = async (session: string, result: DailyResult, guess: z.infer<typeof dailyGuessSchema>) => {
  const key = keyForCurrentUser();
  const postId = context.postId;
  const userId = context.userId;
  if (!postId || !userId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing daily game context.' });
  return changeState(key, (state, stats) => {
    assertSession(state, session);
    if (!stats) throw new Error('Missing daily game statistics.');
    return {
      state: { ...state, session: null, result, counted: true, ranked: true }, value: result,
      stats: { played: stats.played + 1, highscore: Math.max(stats.highscore ?? 0, result.final) },
      guess: { key: `daily:guesses:${postId}`, userId, value: guess },
      ranking: { key: `daily:leaderboard:${postId}`, userId, result },
      globalRanking: { userId, score: result.final },
    };
  }, `daily:stats:${postId}`);
};
