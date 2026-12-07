import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

// The app's version: build time (UTC, shown in local time in Profile) + git commit.
function version() {
  const d = new Date().toISOString().slice(0, 16) + 'Z';
  try {
    return `${d} · ${execSync('git rev-parse --short HEAD').toString().trim()}`;
  } catch {
    return d;
  }
}
const VERSION = version();

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  // Polling: Windows file-change events sometimes get dropped when a file is saved twice in quick
  // succession, which left the dev server serving a half-edited file (blank page / crashes).
  server: { host: true, watch: { usePolling: true, interval: 250 } },
  plugins: [
    react(),
    {
      // version.json sits next to the app, so an open app can tell whether a newer one is live.
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) });
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      // Offline: keep posters and TMDB answers on the device, so the app still looks complete
      // without a connection (plane, subway). Your library itself is always stored locally.
      workbox: {
        runtimeCaching: [
          {
            // Posters, backdrops, photos. They never change for a given URL, so the saved copy is used first.
            urlPattern: ({ url }) => url.origin === 'https://image.tmdb.org',
            handler: 'CacheFirst',
            options: {
              cacheName: 'tmdb-images',
              expiration: { maxEntries: 2500, maxAgeSeconds: 90 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              plugins: [
                {
                  // Fetch as a CORS request (TMDB allows it) so the browser can measure the real size.
                  // Images fetched the default way count as several MB each against the storage limit.
                  requestWillFetch: async ({ request }) => new Request(request.url, { mode: 'cors', credentials: 'omit' }),
                },
              ],
            },
          },
          {
            // Season episode lists, cast, people etc.: always ask TMDB first, use the saved answer when offline.
            urlPattern: ({ url }) => url.origin === 'https://api.themoviedb.org',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'tmdb-api',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 600, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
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
