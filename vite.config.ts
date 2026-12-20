import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

// Copies icon.svg to the build output under a fixed name (used by the PWA manifest),
// so the project needs no /public folder.
const emitIcon = (): Plugin => ({
  name: 'emit-root-icon',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'icon.svg', source: readFileSync('icon.svg') });
  },
});

export default defineConfig({
  base: './',
  publicDir: false,
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    react(),
    emitIcon(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Storybook',
        short_name: 'Storybook',
        description: 'Write novels and stories',
        theme_color: '#1f1b16',
        background_color: '#f6f1e8',
        display: 'standalone',
        start_url: './',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg}'] },
    }),
  ],
});
