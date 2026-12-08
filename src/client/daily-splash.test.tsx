import { act } from 'react';
import { expect, it, vi } from 'vitest';

const query = vi.hoisted(() => vi.fn());
const leaderboardQuery = vi.hoisted(() => vi.fn());
const expand = vi.hoisted(() => vi.fn());
const startJourney = vi.hoisted(() => vi.fn(async () => {}));
const waitForPreview = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./daily-journey', () => ({ startDailyJourney: startJourney }));
vi.mock('@devvit/web/client', () => ({
  context: { postData: { kind: 'daily-game', seed: 'post-a' } },
  requestExpandedMode: expand,
}));
vi.mock('./trpc', () => ({ trpc: { daily: { get: { query }, leaderboard: { query: leaderboardQuery } } } }));
vi.mock('./challenge-location', () => ({
  createDailyRandom: () => Math.random,
  createLocationPicker: () => () => [20, 10],
}));
vi.mock('./country-colors', () => ({ colorCountries: () => new Map(), getCountryCoastline: () => ({ type: 'FeatureCollection', features: [] }) }));
vi.mock('./world-countries', () => ({ worldCountries: { type: 'FeatureCollection', features: [] } }));
vi.mock('./snippet-renderer', () => ({
  createSnippetRenderer: () => async () => { await waitForPreview(); return {
    background: 'data:image/png;base64,AA==',
    foregrounds: ['', '', '', 'data:image/png;base64,AA=='],
    clues: { oceanPercent: 20, countries: 2, lakes: 3, rivers: 4, mountains: 5, forests: 6 },
  }; },
  getSnippetBounds: () => ({}),
  getSnippetCapitalPositions: () => [],
  snippetHeight: 196,
  snippetWidth: 280,
}));
vi.mock('./population-count', () => ({
  loadPopulationCounts: async () => ({}),
  estimatePopulation: () => 1,
  populationBracket: () => 'MEDIUM',
}));
vi.mock('./temperature-heatmap', () => ({
  loadTemperatureImage: async () => ({}),
  estimateAverageTemperature: () => 18,
}));

it('shows the shared covered snippet and the saved score after returning', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  query.mockResolvedValue({ result: null, progress: null, date: '2026-12-08', stats: { played: 0, highscore: null } });
  const result = { distanceKm: 20, timeTaken: 10, base: 5000, hintCost: 0, multiplier: 1.5, final: 7500 };
  const entry = { username: 'player', rank: 6, topPercent: 100, score: 7500, timeTaken: 18, isOwn: true };
  leaderboardQuery.mockResolvedValue({
    own: entry, total: 6, unranked: 0,
    top: Array.from({ length: 5 }, (_, i) => ({ ...entry, username: `player${i}`, rank: i + 1, isOwn: false })),
  });
  let releasePreview = () => {};
  waitForPreview.mockImplementation(() => new Promise<void>((resolve) => { releasePreview = resolve; }));
  document.body.innerHTML = '<div id="root"></div>';
  try {
    await act(async () => { await import('./daily-splash'); });
    expect(document.querySelector('.sound-toggle')?.getAttribute('aria-label')).toBe('Mute sounds');
    expect(document.querySelector('[aria-label="Loading daily map"]')).not.toBeNull();
    expect(document.querySelector('.daily-skeleton .Skeleton_block .Skeleton_hatch')).not.toBeNull();
    await act(async () => { releasePreview(); });
    await vi.waitFor(() => expect(document.querySelector('.daily-hints')?.textContent).toContain('20%'));
    expect(document.querySelector('.daily-date')?.textContent).toBe('8th Dec 2026');
    const cards = document.querySelectorAll('.daily-stat');
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).toBe('0locations marked');
    expect(cards[1]?.textContent).toBe('—highscore');
    expect(document.querySelectorAll('.daily-hint')).toHaveLength(8);
    expect(document.querySelectorAll('.daily-preview-image')).toHaveLength(2);
    expect(document.querySelector('[aria-label="Loading daily map"]')).not.toBeNull();
    expect(document.querySelector('.daily-map-skeleton .Skeleton_block .Skeleton_hatch')).not.toBeNull();
    const snippet = document.querySelector<HTMLButtonElement>('.daily-preview-map');
    expect(snippet?.disabled).toBe(true);
    await act(async () => {
      for (const image of document.querySelectorAll('.daily-preview-image')) image.dispatchEvent(new Event('load'));
    });
    expect(document.querySelector('[aria-label="Loading daily map"]')).toBeNull();
    expect(snippet?.disabled).toBe(false);
    let releaseJourney = () => {};
    startJourney.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseJourney = resolve; }));
    await act(async () => { snippet?.click(); });
    expect(startJourney).toHaveBeenCalledOnce();
    expect(snippet?.disabled).toBe(true);
    expect(expand).not.toHaveBeenCalled();
    await act(async () => { releaseJourney(); });
    expect(expand).toHaveBeenCalledWith(expect.any(MouseEvent), 'daily');
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('Locate on map'));
    expect(button?.disabled).toBe(false);
    vi.useFakeTimers();
    startJourney.mockImplementationOnce(() => new Promise<void>(() => {}));
    await act(async () => { button?.click(); });
    expect(expand).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(expand).toHaveBeenCalledTimes(2);
    expect(expand).toHaveBeenLastCalledWith(expect.any(MouseEvent), 'daily');
    vi.useRealTimers();
    const dimensions = { height: 300, contentHeight: 500, contentWidth: 320 };
    let notifyResize = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      disconnect() {}
    });
    const clientHeight = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('daily-splash') ? dimensions.height : 0;
    });
    const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('daily-splash') ? 320 : 0;
    });
    const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('daily-splash-content') ? dimensions.contentWidth : 0;
    });
    const offsetHeight = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('daily-splash-content') ? dimensions.contentHeight : 0;
    });
    query.mockResolvedValue({ result, progress: null, date: '2026-12-08', stats: { played: 4, highscore: 9000 } });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await vi.waitFor(() => expect(document.querySelector('.daily-scorecard')?.textContent).toContain('7,500'));
    expect(document.querySelector('.daily-stats')).toBeNull();
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label')).toBe('Scorecard');
    expect(document.querySelector('.daily-scorecard .score-ranking')?.textContent).toBe('Rank #6');
    expect(document.querySelector('.daily-scorecard .score-ranking .score-number')?.textContent).toBe('6');
    expect([...document.querySelectorAll('.daily-scorecard .score-number')].map((number) => number.textContent))
      .toEqual(['10', '20', '5,000', '1.50', '7,500', '6']);
    expect(document.querySelector('.daily-splash--completed')).not.toBeNull();
    const content = document.querySelector<HTMLElement>('.daily-splash-content');
    expect(content?.style.transform).toBe('scale(0.584)');
    expect(document.querySelector('.daily-preview-map')).toBeNull();
    const scoreTab = document.querySelector<HTMLButtonElement>('[role="tab"][aria-label="Scorecard"]');
    dimensions.contentHeight = 400;
    await act(async () => { scoreTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label')).toBe('Revealed snippet');
    expect(content?.style.transform).toBe('scale(0.73)');
    const snippetTab = document.querySelector<HTMLButtonElement>('[role="tab"][aria-label="Revealed snippet"]');
    await act(async () => { snippetTab?.click(); });
    expect(document.querySelector('.daily-preview-map--revealed')).not.toBeNull();
    expect(document.querySelector('.daily-stats')).toBeNull();
    const leaderboardTab = document.querySelector<HTMLButtonElement>('[role="tab"][aria-label="Leaderboard"]');
    dimensions.contentHeight = 350;
    await act(async () => { leaderboardTab?.click(); });
    expect(parseFloat(content?.style.transform.slice(6) ?? '')).toBeCloseTo(292 / 350);
    dimensions.height = 700;
    dimensions.contentWidth = 400;
    await act(async () => { notifyResize(); });
    expect(content?.style.transform).toBe('scale(0.78)');
    dimensions.contentWidth = 320;
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(content?.style.transform).toBe('scale(1)');
    expect(document.querySelectorAll('.daily-leaderboard tbody tr')).toHaveLength(6);
    expect(document.querySelector('.daily-stats')).toBeNull();
    expect(document.querySelector('.daily-leaderboard-count')?.textContent).toBe('6 players');
    expect([...document.querySelectorAll('.daily-leaderboard th')].map((cell) => cell.textContent)).toEqual(['Rank', 'Player', 'Score', 'Time']);
    expect([...document.querySelectorAll('.daily-leaderboard-you td')].map((cell) => cell.textContent))
      .toEqual(['#6', 'You', '7,500', '00:18']);
    expect(document.querySelectorAll('.daily-leaderboard tbody .score-number')).toHaveLength(18);
    expect([...document.querySelectorAll('button')].some((item) => item.textContent?.includes('Locate on map'))).toBe(false);
    const resultsButton = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('Show results'));
    expect(resultsButton).toBeDefined();
    await act(async () => { resultsButton?.click(); });
    expect(expand).toHaveBeenCalledWith(expect.any(MouseEvent), 'daily-results');
    query.mockResolvedValue({ result, progress: null, date: '2026-12-11', stats: { played: 4, highscore: 9000 } });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await vi.waitFor(() => expect(document.querySelector('.daily-date')?.textContent).toBe('11th Dec 2026'));
    leaderboardQuery.mockResolvedValue({ own: { ...entry, rank: 10, topPercent: 10 }, total: 101, unranked: 0, top: [] });
    await act(async () => { scoreTab?.click(); window.dispatchEvent(new Event('focus')); });
    await vi.waitFor(() => expect(document.querySelector('.daily-scorecard .score-top-tag')?.textContent).toBe('Top 10%'));
    await act(async () => { leaderboardTab?.click(); });
    expect(document.querySelector('.daily-leaderboard-count')?.textContent).toBe('101 players');
    leaderboardQuery.mockResolvedValue({ own: entry, total: 5090, unranked: 2, top: [] });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(document.querySelector('.daily-leaderboard-count')?.textContent).toBe('5,092 players');
    leaderboardQuery.mockResolvedValue({ own: entry, total: 1, unranked: 0, top: [] });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(document.querySelector('.daily-leaderboard-count')?.textContent).toBe('1 player');
    leaderboardQuery.mockRejectedValue(new Error('Unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      expect(document.querySelector('.daily-leaderboard')?.textContent).toContain('Could not load the leaderboard');
      expect(resultsButton?.isConnected).toBe(true);
    } finally {
      log.mockRestore();
      clientHeight.mockRestore();
      clientWidth.mockRestore();
      scrollWidth.mockRestore();
      offsetHeight.mockRestore();
    }
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
