import { context, reddit } from '@devvit/web/server';
import { TRPCError } from '@trpc/server';
import type { ShareScore } from '../../shared/share-score';
import { getCompletedDailyResult } from './daily-game';

export const shareScore = async (input: ShareScore): Promise<void> => {
  if (!context.userId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in to post a comment.' });
  if (!context.postId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'No post is available to comment on.' });
  const isDaily = context.postData?.kind === 'daily-game';
  if (isDaily !== (input.result.mode === 'daily')) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'This score does not match the current game.' });
  }
  const result = input.result.mode === 'daily'
    ? await getCompletedDailyResult()
    : { final: input.result.score, multiplier: input.result.multiplier, timeTaken: input.result.timeTaken };
  const details = [
    ...(input.shareScore ? [`- Score: ${result.final.toLocaleString()}p`] : []),
    ...(input.shareMultiplier ? [`- Multiplier: ${result.multiplier.toFixed(2)}x`] : []),
    ...(input.shareTime ? [`- Time: ${result.timeTaken} seconds`] : []),
  ];
  const text = `${input.message}${details.length ? `\n\nScratch Maps\n\n${details.join('\n')}` : ''}`;
  await reddit.submitComment({ id: context.postId, text, runAs: 'USER' });
};
