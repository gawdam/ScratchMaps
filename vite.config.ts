import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';
import { compressMapData } from './tools/compress-map-data';

export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    compressMapData(),
    devvit({
      client: { build: { sourcemap: false } },
      server: { build: { sourcemap: false } },
    }),
  ],
});
