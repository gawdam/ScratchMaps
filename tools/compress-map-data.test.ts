import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { compressMapModule } from './compress-map-data';

describe('map data compression', () => {
  it('round-trips the complete geographic datasets using the browser decoder', () => {
    for (const [file, names] of [
      ['world-countries.ts', ['worldCountries']],
      ['world-water.ts', ['worldLakes', 'worldRivers']],
    ] satisfies [string, string[]][]) {
      const source = readFileSync(resolve('src', 'client', file), 'utf8');
      const compressed = compressMapModule(source, names);
      for (const name of names) {
        const original = source.match(new RegExp(`^export const ${name}: FeatureCollection = (.+);\\r?$`, 'm'))?.[1];
        const encoded = compressed.match(new RegExp(`^export const ${name}: FeatureCollection = JSON.parse\\(__decodeMap\\("([^"]+)"\\)\\);$`, 'm'))?.[1];
        expect(original).toBeDefined();
        expect(encoded).toBeDefined();
        if (!original || !encoded) throw new Error(`Missing map data: ${name}`);
        const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
        expect(strFromU8(gunzipSync(bytes))).toBe(original);
      }
    }
  });

  it('fails the build for missing or invalid expected data', () => {
    expect(() => compressMapModule('', ['worldCountries'])).toThrow('Missing map data exports');
    expect(() => compressMapModule('export const worldCountries: FeatureCollection = {"type":"Other"};', ['worldCountries']))
      .toThrow('Invalid map data export');
  });
});
