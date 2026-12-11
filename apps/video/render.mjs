// Pilote Chromium (Playwright) pour exécuter le rendu Canvas + WebCodecs de render.html,
// puis récupère le MP4 produit en mémoire dans la page et l'écrit sur disque.
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const DOSSIER_OUT = path.join(ICI, 'out');
mkdirSync(DOSSIER_OUT, { recursive: true });

// Un serveur statique local : chargées via file://, les images d'un autre répertoire
// "tainted" le canvas et bloquent la construction de VideoFrame. Même origine = pas de problème.
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.mp4': 'video/mp4' };
const serveur = http.createServer((req, res) => {
  const chemin = path.join(ICI, decodeURIComponent(req.url.split('?')[0]));
  if (!chemin.startsWith(ICI) || !existsSync(chemin)) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(chemin);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(readFileSync(chemin));
});
await new Promise((resolve) => serveur.listen(0, '127.0.0.1', resolve));
const port = serveur.address().port;

const navigateur = await chromium.launch();
const page = await navigateur.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (msg) => console.log('[page]', msg.text()));
page.on('pageerror', (err) => console.error('[page error]', err));

await page.goto(`http://127.0.0.1:${port}/render.html`);
await page.addScriptTag({ path: path.join(ICI, 'node_modules/mp4-muxer/build/mp4-muxer.js') });

console.log('Rendu en cours (peut prendre plusieurs minutes)...');
const minuteur = setInterval(async () => {
  try {
    const p = await page.evaluate(() => window.__progress);
    if (p) console.log(p);
  } catch { /* page pas encore prête */ }
}, 5000);

await page.evaluate('window.__lancerRendu()');
await page.waitForFunction('window.__termine === true', null, { timeout: 20 * 60 * 1000 });
clearInterval(minuteur);

const base64 = await page.evaluate(() => {
  const buf = window.__resultatMp4;
  let binaire = '';
  const octets = new Uint8Array(buf);
  const taillePas = 0x8000;
  for (let i = 0; i < octets.length; i += taillePas) {
    binaire += String.fromCharCode(...octets.subarray(i, i + taillePas));
  }
  return btoa(binaire);
});

const cible = path.join(DOSSIER_OUT, 'sigp-promo.mp4');
writeFileSync(cible, Buffer.from(base64, 'base64'));
console.log('Vidéo écrite :', cible);

await navigateur.close();
serveur.close();
