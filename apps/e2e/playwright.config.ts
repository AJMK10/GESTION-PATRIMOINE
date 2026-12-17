import { defineConfig } from '@playwright/test';

/**
 * Parcours de démonstration SIGP, pensés pour être REGARDÉS :
 *  - navigateur visible (headless: false), fenêtre maximisée ;
 *  - chaque action ralentie (SIGP_LENTEUR ms, 250 par défaut) ;
 *  - frappe caractère par caractère (voir parcours/outils.ts) ;
 *  - vidéo + trace conservées dans test-results/ pour revoir un parcours.
 *
 * Prérequis : pile lancée (docker compose, API :3300, web :5173) — voir docs/DEMO.md.
 * Lancer une partie : npx playwright test parcours/01-connexion.spec.ts
 */
const lenteur = Number(process.env['SIGP_LENTEUR'] ?? 250);
const adresseWeb = process.env['SIGP_WEB'] ?? 'http://localhost:5173';
const sansFenetre = process.env['SIGP_HEADLESS'] === 'true';

export default defineConfig({
  testDir: './parcours',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60 * 1000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: adresseWeb,
    // Les parcours visitent toutes les fonctions : affichage détaillé. L’affichage simple a son parcours (10).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(adresseWeb).origin,
          localStorage: [{ name: 'sigp.affichage.detaille', value: '1' }],
        },
      ],
    },
    headless: sansFenetre,
    // Fenêtre maximisée à l'écran ; taille fixe pour les répétitions sans affichage.
    viewport: sansFenetre ? { width: 1440, height: 900 } : null,
    launchOptions: { slowMo: lenteur, args: ['--start-maximized'] },
    video: 'on',
    trace: 'on',
    screenshot: 'on',
    locale: 'fr-FR',
    timezoneId: 'Africa/Abidjan',
  },
});
