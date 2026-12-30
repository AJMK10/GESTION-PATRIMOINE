/**
 * Impression de la liste des biens, pour toute personne qui voit la page Biens. On ne lit que
 * la liste habituelle (/biens) : chacun imprime exactement ce qu'il a le droit de voir à l'écran,
 * page après page, puis le navigateur imprime (papier ou « Enregistrer en PDF »).
 */
import type { BienResume, PageBienResume } from '@sigp/contracts';
import { useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { LIBELLES_STATUT_BIEN, libelleStatutBien } from './cycle-de-vie.js';
import { ApercuDocument } from './document-imprimable.js';
import { Modal } from './modal.js';

type Choix = 'tous' | 'actifs' | 'recherche';
type Classement = 'code' | 'lieu' | 'categorie' | 'responsable';

const TAILLE_PAGE = 200;
const MAXIMUM = 20000;

const CLASSEMENTS: Record<Classement, string> = {
  code: 'Par code',
  lieu: 'Par lieu',
  categorie: 'Par catégorie',
  responsable: 'Par responsable',
};

const echapper = (t: string | null | undefined): string =>
  (t ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const nombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

function montant(v: string | undefined): string {
  if (v === undefined || v === null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? nombre.format(n) : v;
}

function dateFr(iso: string | undefined): string {
  if (!iso) return '';
  const [a, m, j] = iso.slice(0, 10).split('-');
  return a && m && j ? `${j}/${m}/${a}` : iso;
}

const cle = (b: BienResume, c: Classement): string =>
  c === 'lieu'
    ? (b.localisation?.libelle ?? '')
    : c === 'categorie'
      ? (b.categorie?.libelle ?? '')
      : c === 'responsable'
        ? (b.detenteur?.libelle ?? '')
        : '';

const VIDE: Record<Classement, string> = {
  code: '',
  lieu: 'Sans lieu',
  categorie: 'Sans catégorie',
  responsable: 'Sans responsable',
};

/** Le document HTML imprimable (aucun script, styles d'impression A4 paysage). */
export function documentListeBiens({
  biens,
  organisation,
  classement,
  colonneCoche,
  precision,
  tronque,
  logo = null,
}: {
  biens: BienResume[];
  organisation: string;
  classement: Classement;
  colonneCoche: boolean;
  precision: string;
  tronque: boolean;
  /** Logo de l'organisation (image « data: » PNG ou JPEG), en tête de la liste. */
  logo?: string | null;
}): string {
  const logoSur = logo && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo) ? logo : null;
  const avecValeur = biens.some((b) => b.valeurOrigine !== undefined && b.valeurOrigine !== null);
  const devises = new Set(biens.map((b) => b.devise).filter(Boolean));
  const devise = devises.size > 1 ? 'plusieurs' : ([...devises][0] ?? '');
  // Sans devise précisée, les montants SIGP sont en francs CFA (UEMOA / CEMAC).
  const unite = !devise || devise === 'XOF' || devise === 'XAF' ? 'FCFA' : devise;
  const enteteValeur = devise === 'plusieurs' ? 'Valeur d’origine' : `Valeur d’origine (${unite})`;
  const tries = [...biens].sort((a, b) => {
    const k = cle(a, classement).localeCompare(cle(b, classement), 'fr');
    return k !== 0 ? k : a.codeBien.localeCompare(b.codeBien, 'fr', { numeric: true });
  });
  const colonnes = [
    'N°',
    'Code',
    'Désignation',
    'Catégorie',
    'Lieu',
    'Responsable',
    'Acquis le',
    ...(avecValeur ? [enteteValeur] : []),
    'Situation',
    ...(colonneCoche ? ['Vu'] : []),
  ];
  const nbColonnes = colonnes.length;
  let groupe: string | null = null;
  const lignes: string[] = [];
  tries.forEach((b, i) => {
    if (classement !== 'code') {
      const g = cle(b, classement) || VIDE[classement];
      if (g !== groupe) {
        groupe = g;
        const combien = tries.filter((x) => (cle(x, classement) || VIDE[classement]) === g).length;
        lignes.push(
          `<tr class="groupe"><td colspan="${nbColonnes}">${echapper(g)} <span>· ${combien} bien${combien > 1 ? 's' : ''}</span></td></tr>`,
        );
      }
    }
    lignes.push(
      `<tr>
        <td class="num">${i + 1}</td>
        <td class="code">${echapper(b.codeBien)}</td>
        <td>${echapper(b.libelle)}${b.numeroSerie ? `<small>N° série ${echapper(b.numeroSerie)}</small>` : ''}</td>
        <td>${echapper(b.categorie?.libelle)}</td>
        <td>${echapper(b.localisation?.libelle)}</td>
        <td>${echapper(b.detenteur?.libelle)}</td>
        <td class="date">${dateFr(b.dateAcquisition)}</td>
        ${avecValeur ? `<td class="montant">${montant(b.valeurOrigine)}</td>` : ''}
        <td>${echapper(libelleStatutBien(b.statut))}</td>
        ${colonneCoche ? '<td class="coche"><span></span></td>' : ''}
      </tr>`,
    );
  });
  // Un total n'a de sens que dans une seule devise.
  const total =
    avecValeur && devise !== 'plusieurs'
      ? biens.reduce((somme, b) => somme + (Number(b.valeurOrigine) || 0), 0)
      : null;
  const maintenant = new Date();
  const imprimeLe = `${maintenant.toLocaleDateString('fr-FR')} à ${maintenant.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>Liste des biens — ${echapper(organisation)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 10mm 14mm; @bottom-right { content: "Page " counter(page) " / " counter(pages); font: 8pt Arial, sans-serif; color: #64748b; } @bottom-left { content: "${organisation.replace(/["\\<>\r\n]/g, '')} · Liste des biens · SIGP"; font: 8pt Arial, sans-serif; color: #64748b; } }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font: 9pt/1.35 Arial, Helvetica, sans-serif; color: #0f172a; }
  @media print { body { padding: 0; } }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 8px; margin-bottom: 10px; border-bottom: 2px solid #1d4ed8; }
  h1 { margin: 0; font-size: 16pt; color: #0b1f3a; }
  header p { margin: 2px 0 0; color: #475569; }
  .identite { display: flex; align-items: center; gap: 14px; }
  .identite img { max-height: 16mm; max-width: 50mm; object-fit: contain; }
  .resume { text-align: right; }
  .resume strong { display: block; font-size: 13pt; color: #1d4ed8; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { padding: 5px 6px; background: #eef2f7; color: #334155; font-size: 8pt; text-align: left; text-transform: uppercase; letter-spacing: .03em; border-bottom: 1px solid #cbd5e1; }
  td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr { break-inside: avoid; }
  tbody tr:nth-child(even) td { background: #fafbfd; }
  td small { display: block; color: #64748b; font-size: 7.5pt; }
  .num { color: #94a3b8; width: 30px; }
  .code { font-family: "Courier New", monospace; font-weight: bold; white-space: nowrap; }
  .date { white-space: nowrap; }
  .montant { text-align: right; white-space: nowrap; }
  th.montant { text-align: right; }
  .coche { width: 32px; text-align: center; }
  .coche span { display: inline-block; width: 11px; height: 11px; border: 1px solid #475569; border-radius: 2px; }
  tr.groupe td { padding-top: 10px; background: #fff !important; border-bottom: 1.5px solid #1d4ed8; font-weight: bold; font-size: 10pt; color: #1d4ed8; break-after: avoid; }
  tr.groupe span { font-weight: normal; color: #64748b; font-size: 8.5pt; }
  tfoot td { padding-top: 8px; border: 0; font-weight: bold; }
  .avertissement { margin: 0 0 8px; padding: 6px 8px; background: #fff7ed; color: #9a3412; border-radius: 4px; }
  .signatures { display: flex; gap: 40px; margin-top: 24px; break-inside: avoid; }
  .signatures div { flex: 1; padding-top: 28px; border-top: 1px solid #94a3b8; color: #475569; font-size: 8pt; }
</style></head>
<body>
<header>
  <div class="identite">
    ${logoSur ? `<img src="${logoSur}" alt="">` : ''}
    <div>
      <h1>Liste des biens</h1>
      <p><strong>${echapper(organisation)}</strong> · ${echapper(precision)}</p>
      <p>Imprimée le ${imprimeLe} · ${echapper(CLASSEMENTS[classement].toLowerCase())}</p>
    </div>
  </div>
  <div class="resume"><strong>${nombre.format(biens.length)}</strong> bien${biens.length > 1 ? 's' : ''}${total !== null ? `<br>${nombre.format(total)}${unite ? ` ${unite}` : ''} au total (valeur d’origine)` : ''}</div>
</header>
${tronque ? `<p class="avertissement">Seuls les ${nombre.format(MAXIMUM)} premiers biens sont imprimés. Pour la liste complète, utilisez l’export Excel.</p>` : ''}
<table>
  <thead><tr>${colonnes.map((c) => `<th${c === enteteValeur ? ' class="montant"' : ''}>${c}</th>`).join('')}</tr></thead>
  <tbody>${lignes.join('')}</tbody>
</table>
${colonneCoche ? '<div class="signatures"><div>Vérifié par (nom et signature)</div><div>Date de la vérification</div><div>Visa du responsable</div></div>' : ''}
</body></html>`;
}

const STATUTS_ACTIFS = Object.keys(LIBELLES_STATUT_BIEN).filter((s) => s !== 'SORTI');

export function ImprimerListeBiens({
  entiteId,
  organisation,
  ouvert,
  onFermer,
  recherche,
}: {
  entiteId: string;
  organisation: string;
  ouvert: boolean;
  onFermer: () => void;
  /** Filtres de la liste à l'écran, s'il y en a. */
  recherche: { q: string; statut: string; sansDetenteur: boolean };
}) {
  const filtree = Boolean(recherche.q.trim() || recherche.statut || recherche.sansDetenteur);
  const [choix, setChoix] = useState<Choix>('tous');
  const [classement, setClassement] = useState<Classement>('code');
  const [colonneCoche, setColonneCoche] = useState(false);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);

  const fermer = () => {
    setHtml(null);
    setErreur(null);
    onFermer();
  };

  async function preparer() {
    setErreur(null);
    setHtml(null);
    const biens: BienResume[] = [];
    let tronque = false;
    try {
      for (let page = 1; ; page++) {
        const params = new URLSearchParams({ page: String(page), taille: String(TAILLE_PAGE) });
        if (choix === 'actifs') STATUTS_ACTIFS.forEach((s) => params.append('statut', s));
        if (choix === 'recherche') {
          if (recherche.q.trim()) params.set('q', recherche.q.trim());
          if (recherche.statut) params.append('statut', recherche.statut);
          if (recherche.sansDetenteur) params.set('sansDetenteur', 'true');
        }
        setEnCours(biens.length ? `Préparation… ${nombre.format(biens.length)} biens` : 'Préparation…');
        const data = await appeler<PageBienResume>(`/api/v1/biens?${params}`, { entiteId });
        const lot = data.donnees ?? [];
        biens.push(...lot);
        const total = data.total ?? 0;
        if (biens.length >= MAXIMUM) {
          tronque = total > biens.length || lot.length === TAILLE_PAGE;
          biens.length = Math.min(biens.length, MAXIMUM);
          break;
        }
        if (lot.length < TAILLE_PAGE || (total && biens.length >= total)) break;
      }
      if (!biens.length) {
        setErreur('Aucun bien à imprimer avec ce choix.');
        return;
      }
      const precision =
        choix === 'tous'
          ? 'Tous les biens, y compris ceux sortis de l’actif'
          : choix === 'actifs'
            ? 'Biens présents (hors biens sortis)'
            : [
                'Selon la recherche',
                recherche.q.trim() && `« ${recherche.q.trim()} »`,
                recherche.statut && libelleStatutBien(recherche.statut),
                recherche.sansDetenteur && 'sans responsable',
              ]
                .filter(Boolean)
                .join(' · ');
      const logo = await appeler<{ image: string | null }>('/api/v1/organisation/logo', { entiteId })
        .then((r) => r.image)
        .catch(() => null);
      setHtml(
        documentListeBiens({ biens, organisation, classement, colonneCoche, precision, tronque, logo }),
      );
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'La liste n’a pas pu être préparée.');
    } finally {
      setEnCours(null);
    }
  }

  return (
    <Modal titre="Imprimer la liste des biens" ouvert={ouvert} onFermer={fermer} largeur={html ? 'lg' : 'md'}>
      {html ? (
        <>
          <p className="etat">
            Vérifiez l’aperçu, puis cliquez sur « Imprimer / PDF ». Pour un fichier, choisissez « Enregistrer
            au format PDF » comme imprimante.
          </p>
          <ApercuDocument html={html} titre="Liste des biens" hauteur={520} />
          <div className="impression-actions">
            <button type="button" className="bouton bouton-secondaire" onClick={() => setHtml(null)}>
              Changer les choix
            </button>
          </div>
        </>
      ) : (
        <form
          className="impression-choix"
          onSubmit={(e) => {
            e.preventDefault();
            void preparer();
          }}
        >
          <fieldset>
            <legend>Quels biens ?</legend>
            <label>
              <input type="radio" name="choix" checked={choix === 'tous'} onChange={() => setChoix('tous')} />
              Tous les biens
            </label>
            <label>
              <input
                type="radio"
                name="choix"
                checked={choix === 'actifs'}
                onChange={() => setChoix('actifs')}
              />
              Sans les biens sortis de l’actif
            </label>
            {filtree && (
              <label>
                <input
                  type="radio"
                  name="choix"
                  checked={choix === 'recherche'}
                  onChange={() => setChoix('recherche')}
                />
                Seulement ceux de ma recherche
              </label>
            )}
          </fieldset>
          <label className="impression-champ">
            <span>Classer</span>
            <select value={classement} onChange={(e) => setClassement(e.target.value as Classement)}>
              {(Object.keys(CLASSEMENTS) as Classement[]).map((c) => (
                <option key={c} value={c}>
                  {CLASSEMENTS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="impression-case">
            <input
              type="checkbox"
              checked={colonneCoche}
              onChange={(e) => setColonneCoche(e.target.checked)}
            />
            Ajouter une case « Vu » et des signatures (pour vérifier sur place)
          </label>
          {erreur && <p role="alert">{erreur}</p>}
          <div className="impression-actions">
            <button type="button" className="bouton bouton-secondaire" onClick={fermer}>
              Annuler
            </button>
            <button type="submit" className="bouton" disabled={enCours !== null}>
              {enCours ?? 'Voir l’aperçu'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
