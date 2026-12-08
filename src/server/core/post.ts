import { context, reddit, redis } from '@devvit/web/server';
import { randomUUID } from 'node:crypto';

const dailyPostsKey = 'daily:posts';
type DailyPost = { postId: string; createdAt: number };

const isNewerPost = (candidate: DailyPost, current: DailyPost): boolean => {
  if (candidate.createdAt !== current.createdAt) return candidate.createdAt > current.createdAt;
  const candidateId = candidate.postId.slice(3);
  const currentId = current.postId.slice(3);
  return candidateId.length !== currentId.length
    ? candidateId.length > currentId.length
    : candidateId > currentId;
};

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'ScratchMaps - A little geography game',
  });
};

export const createDailyPost = async (date = new Date().toISOString().slice(0, 10)) => {
  const subredditName = context.subredditName ?? (await reddit.getCurrentSubreddit()).name;
  const number = await redis.incrBy('daily:post-sequence', 1);
  const post = await reddit.submitCustomPost({
    subredditName,
    title: `ScratchMaps Daily #${number}`,
    entry: 'daily-splash',
    postData: { kind: 'daily-game', seed: randomUUID(), date },
  });
  try {
    await redis.zAdd(dailyPostsKey, { member: post.id, score: post.createdAt.getTime() });
    return { post, indexed: true };
  } catch (error) {
    console.error('Daily post created but could not be indexed:', error);
    return { post, indexed: false };
  }
};

export const getLatestDailyPost = async () => {
  let indexedPost: DailyPost | undefined;
  indexed: for (let offset = 0; ; offset += 50) {
    const entries = await redis.zRange(dailyPostsKey, offset, offset + 49, { by: 'rank', reverse: true });
    for (const entry of entries) {
      if (indexedPost && entry.score < indexedPost.createdAt) break indexed;
      if (!entry.member.startsWith('t3_')) throw new Error('Invalid indexed daily post.');
      const id: `t3_${string}` = `t3_${entry.member.slice(3)}`;
      let post;
      try {
        post = await reddit.getPostById(id);
      } catch (error) {
        if (!(error instanceof Error) || error.message !== `no post ${id}`) throw error;
        console.warn('Indexed daily post is no longer available:', id);
        continue;
      }
      if (!post.removed && post.authorName !== '[deleted]') {
        const candidate = { postId: post.id, createdAt: post.createdAt.getTime() };
        if (!indexedPost || isNewerPost(candidate, indexedPost)) indexedPost = candidate;
      }
    }
    if (entries.length < 50) break;
  }
  if (!context.subredditName) throw new Error('Missing subreddit context.');
  const appUser = await reddit.getAppUser();
  if (!appUser) throw new Error('Unable to identify the app account.');
  const posts = reddit.searchPosts({
    subredditName: context.subredditName, query: 'title:"ScratchMaps Daily"', sort: 'new', limit: 100,
  });
  for await (const post of posts) {
    if (post.removed || post.authorId !== appUser.id || !/^ScratchMaps Daily #\d+$/.test(post.title)) continue;
    const data = await post.getPostData();
    if (data?.kind === 'daily-game') {
      const candidate = { postId: post.id, createdAt: post.createdAt.getTime() };
      return { postId: indexedPost && !isNewerPost(candidate, indexedPost) ? indexedPost.postId : post.id };
    }
  }
  return { postId: indexedPost?.postId ?? null };
};
