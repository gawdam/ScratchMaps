import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { createDailyPost, createPost } from '../core/post';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});

menu.post('/daily-create', async (c) => {
  try {
    const { post, indexed } = await createDailyPost();
    return c.json<UiResponse>({
      navigateTo: `https://reddit.com/comments/${post.id}`,
      ...(!indexed ? { showToast: 'Post created, but the daily game link could not be updated yet.' } : {}),
    }, 200);
  } catch (error) {
    console.error('Error creating daily game:', error);
    return c.json<UiResponse>({ showToast: 'Failed to create daily game post' }, 400);
  }
});
