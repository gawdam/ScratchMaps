import { describe, expect, it } from 'vitest';
import { clusterResults } from './result-clusters';

describe('daily results clustering', () => {
  it('groups points across cell and antimeridian boundaries', () => {
    expect(clusterResults([{ x: 35, y: 20 }, { x: 37, y: 20 }, { x: 180, y: 20 }], 256))
      .toEqual([{ x: 36, y: 20, count: 2, includesOwn: false }, { x: 180, y: 20, count: 1, includesOwn: false }]);
    expect(clusterResults([{ x: 250, y: 20 }, { x: 6, y: 20 }], 256))
      .toEqual([{ x: 0, y: 20, count: 2, includesOwn: false }]);
  });

  it('separates points as their projected distance grows and keeps duplicates grouped', () => {
    expect(clusterResults([{ x: 10, y: 10 }, { x: 30, y: 10 }], 256)).toHaveLength(1);
    expect(clusterResults([{ x: 20, y: 20 }, { x: 60, y: 20 }], 512)).toHaveLength(2);
    expect(clusterResults([{ x: 20, y: 20 }, { x: 20, y: 20 }], 512)[0]?.count).toBe(2);
  });

  it('counts the user in a nearby cluster while keeping their marker identifiable', () => {
    expect(clusterResults([{ x: 10, y: 10 }, { x: 11, y: 10, own: true }], 256))
      .toEqual([{ x: 10.5, y: 10, count: 2, includesOwn: true }]);
  });

  it('retains the player identity only for an individual marker', () => {
    expect(clusterResults([
      { x: 10, y: 10, userId: 't2_a' }, { x: 11, y: 10, userId: 't2_b' },
      { x: 100, y: 10, userId: 't2_c' },
    ], 256)).toEqual([
      { x: 10.5, y: 10, count: 2, includesOwn: false },
      { x: 100, y: 10, count: 1, includesOwn: false, userId: 't2_c' },
    ]);
  });
});
