import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export const compressMapModule = (source: string, expected: readonly string[]): string => {
  const found: string[] = [];
  const code = source.replace(
    /^export const (\w+): FeatureCollection = (.+);\r?$/gm,
    (_match, name: string, json: string) => {
      if (!expected.includes(name) || found.includes(name)) {
        throw new Error(`Unexpected map data export: ${name}`);
      }
      const value: unknown = JSON.parse(json);
      if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'FeatureCollection') {
        throw new Error(`Invalid map data export: ${name}`);
      }
      found.push(name);
      const compressed = gzipSync(Buffer.from(json, 'utf8'), { level: 9 }).toString('base64');
      return `export const ${name}: FeatureCollection = JSON.parse(__decodeMap("${compressed}"));`;
    }
  );
  if (found.length !== expected.length) {
    throw new Error(`Missing map data exports: ${expected.filter((name) => !found.includes(name)).join(', ')}`);
  }
  return `import { gunzipSync, strFromU8 } from 'fflate';\n` +
    `const __decodeMap = (data: string) => strFromU8(gunzipSync(Uint8Array.from(atob(data), c => c.charCodeAt(0))));\n` + code;
};

export const compressMapData = (): Plugin => {
  const modules = new Map([
    [resolve('src', 'client', 'world-countries.ts'), ['worldCountries']],
    [resolve('src', 'client', 'world-water.ts'), ['worldLakes', 'worldRivers']],
  ]);
  return {
    name: 'compress-map-data',
    apply: 'build',
    enforce: 'pre',
    transform(source, id) {
      const expected = modules.get(resolve(id));
      if (!expected) return;
      return { code: compressMapModule(source, expected), map: null };
    },
  };
};
