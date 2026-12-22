import { readFileSync } from 'node:fs';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Journal des mises en ligne (partagé avec l'application mobile) : sa première entrée est la
// version de cette construction, publiée aussi dans /version.json pour que les onglets encore
// ouverts sur l'ancienne version apprennent qu'une mise à jour existe (et si elle est obligatoire).
const nouveautes = readFileSync(new URL('../../packages/contracts/nouveautes.json', import.meta.url), 'utf8');
const versionCourante = (JSON.parse(nouveautes) as { versions: Array<{ version: string }> }).versions[0]!
  .version;

function journalDesVersions(): Plugin {
  return {
    name: 'sigp-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: nouveautes });
    },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(readFileSync(new URL('../../packages/contracts/nouveautes.json', import.meta.url)));
      });
    },
  };
}

export default defineConfig({
  define: { __SIGP_VERSION__: JSON.stringify(versionCourante) },
  plugins: [
    react(),
    journalDesVersions(),
    // Copie de l'interface gardée par le navigateur : le client reste sur sa version tant qu'il
    // n'a pas cliqué « Mettre à jour » (registerType « prompt »).
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      workbox: {
        navigateFallback: '/index.html',
        // Connexion, API et paiements ne passent jamais par la copie locale.
        navigateFallbackDenylist: [/^\/api\//, /^\/auth\//, /^\/sante/, /^\/version\.json/],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          { urlPattern: ({ url }) => url.pathname.startsWith('/api/'), handler: 'NetworkOnly' },
          { urlPattern: ({ url }) => url.pathname.startsWith('/auth/'), handler: 'NetworkOnly' },
          { urlPattern: ({ url }) => url.pathname === '/version.json', handler: 'NetworkOnly' },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5173,
    // Tunnel HTTPS local (cloudflared trycloudflare.com) pour tester les retours de paiement
    // Jèko, qui exigent une URL d'application joignable en HTTPS — jamais utilisé en production.
    allowedHosts: ['.trycloudflare.com'],
    // Même origine que le cookie de session du BFF (SameSite=Lax) : le navigateur ne parle qu'à Vite.
    proxy: {
      '/api': 'http://localhost:3300',
      '/auth': 'http://localhost:3300',
      '/sante': 'http://localhost:3300',
    },
  },
});
