import { initTRPC } from '@trpc/server';
import { transformer } from '../shared/transformer';
import { Context } from './context';
import { context, reddit } from '@devvit/web/server';
import { countDecrement, countGet, countIncrement } from './core/count';
import { z } from 'zod';
import { dailyGuessSchema, dailyProgressSchema, dailyResultSchema } from '../shared/daily-game';
import { finishDailyGame, getDailyLeaderboard, getDailyResults, getDailyResultUsername, getDailyState, saveDailyProgress, startDailySession } from './core/daily-game';
import { shareScoreSchema } from '../shared/share-score';
import { shareScore } from './core/share-score';
import { getGlobalLeaderboard } from './core/global-leaderboard';
import { getLatestDailyPost } from './core/post';

/**
 * Initialization of tRPC backend
 * Should be done only once per backend!
 */
const t = initTRPC.context<Context>().create({
  transformer,
});

/**
 * Export reusable router and procedure helpers
 * that can be used throughout the router
 */
export const router = t.router;
export const publicProcedure = t.procedure;

export const appRouter = t.router({
  globalLeaderboard: publicProcedure.query(getGlobalLeaderboard),
  shareScore: publicProcedure.input(shareScoreSchema).mutation(({ input }) => shareScore(input)),
  daily: t.router({
    latest: publicProcedure.query(getLatestDailyPost),
    get: publicProcedure.query(getDailyState),
    results: publicProcedure.query(getDailyResults),
    resultUsername: publicProcedure.input(z.string().regex(/^t2_[a-z0-9]+$/i))
      .query(({ input }) => getDailyResultUsername(input)),
    leaderboard: publicProcedure.query(getDailyLeaderboard),
    start: publicProcedure.mutation(startDailySession),
    save: publicProcedure.input(z.object({ session: z.string().uuid(), progress: dailyProgressSchema }))
      .mutation(({ input }) => saveDailyProgress(input.session, input.progress)),
    finish: publicProcedure.input(z.object({ session: z.string().uuid(), result: dailyResultSchema, guess: dailyGuessSchema }))
      .mutation(({ input }) => finishDailyGame(input.session, input.result, input.guess)),
  }),
  init: t.router({
    get: publicProcedure.query(async () => {
      const [count, username] = await Promise.all([
        countGet(),
        reddit.getCurrentUsername(),
      ]);

      return {
        count,
        postId: context.postId,
        username,
      };
    }),
  }),
  counter: t.router({
    increment: publicProcedure
      .input(z.number().optional())
      .mutation(async ({ input }) => {
        const { postId } = context;
        return {
          count: await countIncrement(input),
          postId,
          type: 'increment',
        };
      }),
    decrement: publicProcedure
      .input(z.number().optional())
      .mutation(async ({ input }) => {
        const { postId } = context;
        return {
          count: await countDecrement(input),
          postId,
          type: 'decrement',
        };
      }),
    get: publicProcedure.query(async () => {
      return await countGet();
    }),
  }),
});

export type AppRouter = typeof appRouter;
