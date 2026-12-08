/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import L from 'leaflet';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => vi.fn());
const usernameQuery = vi.hoisted(() => vi.fn());
const renderSnippet = vi.hoisted(() => vi.fn());
const locations = vi.hoisted(() => ({ next: 0 }));
vi.mock('@devvit/web/client', () => ({
  context: { postData: { seed: 'daily-seed' } },
  exitExpandedMode: vi.fn(),
}));
vi.mock('./trpc', () => ({ trpc: { daily: { results: { query }, resultUsername: { query: usernameQuery } } } }));
vi.mock('./challenge-location', () => ({
  createDailyRandom: () => Math.random,
  createLocationPicker: () => () => locations.next++ === 0 ? [0, 0] : [30, 40],
}));
vi.mock('./country-colors', () => ({
  colorCountries: () => new Map(),
  getCountryCoastline: () => ({ type: 'FeatureCollection', features: [] }),
}));
vi.mock('./world-countries', () => ({ worldCountries: { type: 'FeatureCollection', features: [] } }));
vi.mock('./snippet-renderer', () => ({
  createSnippetRenderer: () => renderSnippet,
  getSnippetCapitalPositions: () => [{ x: 70, y: 49 }],
  snippetWidth: 280,
  snippetHeight: 196,
}));

import { DailyResults } from './daily-results';

const snippet = {
  background: 'data:image/png;base64,YmFja2dyb3VuZA==',
  foregrounds: ['one', 'two', 'three', 'data:image/png;base64,Zm9yZWdyb3VuZA=='],
};

const originalSvgSupport = Object.getOwnPropertyDescriptor(L.Browser, 'svg');
beforeEach(() => { Object.defineProperty(L.Browser, 'svg', { value: true, configurable: true }); });
afterEach(() => {
  if (originalSvgSupport) Object.defineProperty(L.Browser, 'svg', originalSvgSupport);
  vi.restoreAllMocks();
});

it('draws player clusters, the user, and the accepted daily target', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  locations.next = 0;
  query.mockResolvedValue({
    ownUserId: 't2_own', ownGuess: [5, 5],
    guesses: [
      { userId: 't2_a', location: [7, 7] }, { userId: 't2_b', location: [9, 9] },
      { userId: 't2_c', location: [-30, -40] },
    ],
  });
  usernameQuery.mockReset().mockImplementation(async (id: string) => id === 't2_c' ? '<player>' : 'own');
  renderSnippet.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce(snippet);
  const markerSpy = vi.spyOn(L, 'marker');
  const routeSpy = vi.spyOn(L, 'polyline');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    await vi.waitFor(() => expect(container.querySelector('.daily-result-marker--target')).not.toBeNull());
    expect(container.querySelector('.daily-result-cluster .daily-result-cluster-count')?.textContent).toBe('3');
    expect(container.querySelector<HTMLElement>('.daily-result-cluster')?.style.marginTop).toBe('-17px');
    const cluster = markerSpy.mock.results.map((result) => result.value)
      .find((marker) => marker.options.icon?.options.className === 'daily-result-cluster');
    expect(cluster).toBeDefined();
    const points = [5, 7, 9].map((coordinate) => L.CRS.EPSG3857.latLngToPoint(L.latLng(coordinate, coordinate), 2));
    const mean = L.point(points.reduce((sum, point) => sum + point.x, 0) / 3, points.reduce((sum, point) => sum + point.y, 0) / 3);
    const expectedCenter = L.CRS.EPSG3857.pointToLatLng(mean, 2);
    expect(cluster?.getLatLng().lat).toBeCloseTo(expectedCenter.lat);
    expect(cluster?.getLatLng().lng).toBeCloseTo(expectedCenter.lng);
    expect(container.querySelectorAll('.daily-result-marker--other')).toHaveLength(1);
    const own = container.querySelector<HTMLElement>('.daily-result-marker--own');
    const other = container.querySelector<HTMLElement>('.daily-result-marker--other');
    const target = container.querySelector<HTMLElement>('.daily-result-marker--target');
    expect(own?.getAttribute('aria-label')).toBe('Your location');
    expect(target?.getAttribute('title')).toBe('Actual location');
    expect(own?.querySelector('svg.sketch-icon-x')?.getAttribute('stroke')).toBe('#c93b2b');
    expect(other?.querySelector('svg.sketch-icon-x')?.getAttribute('stroke')).toBe('#000');
    expect(other?.querySelectorAll('svg')).toHaveLength(1);
    expect(other?.querySelector('svg')?.getAttribute('width')).toBe('18');
    expect(usernameQuery).not.toHaveBeenCalled();
    other?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector('.leaflet-tooltip')?.textContent).toBe('<player>'));
    expect(container.querySelector('.leaflet-tooltip player')).toBeNull();
    expect(usernameQuery).toHaveBeenCalledWith('t2_c');
    other?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    other?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(usernameQuery).toHaveBeenCalledTimes(1);
    own?.focus();
    await vi.waitFor(() => expect(usernameQuery).toHaveBeenCalledWith('t2_own'));
    await vi.waitFor(() => expect([...container.querySelectorAll('.leaflet-tooltip')].some((tooltip) => tooltip.textContent === 'own')).toBe(true));
    expect(target?.querySelector('svg.sketch-icon-map-pin')).not.toBeNull();
    expect(target?.style.marginTop).toBe('-32px');
    const preview = container.querySelector('[aria-label="Fully scratched daily snippet"]');
    expect(preview?.querySelector('.daily-preview-map--revealed')).not.toBeNull();
    expect([...preview?.querySelectorAll('img') ?? []].map((image) => image.getAttribute('src')))
      .toEqual([snippet.background, snippet.foregrounds[3]]);
    expect(preview?.querySelector<HTMLElement>('.challenge-capital-marker')?.style.left).toBe('25%');
    expect(preview?.querySelector('.daily-preview-x')).not.toBeNull();
    const distance = Math.round(L.latLng(30, 40).distanceTo(L.latLng(5, 5)) / 1000);
    expect(container.querySelector('.daily-results-distance')?.textContent).toBe(`${distance.toLocaleString()} km away`);
    expect(routeSpy).toHaveBeenCalledWith(
      [L.latLng(30, 40), L.latLng(5, 5)],
      expect.objectContaining({ dashArray: '1 9', color: '#c93b2b' })
    );
    expect(container.querySelector('.daily-results-route')?.getAttribute('stroke-dasharray')).toBe('1 9');
    expect(renderSnippet).toHaveBeenCalledTimes(2);
    expect(renderSnippet.mock.calls[1]?.[0]).toMatchObject({ lat: 30, lng: 40 });
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('shows lookup errors and retries on the next hover', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  locations.next = 1;
  query.mockResolvedValue({ ownUserId: 't2_own', ownGuess: null, guesses: [{ userId: 't2_a', location: [0, 0] }] });
  usernameQuery.mockReset().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce('player');
  renderSnippet.mockReset().mockResolvedValue(snippet);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    const marker = container.querySelector<HTMLElement>('.daily-result-marker--other');
    marker?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector('.leaflet-tooltip')?.textContent).toBe('Could not load username'));
    expect(log).toHaveBeenCalled();
    marker?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    marker?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector('.leaflet-tooltip')?.textContent).toBe('player'));
    expect(usernameQuery).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('centers a legible cluster count even when Leaflet styles load last', () => {
  const appCss = readFileSync(join('src', 'client', 'index.css'), 'utf8');
  const leafletCss = readFileSync(join('node_modules', 'leaflet', 'dist', 'leaflet.css'), 'utf8');
  const styles = document.createElement('style');
  const clusterRule = appCss.match(/\.leaflet-container \.daily-result-cluster\.leaflet-marker-icon\s*\{[^}]*\}/);
  const countRule = appCss.match(/\.daily-result-cluster-count\s*\{[^}]*\}/);
  expect(clusterRule).not.toBeNull();
  expect(countRule).not.toBeNull();
  styles.textContent = `${clusterRule?.[0]} ${countRule?.[0]} ${leafletCss}`;
  document.head.append(styles);
  const map = document.createElement('div');
  map.className = 'leaflet-container';
  map.innerHTML = '<div class="leaflet-marker-icon daily-result-cluster"><span class="daily-result-cluster-count">1000</span></div>';
  document.body.append(map);
  try {
    const count = map.querySelector('.daily-result-cluster-count');
    expect(count).not.toBeNull();
    if (!count) throw new Error('Missing cluster count.');
    const computed = getComputedStyle(count);
    expect(computed.position).toBe('absolute');
    expect(computed.left).toBe('50%');
    expect(computed.top).toBe('50%');
    expect(computed.transform).toBe('translate(-50%, -50%)');
    expect(computed.fontSize).toBe('14px');
  } finally {
    styles.remove();
    map.remove();
  }
});

it('does not determine the target when the results query is denied', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  query.mockRejectedValue(new Error('Forbidden'));
  renderSnippet.mockClear();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    expect(container.textContent).toContain('Could not load results');
    expect(renderSnippet).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Fully scratched daily snippet"]')).toBeNull();
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    log.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('keeps the user and answer visible when their locations coincide', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  locations.next = 1;
  query.mockResolvedValue({ ownUserId: 't2_own', ownGuess: [30, 40], guesses: [] });
  renderSnippet.mockReset().mockResolvedValue(snippet);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    const own = container.querySelector<HTMLElement>('.daily-result-marker--own');
    const target = container.querySelector<HTMLElement>('.daily-result-marker--target');
    expect(own?.style.marginLeft).toBe('-26px');
    expect(target?.style.marginLeft).toBe('-4px');
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('gives large cluster counts enough room without changing the count', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  locations.next = 1;
  query.mockResolvedValue({ ownUserId: 't2_own', ownGuess: null, guesses: Array.from({ length: 1000 }, (_, index) => ({ userId: `t2_${index}`, location: [0, 0] })) });
  renderSnippet.mockReset().mockResolvedValue(snippet);
  const routeSpy = vi.spyOn(L, 'polyline');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    const cluster = container.querySelector<HTMLElement>('.daily-result-cluster');
    expect(cluster?.querySelector('.daily-result-cluster-count')?.textContent).toBe('1000');
    expect(cluster?.style.width).toBe('54px');
    expect(cluster?.style.height).toBe('54px');
    expect(cluster?.getAttribute('title')).toBe('1000 player locations');
    expect(container.querySelector('.daily-results-distance')).toBeNull();
    expect(routeSpy).not.toHaveBeenCalled();
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('draws the short route on both sides of the antimeridian', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  locations.next = 1;
  query.mockResolvedValue({ ownUserId: 't2_own', ownGuess: [0, -179], guesses: [] });
  renderSnippet.mockReset().mockResolvedValue(snippet);
  const routeSpy = vi.spyOn(L, 'polyline');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DailyResults />); });
    expect(routeSpy).toHaveBeenCalledWith(
      [[L.latLng(30, 40), L.latLng(0, 181)], [L.latLng(30, -320), L.latLng(0, -179)]],
      expect.objectContaining({ dashArray: '1 9' })
    );
    const distance = Math.round(L.latLng(30, 40).distanceTo(L.latLng(0, -179)) / 1000);
    expect(container.querySelector('.daily-results-distance')?.textContent).toBe(`${distance.toLocaleString()} km away`);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});
