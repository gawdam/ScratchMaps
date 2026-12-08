import { z } from 'zod';

export const dailyGuessSchema = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);

export const dailyProgressSchema = z.object({
  elapsedMs: z.number().int().min(0).max(120_000),
  cover: z.string().max(1_500_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]*={0,2}$/).nullable(),
  revealed: z.boolean(),
  guess: dailyGuessSchema.nullable(),
  filters: z.array(z.enum(['colors', 'population', 'temperature'])).max(3)
    .transform((filters) => filters.filter((filter) => filter !== 'population')),
  visibleLayers: z.array(z.enum(['colors', 'population', 'temperature', 'rivers', 'landmarks', 'capitals', 'names'])).max(7)
    .transform((layers) => layers.filter((layer) => layer !== 'population')),
  mapCenter: z.tuple([z.number().min(-85.1).max(85.1), z.number().min(-180).max(180)]),
  mapZoom: z.number().min(0).max(12),
  dialogOpen: z.boolean(),
  eraserSize: z.number().refine((size) => [18, 36, 64, 96].includes(size)),
});

export const dailyResultSchema = z.object({
  distanceKm: z.number().finite().min(0),
  timeTaken: z.number().int().min(0).max(120),
  base: z.number().int().min(0).max(5000),
  hintCost: z.number().int().min(0).max(1000),
  multiplier: z.number().min(1).max(2),
  final: z.number().int().min(0).max(10_000),
});

export type DailyProgress = z.infer<typeof dailyProgressSchema>;
export type DailyResult = z.infer<typeof dailyResultSchema>;
export type DailyRank = { rank: number; topPercent: number; incomplete?: boolean };
export type DailyLeaderboardEntry = DailyRank & { username: string; score: number; timeTaken: number; isOwn: boolean };
export type DailyLeaderboard = { top: DailyLeaderboardEntry[]; own: DailyLeaderboardEntry; total: number; unranked: number };
