import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { classifyPopulationDensity, estimatePopulation, loadPopulationCounts, parsePopulationGrid, populationBracket } from './population-count';

const makeGrid = () => {
  const bytes = new Uint8Array(32 + 4 * 2);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 2, true);
  view.setUint32(4, 2, true);
  view.setFloat64(8, 0, true);
  view.setFloat64(16, 20, true);
  view.setFloat64(24, 10, true);
  [100, 200, 300, 400].forEach((value, index) => view.setUint16(32 + index * 2, Math.round(Math.log1p(value) * 2048), true));
  return parsePopulationGrid(bytes);
};

describe('snippet population', () => {
  it('loads the bundled population grid without requesting a binary asset', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    try {
      const grid = await loadPopulationCounts();
      expect(grid.columns).toBeGreaterThan(0);
      expect(estimatePopulation(grid, L.latLngBounds([51, -1], [52, 1]))).toBeGreaterThan(1_000_000);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });

  it('sums the footprint and weights partial grid cells by geographic area', () => {
    const grid = makeGrid();
    expect(estimatePopulation(grid, L.latLngBounds([0, 0], [20, 20]))).toBeCloseTo(1000, 0);
    expect(estimatePopulation(grid, L.latLngBounds([10, 5], [20, 15]))).toBeCloseTo(150, 0);
    const latitudeFraction = Math.sin(5 * Math.PI / 180) / Math.sin(10 * Math.PI / 180);
    expect(estimatePopulation(grid, L.latLngBounds([0, 0], [5, 10]))).toBeCloseTo(300 * latitudeFraction, 0);
    expect(estimatePopulation(grid, L.latLngBounds([-10, -10], [0, 0]))).toBe(0);
  });

  it('classifies density at each bracket boundary using land area', () => {
    expect([0, 0.99, 1, 9.99, 10, 99.99, 100].map(classifyPopulationDensity))
      .toEqual(['ALMOST NONE', 'ALMOST NONE', 'LOW', 'LOW', 'MEDIUM', 'MEDIUM', 'HIGH']);
    const bounds = L.latLngBounds([0, 0], [1, 1]);
    expect(populationBracket(100_000, bounds, 0)).toBe('LOW');
    expect(populationBracket(100_000, bounds, 50)).toBe('MEDIUM');
    expect(populationBracket(0, bounds, 100)).toBe('ALMOST NONE');
  });

  it('includes population on both sides of the date line', () => {
    const grid = makeGrid();
    const shifted = { ...grid, west: -180 };
    expect(estimatePopulation(shifted, L.latLngBounds([0, 170], [20, 190])))
      .toBeCloseTo(estimatePopulation(shifted, L.latLngBounds([0, -180], [20, -170])), 5);
  });

  it('rejects truncated data', () => {
    expect(() => parsePopulationGrid(new Uint8Array(12))).toThrow('incomplete');
    expect(() => parsePopulationGrid(new Uint8Array(32))).toThrow('invalid');
  });
});
