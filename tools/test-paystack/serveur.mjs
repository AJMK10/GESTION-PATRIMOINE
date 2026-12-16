/* global URL, URLSearchParams, fetch, AbortSignal, console */
/**
 * Page autonome d'essai Paystack, sans lien avec l'application SIGP (ni connexion, ni base, ni Docker).
 *   node tools/test-paystack/serveur.mjs   →   http://localhost:4242
 * Clé lue dans apps/api/.env (PAYSTACK_SECRET_KEY) à chaque requête ; seule une clé sk_test_ est acceptée.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const PORT = 4242;
const ORIGINE = `http://localhost:${PORT}`;
const FICHIER_ENV = new URL('../../apps/api/.env', import.meta.url);

function lireCle() {
  let contenu = '';
  try {
    contenu = readFileSync(FICHIER_ENV, 'utf8');
  } catch {
    // Fichier absent : traité comme une clé vide.
  }
  const ligne = /^[ \t]*PAYSTACK_SECRET_KEY[ \t]*=(.*)$/m.exec(contenu);
  const cle = (ligne?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
  if (!cle)
    return { erreur: 'Clé absente : renseignez PAYSTACK_SECRET_KEY dans apps/api/.env, puis enregistrez.' };
  if (!cle.startsWith('sk_test_')) {
    return { erreur: 'Clé refusée : utilisez la clé secrète de TEST, qui commence par sk_test_.' };
  }
  return { cle };
}

async function paystack(chemin, corps) {
  const { cle, erreur } = lireCle();
  if (!cle) throw new Error(erreur);
  let reponse;
  let contenu;
  try {
    reponse = await fetch(`https://api.paystack.co${chemin}`, {
      method: corps ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${cle}`, 'content-type': 'application/json' },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    contenu = await reponse.json();
  } catch {
    throw new Error('Paystack est injoignable. Vérifiez votre connexion Internet.');
  }
  if (!reponse.ok || !contenu.status) {
    throw new Error(`Réponse de Paystack : ${contenu.message ?? reponse.status}`);
  }
  return contenu.data;
}

const echapper = (v) => String(v ?? '—').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page({ erreur = '', resultat = '', historique = '', email = '', montant = '500' } = {}) {
  const message = erreur || lireCle().erreur || '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Test de paiement Paystack</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#eef2f7;color:#0b1f3a;font-family:system-ui,sans-serif}
main{background:#fff;border-radius:16px;box-shadow:0 16px 40px rgba(11,31,58,.12);padding:32px;width:min(960px,100%)}
h1{font-size:24px;margin:0 0 4px}p{margin:0 0 20px;color:#52637a}
form{max-width:460px}label{display:block;font-weight:600;margin-bottom:16px}
input{display:block;width:100%;margin-top:6px;padding:12px;border:1px solid #b8c4d3;border-radius:8px;font:inherit}
button{width:100%;padding:14px;border:0;border-radius:8px;background:#0b1f3a;color:#fff;font:inherit;font-weight:700;cursor:pointer}
:focus-visible{outline:3px solid #5b9bd5;outline-offset:2px}
.avis{padding:12px 14px;border-radius:8px;margin-bottom:20px;font-weight:600;overflow-wrap:anywhere}
.succes{background:#dcfce7;color:#14532d}.echec{background:#fee2e2;color:#7f1d1d}.attente{background:#fef3c7;color:#78350f}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:0 0 24px}dt{color:#52637a}dd{margin:0;text-align:right;overflow-wrap:anywhere}
h2{font-size:18px;margin:36px 0 12px}a{color:#1d4f91;font-weight:600}
.defile{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:10px 8px;text-align:left;border-bottom:1px solid #dde4ec;white-space:nowrap}th{color:#52637a}
.montant{text-align:right;font-variant-numeric:tabular-nums}
</style></head><body><main>
<h1>Test de paiement Paystack</h1><p>Mode test : aucun argent réel n’est débité.</p>
${message ? `<div class="avis echec" role="alert">${echapper(message)}</div>` : ''}
${resultat}
<form method="post" action="/payer">
<label>E-mail du payeur<input type="email" name="email" required value="${echapper(email)}"></label>
<label>Montant (FCFA)<input type="number" name="montant" required min="100" max="1000000" step="1" value="${echapper(montant)}"></label>
<button type="submit">Payer avec Paystack</button>
</form>
${historique}</main></body></html>`;
}

const STATUTS = {
  success: ['succes', 'Paiement réussi'],
  failed: ['echec', 'Paiement refusé'],
  abandoned: ['attente', 'Paiement non terminé'],
};

const REFERENCE = /^TEST-[0-9A-F]{16}$/;
const lireStatut = (t) => STATUTS[t.status] ?? ['attente', `En cours (${t.status})`];
const lireMontant = (t) => `${new Intl.NumberFormat('fr-FR').format(t.amount / 100)} ${t.currency}`;
const lireDate = (v) =>
  v ? new Date(v).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : null;
const MOYENS = { card: 'Carte', mobile_money: 'Mobile Money', bank_transfer: 'Virement' };
const lireMoyen = (t) => MOYENS[t.channel] ?? t.channel;

/** Historique lu chez Paystack : rien n'est stocké localement. Seuls les essais de cette page sont listés. */
async function historique() {
  if (lireCle().erreur) return '';
  let transactions;
  try {
    transactions = await paystack('/transaction?perPage=50');
  } catch (erreur) {
    return `<h2>Historique des paiements</h2><div class="avis echec">${echapper(erreur.message)}</div>`;
  }
  const lignes = transactions
    .filter((t) => REFERENCE.test(t.reference))
    .map((t) => {
      // Tant que rien n'est payé, Paystack annonce « card » par défaut : ce n'est pas le choix du payeur.
      const paye = t.status === 'success';
      return `<tr><td>${echapper(lireDate(t.created_at))}</td><td>${echapper(t.customer?.email)}</td>
<td class="montant">${echapper(lireMontant(t))}</td><td>${echapper(paye ? lireMoyen(t) : null)}</td>
<td>${echapper(lireStatut(t)[1])}</td><td>${paye ? `<a href="/facture/${t.reference}" target="_blank">Voir la facture</a>` : '—'}</td></tr>`;
    });
  return `<h2>Historique des paiements</h2>${
    lignes.length
      ? `<div class="defile"><table><thead><tr><th>Date</th><th>Payeur</th><th class="montant">Montant</th><th>Moyen</th><th>Statut</th><th>Facture</th></tr></thead><tbody>${lignes.join('')}</tbody></table></div>`
      : '<p>Aucun paiement de test pour le moment.</p>'
  }`;
}

/** Facture de démonstration, délivrée seulement si Paystack confirme le paiement. */
async function facture(reference) {
  const t = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (t.status !== 'success') throw new Error('Pas de facture : ce paiement n’a pas abouti.');
  const numero = `FACT-${reference}`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${numero}</title><style>
body{margin:0;padding:24px;background:#eef2f7;color:#0b1f3a;font-family:system-ui,sans-serif}
main{background:#fff;max-width:720px;margin:auto;padding:40px}
.test{border:2px solid #b91c1c;color:#b91c1c;padding:10px;text-align:center;font-weight:700;margin-bottom:28px}
h1{margin:0 0 4px}p{margin:4px 0}table{width:100%;border-collapse:collapse;margin:28px 0}
th,td{padding:12px 8px;border-bottom:1px solid #cfd8e3;text-align:left}th:last-child,td:last-child{text-align:right}
tfoot td{font-weight:700;font-size:18px}small{overflow-wrap:anywhere}
button{padding:12px 20px;border:0;border-radius:8px;background:#0b1f3a;color:#fff;font:inherit;cursor:pointer}
@media print{body{background:#fff;padding:0}button{display:none}}
</style></head><body><main>
<div class="test">FACTURE DE TEST, SANS VALEUR COMPTABLE</div>
<h1>Facture</h1><p><small>N° ${numero}</small></p>
<p>Date : ${echapper(lireDate(t.paid_at))}</p><p>Client : ${echapper(t.customer?.email)}</p>
<table><thead><tr><th>Désignation</th><th>Montant</th></tr></thead>
<tbody><tr><td>Paiement de test Paystack</td><td>${echapper(lireMontant(t))}</td></tr></tbody>
<tfoot><tr><td>Total payé</td><td>${echapper(lireMontant(t))}</td></tr></tfoot></table>
<p>Réglé par : ${echapper(lireMoyen(t))}</p><p><small>Référence Paystack : ${reference}</small></p><br>
<button type="button" onclick="print()">Imprimer ou enregistrer en PDF</button>
</main></body></html>`;
}

/** Le retour du navigateur ne prouve rien : le statut affiché est relu chez Paystack. */
async function resultat(reference) {
  const t = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  const [classe, libelle] = lireStatut(t);
  const lignes = [
    ['Montant', lireMontant(t)],
    ['Moyen utilisé', t.status === 'success' ? lireMoyen(t) : null],
    ['Réponse de Paystack', t.gateway_response],
    ['Référence', reference],
  ];
  return `<div class="avis ${classe}" role="status">${echapper(libelle)}</div>
<dl>${lignes.map(([l, v]) => `<dt>${l}</dt><dd>${echapper(v)}</dd>`).join('')}</dl>`;
}

async function lireFormulaire(requete) {
  let corps = '';
  for await (const morceau of requete) {
    corps += morceau;
    if (corps.length > 10_000) throw new Error('Formulaire trop volumineux.');
  }
  return new URLSearchParams(corps);
}

createServer(async (requete, reponse) => {
  const url = new URL(requete.url, ORIGINE);
  const afficher = (contenu, statut = 200) => {
    reponse.writeHead(statut, { 'content-type': 'text/html; charset=utf-8' });
    reponse.end(contenu);
  };
  let email = '';
  let montant = '500';
  try {
    if (requete.method === 'GET' && url.pathname === '/') {
      return afficher(page({ historique: await historique() }));
    }
    if (requete.method === 'GET' && url.pathname === '/retour') {
      const reference = url.searchParams.get('reference') ?? '';
      if (!REFERENCE.test(reference)) throw new Error('Référence de paiement invalide.');
      return afficher(page({ resultat: await resultat(reference), historique: await historique() }));
    }
    if (requete.method === 'GET' && url.pathname.startsWith('/facture/')) {
      const reference = url.pathname.slice('/facture/'.length);
      if (!REFERENCE.test(reference)) throw new Error('Référence de paiement invalide.');
      return afficher(await facture(reference));
    }
    if (requete.method === 'POST' && url.pathname === '/payer') {
      const champs = await lireFormulaire(requete);
      email = (champs.get('email') ?? '').trim();
      montant = champs.get('montant') ?? '';
      const francs = Number(montant);
      if (!email.includes('@')) throw new Error('Adresse e-mail invalide.');
      if (!Number.isInteger(francs) || francs < 100 || francs > 1_000_000) {
        throw new Error('Montant : nombre entier entre 100 et 1 000 000 FCFA.');
      }
      const reference = `TEST-${randomBytes(8).toString('hex').toUpperCase()}`;
      const transaction = await paystack('/transaction/initialize', {
        email,
        // Paystack exige un montant × 100, y compris en XOF qui n'a pourtant pas de centimes.
        amount: francs * 100,
        currency: 'XOF',
        reference,
        callback_url: `${ORIGINE}/retour`,
        metadata: { cancel_action: `${ORIGINE}/retour?reference=${reference}` },
      });
      reponse.writeHead(303, { location: transaction.authorization_url });
      return reponse.end();
    }
    afficher(page({ erreur: 'Page introuvable.' }), 404);
  } catch (erreur) {
    afficher(page({ erreur: erreur.message, email, montant }), 400);
  }
}).listen(PORT, 'localhost', () => console.log(`Page de test Paystack : ${ORIGINE}`));
