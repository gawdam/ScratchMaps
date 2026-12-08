import { redis } from '@devvit/web/server';
import type { TaskResponse } from '@devvit/web/server';
import { Hono } from 'hono';
import { createDailyPost } from '../core/post';

export const schedulerRoutes = new Hono();

schedulerRoutes.post('/daily-game', async (c) => {
  // Devvit cron runs in UTC; 18:30 UTC is midnight in India.
  const date = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const postKey = `daily:scheduled-post:${date}`;
  const lockKey = `daily:scheduled-post-lock:${date}`;
  try {
    if (await redis.get(postKey)) return c.json<TaskResponse>({}, 200);
    const lock = await redis.set(lockKey, '1', {
      nx: true, expiration: new Date(Date.now() + 5 * 60_000),
    });
    if (lock !== 'OK') {
      console.warn('Daily post creation is already in progress:', date);
      return c.json({ error: 'Daily post creation is already in progress.' }, 503);
    }
    if (await redis.get(postKey)) return c.json<TaskResponse>({}, 200);
    const { post } = await createDailyPost(date);
    try {
      await redis.set(postKey, post.id);
    } catch (error) {
      console.error('Scheduled daily post was created but could not be recorded:', post.id, error);
      throw error;
    }
    return c.json<TaskResponse>({}, 200);
  } catch (error) {
    console.error('Unable to create scheduled daily post:', error);
    return c.json({ error: 'Unable to create scheduled daily post.' }, 500);
  }
});
