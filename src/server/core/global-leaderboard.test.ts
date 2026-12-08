import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
const zRange = vi.hoisted(() => vi.fn());
const zCard = vi.hoisted(() => vi.fn());
const zRank = vi.hoisted(() => vi.fn());
const zScore = vi.hoisted(() => vi.fn());
const hGet = vi.hoisted(() => vi.fn());
const watch = vi.hoisted(() => vi.fn());
const getUser = vi.hoisted(() => vi.fn());
vi.mock('@devvit/web/server', () => ({
  context: { userId: 't2_player' },
  redis: { get, zRange, zCard, zRank, zScore, hGet, watch },
  reddit: { getUserById: getUser },
}));

import { getGlobalLeaderboard } from './global-leaderboard';

beforeEach(() => {
  get.mockReset().mockResolvedValue(undefined);
  zRange.mockReset().mockResolvedValue([{ member: 't2_player', score: 100 }]);
  zCard.mockReset().mockResolvedValue(1);
  zRank.mockReset().mockResolvedValue(0);
  zScore.mockReset();
  hGet.mockReset().mockResolvedValue('1');
  watch.mockReset().mockRejectedValue(new Error('transaction not found'));
  getUser.mockReset().mockResolvedValue({ username: 'player' });
});

describe('global leaderboard snapshots', () => {
  it('reads existing data without opening a watched transaction', async () => {
    expect(await getGlobalLeaderboard()).toEqual({
      top: [{ username: 'player', rank: 1, score: 100, games: 1, isOwn: true }],
      own: { username: 'player', rank: 1, score: 100, games: 1, isOwn: true },
    });
    expect(watch).not.toHaveBeenCalled();
  });

  it('retries a snapshot when a concurrent completion changes the version', async () => {
    get.mockResolvedValueOnce('1').mockResolvedValueOnce('2').mockResolvedValue('2');
    zRange.mockResolvedValueOnce([{ member: 't2_player', score: 100 }])
      .mockResolvedValue([{ member: 't2_player', score: 250 }]);
    hGet.mockResolvedValueOnce('1').mockResolvedValue('2');
    expect((await getGlobalLeaderboard()).own).toMatchObject({ score: 250, games: 2 });
    expect(zRange).toHaveBeenCalledTimes(2);
    expect(getUser).toHaveBeenCalledOnce();
  });

  it('returns a conflict instead of an inconsistent snapshot when updates continue', async () => {
    let version = 0;
    get.mockImplementation(async () => String(version++));
    await expect(getGlobalLeaderboard()).rejects.toThrow('The leaderboard is changing. Please retry.');
    expect(zRange).toHaveBeenCalledTimes(8);
    expect(getUser).not.toHaveBeenCalled();
  });
});
