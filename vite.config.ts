import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

// Shown in Profile as the app's version: build date + git commit.
function version() {
  const d = new Date().toISOString().slice(0, 16).replace('T', ' ');
  try {
    return `${d} · ${execSync('git rev-parse --short HEAD').toString().trim()}`;
  } catch {
    return d;
  }
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version()) },
  // Polling: Windows file-change events sometimes get dropped when a file is saved twice in quick
  // succession, which left the dev server serving a half-edited file (blank page / crashes).
  server: { host: true, watch: { usePolling: true, interval: 250 } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Watchlog',
        short_name: 'Watchlog',
        description: 'Track the TV shows and movies you watch',
        theme_color: '#0f1014',
        background_color: '#0f1014',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
