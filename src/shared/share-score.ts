import { z } from 'zod';

const regularResultSchema = z.object({
  mode: z.literal('regular'),
  score: z.number().int().min(0).max(10_000),
  multiplier: z.number().finite().min(1).max(2),
  timeTaken: z.number().int().min(0).max(120).optional(),
});

export const shareScoreSchema = z.object({
  message: z.string().trim().min(1).max(2500),
  shareScore: z.boolean(),
  shareMultiplier: z.boolean(),
  shareTime: z.boolean(),
  result: z.discriminatedUnion('mode', [z.object({ mode: z.literal('daily') }), regularResultSchema]),
}).refine((value) => !value.shareTime || value.result.mode === 'daily' || value.result.timeTaken !== undefined, {
  message: 'Time is unavailable for this game.',
  path: ['shareTime'],
});

export type ShareScore = z.infer<typeof shareScoreSchema>;
