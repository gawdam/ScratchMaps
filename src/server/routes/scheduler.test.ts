import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
const set = vi.hoisted(() => vi.fn());
const incr = vi.hoisted(() => vi.fn());
const zAdd = vi.hoisted(() => vi.fn());
const submit = vi.hoisted(() => vi.fn());
const getSubreddit = vi.hoisted(() => vi.fn());
vi.mock('@devvit/web/server', () => ({
  context: {}, redis: { get, set, incrBy: incr, zAdd },
  reddit: { submitCustomPost: submit, getCurrentSubreddit: getSubreddit },
}));

import { schedulerRoutes } from './scheduler';

const run = () => schedulerRoutes.request('/daily-game', { method: 'POST' });
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T18:30:00Z'));
  const values = new Map<string, string>();
  get.mockReset().mockImplementation(async (key: string) => values.get(key));
  set.mockReset().mockImplementation(async (key: string, value: string, options?: { nx?: boolean }) => {
    if (options?.nx && values.has(key)) return '';
    values.set(key, value);
    return 'OK';
  });
  incr.mockReset().mockResolvedValueOnce(1).mockResolvedValue(2);
  zAdd.mockReset().mockResolvedValue(1);
  getSubreddit.mockReset().mockResolvedValue({ name: 'scratchmaps_test' });
  submit.mockReset().mockResolvedValue({ id: 't3_daily', createdAt: new Date('2026-12-08T18:30:00Z') });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('scheduled daily game', () => {
  it('registers a midnight IST cron on the scheduler endpoint', async () => {
    const config = JSON.parse(await readFile(new URL('../../../devvit.json', import.meta.url), 'utf8'));
    expect(config.scheduler.tasks['daily-game']).toEqual({
      endpoint: '/internal/scheduler/daily-game', cron: '30 18 * * *',
    });
  });

  it('posts once per IST day with the correct daily date, including year boundaries', async () => {
    expect((await run()).status).toBe(200);
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      title: 'ScratchMaps Daily #1', entry: 'daily-splash', subredditName: 'scratchmaps_test',
      postData: expect.objectContaining({ kind: 'daily-game', date: '2026-12-09' }),
    }));
    expect(set).toHaveBeenCalledWith('daily:scheduled-post:2026-12-09', 't3_daily');
    expect(set).toHaveBeenCalledWith('daily:scheduled-post-lock:2026-12-09', '1', {
      nx: true, expiration: new Date('2026-12-08T18:35:00Z'),
    });
    expect((await run()).status).toBe(200);
    expect(submit).toHaveBeenCalledOnce();
    vi.setSystemTime(new Date('2026-12-31T18:30:00Z'));
    expect((await run()).status).toBe(200);
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({
      title: 'ScratchMaps Daily #2', postData: expect.objectContaining({ date: '2027-01-01' }),
    }));
  });

  it('prevents concurrent deliveries from creating a second post', async () => {
    let finish = (post: { id: string; createdAt: Date }) => { void post; };
    submit.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = run();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await run()).status).toBe(503);
    expect(submit).toHaveBeenCalledOnce();
    finish({ id: 't3_daily', createdAt: new Date() });
    expect((await first).status).toBe(200);
    warn.mockRestore();
  });

  it('reports a posting failure instead of claiming success', async () => {
    submit.mockRejectedValueOnce(new Error('Reddit unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await run()).status).toBe(500);
    expect(await get('daily:scheduled-post:2026-12-09')).toBeUndefined();
    expect(log).toHaveBeenCalled();
  });

  it('records a created post even if indexing fails', async () => {
    zAdd.mockRejectedValueOnce(new Error('Redis unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await run()).status).toBe(200);
    expect(await get('daily:scheduled-post:2026-12-09')).toBe('t3_daily');
    expect((await run()).status).toBe(200);
    expect(submit).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalled();
  });

  it('reports the post ID if recording a successful submission fails', async () => {
    const originalSet = set.getMockImplementation();
    set.mockImplementation(async (key: string, value: string, options?: { nx?: boolean }) => {
      if (key === 'daily:scheduled-post:2026-12-09') throw new Error('Redis unavailable');
      if (!originalSet) throw new Error('Missing Redis mock.');
      return originalSet(key, value, options);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await run()).status).toBe(500);
    expect(log).toHaveBeenCalledWith('Scheduled daily post was created but could not be recorded:', 't3_daily', expect.any(Error));
  });
});
