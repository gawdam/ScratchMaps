import { context, reddit, redis } from '@devvit/web/server';
import { TRPCError } from '@trpc/server';

export const leaderboardScoresKey = 'leaderboard:daily:scores';
export const leaderboardGamesKey = 'leaderboard:daily:games';
export const leaderboardVersionKey = 'leaderboard:daily:version';

export const getGlobalLeaderboard = async () => {
  const userId = context.userId;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    // Daily completions increment this version atomically with scores and game counts.
    const version = await redis.get(leaderboardVersionKey);
    const [scores, total, ownRank] = await Promise.all([
      redis.zRange(leaderboardScoresKey, 0, 4, { by: 'rank', reverse: true }),
      redis.zCard(leaderboardScoresKey),
      userId ? redis.zRank(leaderboardScoresKey, userId) : Promise.resolve(undefined),
    ]);
    const ownIndex = ownRank == null ? undefined : total - ownRank - 1;
    const ownScore = userId && ownIndex !== undefined && ownIndex >= 5
      ? await redis.zScore(leaderboardScoresKey, userId) : undefined;
    const entries = ownIndex !== undefined && ownIndex >= 5 && userId && ownScore != null
      ? [...scores, { member: userId, score: ownScore }]
      : scores;
    const games = await Promise.all(entries.map((entry) => redis.hGet(leaderboardGamesKey, entry.member)));
    if (version !== await redis.get(leaderboardVersionKey)) continue;
    if (ownIndex !== undefined && ownIndex >= 5 && ownScore == null) throw new Error('The leaderboard player is missing a score.');
    const resolved = await Promise.all(entries.map(async (entry, index) => {
      if (!entry.member.startsWith('t2_')) throw new Error('Invalid leaderboard player.');
      const id: `t2_${string}` = `t2_${entry.member.slice(3)}`;
      const count = Number(games[index]);
      if (!games[index] || !Number.isSafeInteger(count) || count < 1) throw new Error('Invalid leaderboard game count.');
      const user = await reddit.getUserById(id);
      return {
        username: user?.username ?? '[deleted]',
        rank: index < scores.length ? index + 1 : (ownIndex ?? 0) + 1,
        score: entry.score,
        games: count,
        isOwn: entry.member === userId,
      };
    }));
    return { top: resolved.slice(0, scores.length), own: resolved.find((entry) => entry.isOwn) ?? null };
  }
  throw new TRPCError({ code: 'CONFLICT', message: 'The leaderboard is changing. Please retry.' });
};
