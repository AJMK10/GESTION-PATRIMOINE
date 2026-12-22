import { readFileSync } from 'node:fs';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Journal des mises en ligne, partagé avec l'application web (voir apps/web/vite.config.ts).
const nouveautes = readFileSync(new URL('../../packages/contracts/nouveautes.json', import.meta.url), 'utf8');
const versionCourante = (JSON.parse(nouveautes) as { versions: Array<{ version: string }> }).versions[0]!
  .version;

function journalDesVersions(): Plugin {
  return {
    name: 'sigp-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: nouveautes });
    },
  };
}

export default defineConfig({
  define: { __SIGP_VERSION__: JSON.stringify(versionCourante) },
  plugins: [
    react(),
    journalDesVersions(),
    VitePWA({
      // La personne choisit le moment de la mise à jour (bandeau « Mettre à jour maintenant »).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: [
        'icons/favicon.svg',
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
      ],
      manifest: {
        id: '/?source=pwa',
        name: 'SIGP Inventaire terrain',
        short_name: 'SIGP Inventaire',
        description:
          'Application mobile d’inventaire patrimonial : scan QR / code-barres, mode hors-ligne et synchronisation des constats.',
        lang: 'fr',
        dir: 'ltr',
        start_url: '/?source=pwa',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'portrait-primary',
        background_color: '#0b1f3a',
        theme_color: '#0b1f3a',
        categories: ['business', 'productivity', 'utilities'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Scanner',
            short_name: 'Scanner',
            description: 'Ouvrir le scan d’étiquettes',
            url: '/?vue=scan',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/realms\//, /^\/version\.json/],
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest}'],
        runtimeCaching: [
          { urlPattern: ({ url }) => url.pathname === '/version.json', handler: 'NetworkOnly' },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
            method: 'POST',
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/realms/'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'sigp-images',
              expiration: { maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
        navigateFallback: 'index.html',
      },
    }),
  ],
  server: {
    port: 5175,
    host: true,
    proxy: {
      '/api': 'http://localhost:3300',
      '/auth': 'http://localhost:3300',
      '/sante': 'http://localhost:3300',
      '/realms': 'http://localhost:8080',
    },
  },
  preview: {
    port: 4174,
    host: true,
  },
});
