import { gunzipSync } from 'fflate';
import L from 'leaflet';
import countsData from './population-counts-2020.bin.gz?url&inline';

export type PopulationGrid = {
  columns: number;
  rows: number;
  west: number;
  north: number;
  step: number;
  counts: DataView;
};

export const parsePopulationGrid = (bytes: Uint8Array): PopulationGrid => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 32) throw new Error('Population counts are incomplete.');
  const columns = view.getUint32(0, true);
  const rows = view.getUint32(4, true);
  const west = view.getFloat64(8, true);
  const north = view.getFloat64(16, true);
  const step = view.getFloat64(24, true);
  if (!columns || !rows || !Number.isFinite(west) || !Number.isFinite(north)
    || !Number.isFinite(step) || step <= 0 || view.byteLength !== 32 + columns * rows * 2) {
    throw new Error('Population counts have invalid metadata.');
  }
  return { columns, rows, west, north, step, counts: new DataView(bytes.buffer, bytes.byteOffset + 32, bytes.byteLength - 32) };
};

let populationPromise: Promise<PopulationGrid> | undefined;
export const loadPopulationCounts = (): Promise<PopulationGrid> => {
  if (!populationPromise) {
    populationPromise = Promise.resolve().then(() => {
      const encoded = countsData.split(',')[1];
      if (!encoded || !countsData.startsWith('data:') || !countsData.slice(0, countsData.indexOf(',')).endsWith(';base64')) {
        throw new Error('Population counts data is not a base64 data URL.');
      }
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      return parsePopulationGrid(gunzipSync(bytes));
    }).catch((error: unknown) => {
      populationPromise = undefined;
      throw error;
    });
  }
  return populationPromise;
};

export const estimatePopulation = (grid: PopulationGrid, bounds: L.LatLngBounds): number => {
  if (bounds.getWest() < -180 || bounds.getEast() > 180) {
    let total = 0;
    for (let offset = -360; offset <= 360; offset += 360) {
      const west = Math.max(-180, bounds.getWest() + offset);
      const east = Math.min(180, bounds.getEast() + offset);
      if (west < east) {
        total += estimatePopulation(grid, L.latLngBounds([bounds.getSouth(), west], [bounds.getNorth(), east]));
      }
    }
    return total;
  }
  const { columns, rows, west, north, step, counts } = grid;
  const minColumn = Math.max(0, Math.floor((bounds.getWest() - west) / step));
  const maxColumn = Math.min(columns, Math.ceil((bounds.getEast() - west) / step));
  const minRow = Math.max(0, Math.floor((north - bounds.getNorth()) / step));
  const maxRow = Math.min(rows, Math.ceil((north - bounds.getSouth()) / step));
  const sine = (latitude: number) => Math.sin(latitude * Math.PI / 180);
  let total = 0;
  for (let row = minRow; row < maxRow; row += 1) {
    const top = north - row * step;
    const bottom = top - step;
    const upper = Math.min(top, bounds.getNorth());
    const lower = Math.max(bottom, bounds.getSouth());
    const latitudeFraction = (sine(upper) - sine(lower)) / (sine(top) - sine(bottom));
    for (let column = minColumn; column < maxColumn; column += 1) {
      const left = west + column * step;
      const longitudeFraction = Math.max(0, Math.min(left + step, bounds.getEast()) - Math.max(left, bounds.getWest())) / step;
      const count = Math.expm1(counts.getUint16((row * columns + column) * 2, true) / 2048);
      total += count * latitudeFraction * longitudeFraction;
    }
  }
  return total;
};

export type PopulationBracket = 'HIGH' | 'MEDIUM' | 'LOW' | 'ALMOST NONE';

export const classifyPopulationDensity = (density: number): PopulationBracket => {
  if (density >= 100) return 'HIGH';
  if (density >= 10) return 'MEDIUM';
  if (density >= 1) return 'LOW';
  return 'ALMOST NONE';
};

export const populationBracket = (population: number, bounds: L.LatLngBounds, oceanPercent: number): PopulationBracket => {
  const radians = Math.PI / 180;
  const area = 6371.0088 ** 2 * (bounds.getEast() - bounds.getWest()) * radians
    * (Math.sin(bounds.getNorth() * radians) - Math.sin(bounds.getSouth() * radians))
    * Math.max(0, 1 - oceanPercent / 100);
  return classifyPopulationDensity(area > 0 ? population / area : 0);
};
