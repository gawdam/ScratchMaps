import { telemetry } from '@devvit/analytics/server/reddit';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

const journeyId = z.string().min(1).max(128);
const action = z.enum(['daily_scratch', 'daily_guess', 'daily_reveal', 'daily_submit', 'daily_timeout']);
const progressSchema = z.object({ journeyId, progress: z.number().min(0).max(1), action });
const interactionSchema = z.object({ journeyId, action });
const endSchema = z.object({ journeyId, complete: z.boolean() });

export const telemetryRoutes = new Hono();

// The SDK's supplied HTTP router is Express-only; these routes adapt its public server client to Hono.
const readJson = async (c: Context): Promise<unknown> => {
  try {
    return await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
};

telemetryRoutes.post('/journey/app-ready', async (c) => c.json(await telemetry.appReady()));
telemetryRoutes.post('/journey/start', async (c) => c.json(await telemetry.startJourney()));
telemetryRoutes.post('/journey/progress', async (c) => {
  const parsed = progressSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ error: 'Invalid journey progress.' }, 400);
  return c.json(await telemetry.journeyProgress(parsed.data));
});
telemetryRoutes.post('/journey/interaction', async (c) => {
  const parsed = interactionSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ error: 'Invalid journey interaction.' }, 400);
  return c.json(await telemetry.journeyInteraction({ ...parsed.data, actionDetails: '' }));
});
telemetryRoutes.post('/journey/end', async (c) => {
  const parsed = endSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ error: 'Invalid journey completion.' }, 400);
  return c.json(await telemetry.endJourney(parsed.data));
});
