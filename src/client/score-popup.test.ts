/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Building, Car, Footprints, Plane } from '@matita/icons';
import { distanceTier, rankMarkup, showScorePopup } from './score-popup';

const leaderboard = (rank: number, total: number, unranked = 0) => ({
  own: { rank, topPercent: Math.ceil(rank * 100 / total), username: 'player', score: 6000, timeTaken: 10, isOwn: true },
  total, unranked,
});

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
    }, vi.fn());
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

  it.each(['Continue', 'New game'])('reveals the actions and handles %s', (action) => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    const onNewGame = vi.fn();
    const dispose = showScorePopup(parent, {
      distanceKm: 50, base: 4000, hintCost: 0, multiplier: 1.5, final: 6000,
    }, onNewGame);
    try {
      const actions = parent.querySelector('.score-actions');
      const buttons = actions?.querySelectorAll('button');
      expect([...buttons ?? []].map((button) => button.textContent)).toEqual(['Continue', 'New game']);
      expect(actions?.classList.contains('score-show')).toBe(false);
      vi.advanceTimersByTime(150 + parent.querySelectorAll('.score-row').length * 650);
      expect(actions?.classList.contains('score-show')).toBe(true);
      buttons?.[action === 'Continue' ? 0 : 1]?.click();
      expect(parent.querySelector('.score-popup')).toBeNull();
      expect(onNewGame).toHaveBeenCalledTimes(action === 'New game' ? 1 : 0);
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });

  it('offers results alongside return to post for daily games', () => {
    const parent = document.createElement('div');
    const onResults = vi.fn();
    const dispose = showScorePopup(parent, {
      distanceKm: 50, base: 4000, hintCost: 0, multiplier: 1.5, final: 6000,
    }, undefined, vi.fn(), onResults);
    try {
      expect([...parent.querySelectorAll('.score-actions button')].map((button) => button.textContent?.trim()))
        .toEqual(['Return to post', 'Show results']);
      parent.querySelector<HTMLButtonElement>('.score-results')?.click();
      expect(onResults).toHaveBeenCalledOnce();
      expect(parent.querySelector('.score-popup')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('reveals the share prompt separately from the other scorecard actions', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    const onShare = vi.fn();
    const dispose = showScorePopup(parent, {
      distanceKm: 50, base: 4000, hintCost: 0, multiplier: 1.5, final: 6000,
    }, undefined, undefined, undefined, undefined, onShare);
    try {
      const prompt = parent.querySelector('.score-share');
      expect(prompt?.textContent).toContain('Share your clues');
      expect(prompt?.querySelector('.score-share-button')?.textContent).toContain('Share your score');
      expect(prompt?.classList.contains('score-show')).toBe(false);
      vi.advanceTimersByTime(150 + parent.querySelectorAll('.score-row').length * 650);
      expect(prompt?.classList.contains('score-show')).toBe(true);
      expect(parent.querySelectorAll('.score-actions.score-show')).toHaveLength(2);
      parent.querySelector<HTMLButtonElement>('.score-share-button')?.click();
      expect(onShare).toHaveBeenCalledOnce();
      expect(parent.querySelector('.score-popup')).not.toBeNull();
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });

  it('shows the daily rank and matching number styles in the calculation', async () => {
    const parent = document.createElement('div');
    const dispose = showScorePopup(parent, {
      distanceKm: 50, base: 4000, hintCost: 0, multiplier: 1.5, final: 6000,
    }, undefined, undefined, undefined, async () => leaderboard(102, 510));
    try {
      expect(parent.querySelector('.score-ranking')?.textContent).toBe('Loading rank...');
      await vi.waitFor(() => expect(parent.querySelector('.score-ranking')?.textContent).toBe('Rank #102'));
      expect(parent.querySelector('.score-ranking .score-number')?.textContent).toBe('102');
      expect([...parent.querySelectorAll('.score-row .score-number')].map((number) => number.textContent))
        .toEqual(['50', '4,000', '1.50', '6,000', '102']);
    } finally {
      dispose();
    }
  });

  it.each([
    { rank: 1, total: 100, unranked: 0, text: 'Rank #1', tag: false },
    { rank: 10, total: 101, unranked: 0, text: 'Rank #10 Top 10%', tag: true },
    { rank: 11, total: 101, unranked: 0, text: 'Rank #11', tag: false },
    { rank: 100, total: 1000, unranked: 0, text: 'Rank #100 Top 10%', tag: true },
    { rank: 101, total: 1000, unranked: 0, text: 'Rank #101', tag: false },
    { rank: 1, total: 101, unranked: 1, text: 'Rank #1 (ranked players)', tag: false },
  ])('shows the top-10% tag only for eligible complete rankings: $rank of $total', ({ rank, total, unranked, text, tag }) => {
    const element = document.createElement('div');
    element.innerHTML = rankMarkup(leaderboard(rank, total, unranked));
    expect(element.textContent).toBe(text);
    expect(element.querySelector('.score-top-tag') !== null).toBe(tag);
  });

  it('shows the top-10% tag on an eligible game scorecard', async () => {
    const parent = document.createElement('div');
    const dispose = showScorePopup(parent, {
      distanceKm: 50, timeTaken: 13, base: 4000, hintCost: 100, multiplier: 1.5, final: 5850,
    }, undefined, undefined, undefined, async () => leaderboard(10, 101));
    try {
      await vi.waitFor(() => expect(parent.querySelector('.score-top-tag')?.textContent).toBe('Top 10%'));
      expect(parent.querySelector('.score-time .score-number')?.textContent).toBe('13');
      expect([...parent.querySelectorAll('.score-number')].map((number) => number.textContent))
        .toEqual(['13', '50', '4,000', '100', '1.50', '5,850', '10', '10%']);
    } finally {
      dispose();
    }
  });

  it('uses the clue font for scorecard numbers', () => {
    const css = readFileSync(join('src', 'client', 'index.css'), 'utf8');
    const clueRule = css.match(/\.daily-hint\s*\{[^}]*\}/);
    const boldRule = css.match(/\.score-row b\s*\{[^}]*\}/);
    const numberRule = css.match(/\.score-number, \.score-row b\.score-number\s*\{[^}]*\}/);
    expect(clueRule).not.toBeNull();
    expect(boldRule).not.toBeNull();
    expect(numberRule).not.toBeNull();
    const style = document.createElement('style');
    style.textContent = `${clueRule?.[0]} ${boldRule?.[0]} ${numberRule?.[0]}`;
    document.head.append(style);
    const parent = document.createElement('div');
    parent.innerHTML = '<div class="daily-hint">20%</div><div class="score-row"><b class="score-number">5000</b><span class="score-number">20</span></div>';
    document.body.append(parent);
    try {
      const clue = parent.querySelector('.daily-hint');
      expect(clue).not.toBeNull();
      if (!clue) throw new Error('Missing clue.');
      for (const number of parent.querySelectorAll('.score-number')) {
        expect(getComputedStyle(number).fontFamily).toBe(getComputedStyle(clue).fontFamily);
        expect(getComputedStyle(number).fontWeight).toBe(getComputedStyle(clue).fontWeight);
      }
    } finally {
      parent.remove();
      style.remove();
    }
  });

  it('shows an explicit message when rank lookup fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const parent = document.createElement('div');
    const dispose = showScorePopup(parent, {
      distanceKm: 50, base: 4000, hintCost: 0, multiplier: 1.5, final: 6000,
    }, undefined, undefined, undefined, async () => { throw new Error('Unavailable'); });
    try {
      await vi.waitFor(() => expect(parent.querySelector('.score-ranking')?.textContent).toBe('Rank unavailable.'));
    } finally {
      dispose();
      log.mockRestore();
    }
  });
});
