import { describe, expect, it, vi } from 'vitest';
import { Building, Car, Footprints, Plane } from '@matita/icons';
import { distanceTier, showScorePopup } from './score-popup';

describe('distanceTier', () => {
  it('picks the title and icon by distance', () => {
    expect(distanceTier(9.9)).toEqual({ title: 'Walking distance!', icon: Footprints });
    expect(distanceTier(10).icon).toBe(Building);
    expect(distanceTier(99).title).toBe('Within city limits!');
    expect(distanceTier(100).icon).toBe(Car);
    expect(distanceTier(499).title).toBe('Can drive there!');
    expect(distanceTier(500).icon).toBe(Plane);
  });

  it('reveals the elapsed time first in the score calculation', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    const dispose = showScorePopup(parent, {
      distanceKm: 50, timeTaken: 13, base: 4000, hintCost: 100, multiplier: 1.5, final: 5850,
    });
    try {
      const rows = parent.querySelectorAll('.score-row');
      expect(rows[0]?.textContent).toBe('Solved in 13 seconds');
      expect(rows[1]?.textContent).toContain('Within city limits!');
      vi.advanceTimersByTime(150);
      expect(rows[0]?.classList.contains('score-show')).toBe(true);
      expect(rows[1]?.classList.contains('score-show')).toBe(false);
      vi.advanceTimersByTime(650);
      expect(rows[1]?.classList.contains('score-show')).toBe(true);
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });
});
