import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const submit = vi.hoisted(() => vi.fn());
const incr = vi.hoisted(() => vi.fn());
const zAdd = vi.hoisted(() => vi.fn());
const zRange = vi.hoisted(() => vi.fn());
const getPost = vi.hoisted(() => vi.fn());
const getAppUser = vi.hoisted(() => vi.fn());
const searchPosts = vi.hoisted(() => vi.fn());
vi.mock('@devvit/web/server', () => ({
  context: { subredditName: 'scratchmaps_test' },
  reddit: { submitCustomPost: submit, getPostById: getPost, getAppUser, searchPosts },
  redis: { incrBy: incr, zAdd, zRange },
}));

import { createDailyPost, getLatestDailyPost } from './post';
import { menu } from '../routes/menu';

beforeEach(() => {
  submit.mockReset().mockResolvedValue({ id: 't3_daily', createdAt: new Date('2026-12-08T00:00:00Z') });
  incr.mockReset().mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValue(3);
  zAdd.mockReset().mockResolvedValue(1);
  zRange.mockReset().mockResolvedValue([]);
  getPost.mockReset();
  getAppUser.mockReset().mockResolvedValue({ id: 't2_app' });
  searchPosts.mockReset().mockReturnValue({ async *[Symbol.asyncIterator]() {} });
});

describe('daily post', () => {
  it('creates a daily post with a unique seed and the daily inline entrypoint', async () => {
    await createDailyPost();
    await createDailyPost();
    const first = submit.mock.calls[0]?.[0];
    const second = submit.mock.calls[1]?.[0];
    expect(first).toMatchObject({ title: 'ScratchMaps Daily #1', entry: 'daily-splash', postData: { kind: 'daily-game', seed: expect.any(String), date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) } });
    expect(second.title).toBe('ScratchMaps Daily #2');
    expect(first.postData.seed).not.toBe(second.postData.seed);
    expect(zAdd).toHaveBeenCalledWith('daily:posts', { member: 't3_daily', score: Date.parse('2026-12-08T00:00:00Z') });
    const config = JSON.parse(await readFile(new URL('../../../devvit.json', import.meta.url), 'utf8'));
    expect(config.post.entrypoints['daily-splash']).toMatchObject({ inline: true, entry: 'daily-splash.html' });
    expect(config.post.entrypoints.daily.entry).toBe('daily.html');
    expect(config.menu.items).toContainEqual(expect.objectContaining({ endpoint: '/internal/menu/daily-create' }));
  });

  it('routes the moderator action to the newly created daily post', async () => {
    const response = await menu.request('/daily-create', { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ navigateTo: 'https://reddit.com/comments/t3_daily' });
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ entry: 'daily-splash' }));
  });

  it('reports post creation errors', async () => {
    submit.mockRejectedValueOnce(new Error('Unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await menu.request('/daily-create', { method: 'POST' });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ showToast: 'Failed to create daily game post' });
    } finally {
      log.mockRestore();
    }
  });

  it('finds the newest available indexed post and compares it with older unindexed posts', async () => {
    zRange.mockResolvedValue([
      { member: 't3_removed', score: Date.parse('2026-12-09T00:00:00Z') },
      { member: 't3_indexed', score: Date.parse('2026-12-08T00:00:00Z') },
    ]);
    getPost.mockImplementation(async (id: string) => id === 't3_removed'
      ? { id, removed: true }
      : { id, removed: false, authorName: 'app', createdAt: new Date('2026-12-08T00:00:00Z') });
    const old = {
      id: 't3_old', title: 'ScratchMaps Daily #4', authorId: 't2_app', removed: false,
      createdAt: new Date('2026-12-07T00:00:00Z'), getPostData: async () => ({ kind: 'daily-game' }),
    };
    searchPosts.mockReturnValue({ async *[Symbol.asyncIterator]() { yield old; } });
    expect(await getLatestDailyPost()).toEqual({ postId: 't3_indexed' });
    expect(searchPosts).toHaveBeenCalledWith(expect.objectContaining({ subredditName: 'scratchmaps_test', sort: 'new' }));
    old.createdAt = new Date('2026-12-09T00:00:00Z');
    expect(await getLatestDailyPost()).toEqual({ postId: 't3_old' });
  });

  it('chooses the newer Reddit post when indexed posts share a creation second', async () => {
    const time = Date.parse('2026-12-08T00:00:00Z');
    zRange.mockResolvedValue([{ member: 't3_z', score: time }, { member: 't3_10', score: time }]);
    getPost.mockImplementation(async (id: string) => ({
      id, removed: false, authorName: 'app', createdAt: new Date(time),
    }));
    expect(await getLatestDailyPost()).toEqual({ postId: 't3_10' });
  });

  it('finds legacy daily posts only from this app and reports when none exist', async () => {
    const unrelated = { title: 'ScratchMaps Daily #7', authorId: 't2_other', removed: false };
    const wrongKind = {
      title: 'ScratchMaps Daily #8', authorId: 't2_app', removed: false, getPostData: async () => ({ kind: 'other' }),
    };
    const daily = {
      id: 't3_legacy', title: 'ScratchMaps Daily #9', authorId: 't2_app', removed: false,
      createdAt: new Date('2026-12-07T00:00:00Z'), getPostData: async () => ({ kind: 'daily-game' }),
    };
    searchPosts.mockReturnValue({ async *[Symbol.asyncIterator]() { yield unrelated; yield wrongKind; yield daily; } });
    expect(await getLatestDailyPost()).toEqual({ postId: 't3_legacy' });
    searchPosts.mockReturnValue({ async *[Symbol.asyncIterator]() {} });
    expect(await getLatestDailyPost()).toEqual({ postId: null });
  });

  it('skips missing indexed posts but propagates lookup errors', async () => {
    zRange.mockResolvedValue([{ member: 't3_missing' }]);
    getPost.mockRejectedValue(new Error('no post t3_missing'));
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await getLatestDailyPost()).toEqual({ postId: null });
      getPost.mockRejectedValue(new Error('Reddit unavailable'));
      await expect(getLatestDailyPost()).rejects.toThrow('Reddit unavailable');
    } finally {
      log.mockRestore();
    }
  });

  it('reports indexing failure without claiming that the post was not created', async () => {
    zAdd.mockRejectedValue(new Error('Redis unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await menu.request('/daily-create', { method: 'POST' });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        navigateTo: 'https://reddit.com/comments/t3_daily',
        showToast: 'Post created, but the daily game link could not be updated yet.',
      });
    } finally {
      log.mockRestore();
    }
  });
});
