import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

// Copies the app icons from the project root to the build output under fixed names
// (used by the PWA manifest), so the project needs no /public folder.
const ICONS = ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const emitIcons = (): Plugin => ({
  name: 'emit-root-icons',
  generateBundle() {
    for (const f of ICONS) this.emitFile({ type: 'asset', fileName: f, source: readFileSync(f) });
  },
});

export default defineConfig({
  base: './',
  publicDir: false,
  build: { chunkSizeWarningLimit: 1600 },
  plugins: [
    react(),
    emitIcons(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: './',
        name: 'Storybook',
        short_name: 'Storybook',
        description: 'Write novels and stories',
        theme_color: '#1f1b16',
        background_color: '#f6f1e8',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
    }),
  ],
});
