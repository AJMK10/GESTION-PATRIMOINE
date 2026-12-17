import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ActionsAccueil, GuideDemarrage } from './accueil-simple.js';
import {
  appeler,
  ErreurApi,
  type Indicateur,
  type Localisation,
  type Moi,
  type PageLocalisation,
  type TableauDeBord,
} from './api.js';
import { AlerteFlash } from './flash.js';
import { PastilleOffre } from './offre.js';
import { RecapDetenteur } from './recap-detenteur.js';
import {
  choisirIndicateurs,
  LIBELLES_MOUVEMENT,
  LIBELLES_STATUT,
  RECAP_PAR_PROFIL,
  sectionsPourProfil,
  TITRE_RECAP,
  type ProfilUi,
} from './recap-profil.js';

/** Vues atteignables depuis un lien `sigp://` du tableau de bord. */
export type VueDashboard =
  | 'tableau'
  | 'biens'
  | 'etiquetage'
  | 'pieces-entree'
  | 'campagnes'
  | 'taches'
  | 'notifications'
  | 'rapports'
  | 'ecritures'
  | 'dossiers-sortie'
  | 'iec'
  | 'panier'
  | 'assurances'
  | 'reservations'
  | 'sinistres';

export type NavigationDashboard = {
  vue: VueDashboard | (string & {});
  filtres?: Record<string, string> | undefined;
};

export type TableauDeBordEnrichi = TableauDeBord & {
  profil?: string;
  donneesAu?: string;
  repartitions?: {
    parFamille: { code: string; libelle: string; valeur: string; nombre: string }[];
    parSite: { code: string; libelle: string; valeur: string; nombre: string }[];
  };
  evolution?: { exercice: string; valeurBrute: string; vnc: string }[];
  recents?: {
    biens: { id: string; codeBien: string; libelle: string; creeLe: string }[];
    mouvements: {
      id: string;
      typePiece: string;
      statut: string;
      creeLe: string;
      bienId: string;
      bien: string;
      nbBiens: number;
      destination: string | null;
    }[];
  };
};

interface Proprietes {
  entiteId: string;
  moi: Moi;
  nbTaches: number;
  nonLues: number;
  permissions: string[];
  /** Faux : accueil en mots simples, tous les chiffres regroupés et ordonnés selon le profil. */
  modeAvance: boolean;
  /** Vrai : la personne ne fait que détenir des biens ; son accueil ne parle que d'eux. */
  simpleUtilisateur: boolean;
  onNaviguer: (nav: NavigationDashboard) => void;
  /** Absent si l'utilisateur n'a pas accès à l'écran Abonnement. */
  onVoirAbonnement?: (() => void) | undefined;
}

const FORMATEUR = new Intl.NumberFormat('fr-FR');
const FORMATEUR_1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

const PROFILS_DISPO: { code: ProfilUi; libelle: string }[] = [
  { code: 'PATRIMOINE', libelle: 'Patrimoine' },
  { code: 'DIRECTION', libelle: 'Direction' },
  { code: 'FINANCES', libelle: 'Finances' },
  { code: 'MAINTENANCE', libelle: 'Maintenance' },
];

/** Ordres de travail et contrôles de conformité se suivent dans la page Maintenance. */
const VUE_PAR_LIEN: Record<string, string> = { 'ordres-travail': 'gmao', conformite: 'gmao' };

/* ------------------------------------------------------------------ Pictogrammes */
const TRACES = {
  boite: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9zM3 7.5 12 12l9-4.5M12 12v9',
  argent: 'M3 6h18v12H3zM7 12h.01M17 12h.01M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  jauge: 'M4 18a8 8 0 1 1 16 0M12 18l4-6',
  alerte: 'M12 4 2.5 20h19L12 4zM12 10v4M12 17h.01',
  outil: 'M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.5-.5-.5-2.5 2.5-2.5z',
  camion:
    'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  etiquette: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8h.01',
  tache: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  cloche: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0',
  reception: 'M4 13h4l2 3h4l2-3h4M4 13l2.5-7h11L20 13v6H4v-6z',
  inventaire: 'M9 5h6M9 3h6v4H9zM6 5H5v16h14V5h-1M9 12l2 2 4-4M9 17h6',
  etat: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4',
  bouclier: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z',
  mission:
    'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  fleche: 'M5 12h14M13 6l6 6-6 6',
  pdf: 'M12 4v11M7 10l5 5 5-5M5 20h14',
} as const;

function Picto({ trace, className }: { trace: keyof typeof TRACES; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d={TRACES[trace]} />
    </svg>
  );
}

type Ton = 'bleu' | 'violet' | 'vert' | 'ambre' | 'rouge' | 'gris';

/** Pictogramme et ton d'un indicateur, déduits de son code. */
function apparence(ind: Indicateur): { trace: keyof typeof TRACES; ton: Ton } {
  const code = ind.code.toUpperCase();
  const valeur = Number(ind.valeur) || 0;
  const risque = /MANQUANT|ECART|RETARD|ECHEC|SANS_|RENOUVELER/.test(code);
  if (risque) return { trace: 'alerte', ton: valeur > 0 ? 'rouge' : 'gris' };
  if (/VNC/.test(code)) return { trace: 'argent', ton: 'vert' };
  if (/VALEUR|DOTATION|COUT|ACQUISITION|SORTIES/.test(code)) return { trace: 'argent', ton: 'violet' };
  if (/TAUX|PCT|AVANCEMENT/.test(code)) return { trace: 'jauge', ton: 'ambre' };
  if (/MAINTENANCE|OT_/.test(code)) return { trace: 'outil', ton: 'bleu' };
  if (/TRANSIT/.test(code)) return { trace: 'camion', ton: 'bleu' };
  if (/ETIQUETTE/.test(code)) return { trace: 'etiquette', ton: 'bleu' };
  return { trace: 'boite', ton: 'bleu' };
}

/* ------------------------------------------------------------------ Formats */
/** Montant lisible : 10 875 000 → « 10,9 M ». */
function abreger(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${FORMATEUR_1.format(n / 1e9)} Md`;
  if (abs >= 1e6) return `${FORMATEUR_1.format(n / 1e6)} M`;
  if (abs >= 1e4) return `${FORMATEUR_1.format(n / 1e3)} k`;
  return FORMATEUR.format(n);
}

function valeurAffichee(ind: Indicateur): { principal: string; unite: string; complet: string } {
  const n = Number(ind.valeur);
  const unite = ind.unite ?? '';
  if (Number.isNaN(n)) return { principal: ind.valeur, unite, complet: `${ind.valeur} ${unite}` };
  const complet = `${FORMATEUR.format(n)} ${unite}`.trim();
  if (unite === '%') return { principal: FORMATEUR_1.format(n), unite: '%', complet };
  if (unite && unite !== '%') return { principal: abreger(n), unite, complet };
  return { principal: FORMATEUR.format(n), unite: '', complet };
}

/* ------------------------------------------------------------------ Graphique */
/** Évolution valeur brute / VNC : barres groupées, info-bulle au survol, vue tableau. */
function GraphiqueEvolution({
  points,
}: {
  points: { exercice: string; valeurBrute: string; vnc: string }[];
}) {
  const [survol, setSurvol] = useState<number | null>(null);
  const [vue, setVue] = useState<'graphique' | 'tableau'>('graphique');
  const donnees = points.map((p) => ({
    exercice: p.exercice,
    brute: Number(p.valeurBrute) || 0,
    vnc: Number(p.vnc) || 0,
  }));
  const max = Math.max(1, ...donnees.flatMap((d) => [d.brute, d.vnc]));
  // Graduation « ronde » : 1, 2 ou 5 × 10^n.
  const pas = (() => {
    const brut = max / 4;
    const p10 = 10 ** Math.floor(Math.log10(brut));
    const m = brut / p10;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p10;
  })();
  const haut = pas * 4;
  const L = 640;
  const H = 240;
  const marge = { g: 52, d: 8, h: 10, b: 28 };
  const largeurZone = L - marge.g - marge.d;
  const hauteurZone = H - marge.h - marge.b;
  const colonne = largeurZone / Math.max(1, donnees.length);
  const barre = Math.min(28, colonne * 0.28);
  const y = (v: number) => marge.h + hauteurZone - (v / haut) * hauteurZone;

  const chemin = (x: number, v: number) => {
    const yv = y(v);
    const h = marge.h + hauteurZone - yv;
    if (h <= 0) return '';
    const r = Math.min(4, h, barre / 2);
    const b = marge.h + hauteurZone;
    return `M${x},${b}V${yv + r}Q${x},${yv} ${x + r},${yv}H${x + barre - r}Q${x + barre},${yv} ${x + barre},${yv + r}V${b}Z`;
  };

  return (
    <div className="dash2-graphique">
      <div className="dash2-graphique-outils">
        <div className="dash2-legende">
          <span>
            <i className="serie-1" aria-hidden /> Valeur brute
          </span>
          <span>
            <i className="serie-2" aria-hidden /> Valeur nette comptable
          </span>
        </div>
        <div className="dash2-bascule" role="tablist" aria-label="Affichage">
          <button
            type="button"
            role="tab"
            aria-selected={vue === 'graphique'}
            className={vue === 'graphique' ? 'actif' : undefined}
            onClick={() => setVue('graphique')}
          >
            Graphique
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={vue === 'tableau'}
            className={vue === 'tableau' ? 'actif' : undefined}
            onClick={() => setVue('tableau')}
          >
            Tableau
          </button>
        </div>
      </div>

      {vue === 'tableau' ? (
        <table className="dash2-table">
          <thead>
            <tr>
              <th>Exercice</th>
              <th>Valeur brute</th>
              <th>VNC</th>
            </tr>
          </thead>
          <tbody>
            {donnees.map((d) => (
              <tr key={d.exercice}>
                <td>{d.exercice}</td>
                <td>{FORMATEUR.format(d.brute)} XOF</td>
                <td>{FORMATEUR.format(d.vnc)} XOF</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="dash2-svg-zone" onMouseLeave={() => setSurvol(null)}>
          <svg
            viewBox={`0 0 ${L} ${H}`}
            role="img"
            aria-label={`Évolution de la valeur brute et de la VNC sur ${donnees.length} exercices`}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <line
                  x1={marge.g}
                  x2={L - marge.d}
                  y1={y(pas * i)}
                  y2={y(pas * i)}
                  className={i === 0 ? 'axe' : 'grille'}
                />
                <text x={marge.g - 8} y={y(pas * i) + 4} textAnchor="end" className="graduation">
                  {abreger(pas * i)}
                </text>
              </g>
            ))}
            {donnees.map((d, i) => {
              const x0 = marge.g + colonne * i + colonne / 2 - barre - 1;
              return (
                <g key={d.exercice}>
                  {survol === i && (
                    <rect
                      x={marge.g + colonne * i + 4}
                      y={marge.h}
                      width={colonne - 8}
                      height={hauteurZone}
                      rx={6}
                      className="survol"
                    />
                  )}
                  <path d={chemin(x0, d.brute)} className="serie-1" />
                  <path d={chemin(x0 + barre + 2, d.vnc)} className="serie-2" />
                  <text
                    x={marge.g + colonne * i + colonne / 2}
                    y={H - 8}
                    textAnchor="middle"
                    className="graduation"
                  >
                    {d.exercice}
                  </text>
                  <rect
                    x={marge.g + colonne * i}
                    y={0}
                    width={colonne}
                    height={H}
                    fill="transparent"
                    onMouseEnter={() => setSurvol(i)}
                  />
                </g>
              );
            })}
          </svg>
          {survol !== null && donnees[survol] && (
            <div
              className="dash2-infobulle"
              style={{
                left: `${((marge.g + colonne * survol + colonne / 2) / L) * 100}%`,
              }}
            >
              <strong>Exercice {donnees[survol].exercice}</strong>
              <span>
                <i className="serie-1" aria-hidden /> Valeur brute
                <b>{FORMATEUR.format(donnees[survol].brute)} XOF</b>
              </span>
              <span>
                <i className="serie-2" aria-hidden /> VNC
                <b>{FORMATEUR.format(donnees[survol].vnc)} XOF</b>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Répartition en barres horizontales avec part du total. */
function Repartition({
  titre,
  segments,
}: {
  titre: string;
  segments: { code: string; libelle: string; valeur: string; nombre: string }[];
}) {
  const total = segments.reduce((t, s) => t + (Number(s.valeur) || 0), 0);
  const max = Math.max(1, ...segments.map((s) => Number(s.valeur) || 0));
  return (
    <div className="dash2-repartition">
      <h3>{titre}</h3>
      {segments.length === 0 ? (
        <p className="dash2-muet">Aucune donnée pour ces filtres.</p>
      ) : (
        <ul>
          {segments.slice(0, 6).map((s) => {
            const v = Number(s.valeur) || 0;
            const part = total > 0 ? (v / total) * 100 : 0;
            return (
              <li key={s.code} title={`${FORMATEUR.format(v)} XOF · ${s.nombre} bien(s)`}>
                <div className="dash2-repartition-ligne">
                  <span>
                    {s.libelle}{' '}
                    <em>
                      {s.nombre} bien{Number(s.nombre) > 1 ? 's' : ''}
                    </em>
                  </span>
                  <strong>
                    {abreger(v)} XOF <small>{FORMATEUR_1.format(part)} %</small>
                  </strong>
                </div>
                <div className="dash2-piste">
                  <span style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Page */
/** Tableau de bord — indicateurs cliquables, filtres, alertes, export PDF. */
export function TableauDeBordPage({
  entiteId,
  moi,
  nbTaches,
  nonLues,
  permissions,
  modeAvance,
  simpleUtilisateur,
  onNaviguer,
  onVoirAbonnement,
}: Proprietes) {
  const offre = moi.offreParEntite?.[entiteId];
  const profilDefaut = useMemo(() => profilParDefaut(moi), [moi]);
  const [profil, setProfil] = useState<ProfilUi>(profilDefaut);
  const [siteId, setSiteId] = useState('');
  const anneeCourante = new Date().getFullYear();
  const [exercice, setExercice] = useState(String(anneeCourante));
  const [sites, setSites] = useState<Localisation[]>([]);
  const [tableau, setTableau] = useState<TableauDeBordEnrichi | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [exportEnCours, setExportEnCours] = useState(false);

  useEffect(() => {
    void appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&statut=ACTIF', {
      entiteId,
    })
      .then((page) => {
        setSites(((page.donnees as Localisation[]) ?? []).filter((l) => l.niveau === 'SITE'));
      })
      .catch(() => setSites([]));
  }, [entiteId]);

  // Accueil simple : tous les indicateurs en une vue ; le mode avancé garde ses vues par profil.
  const profilDemande = modeAvance ? profil : 'GLOBAL';
  const recapPersonnel = simpleUtilisateur && !modeAvance;

  const charger = useCallback(async () => {
    if (recapPersonnel) return;
    setChargement(true);
    setMessage(null);
    try {
      const params = new URLSearchParams({ profil: profilDemande });
      if (siteId) params.append('sites', siteId);
      params.set('du', `${exercice}-01-01`);
      params.set('au', `${exercice}-12-31`);
      const data = await appeler<TableauDeBordEnrichi>(`/api/v1/tableau-de-bord?${params}`, { entiteId });
      setTableau(data);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger le tableau de bord.');
      setTableau(null);
    } finally {
      setChargement(false);
    }
  }, [entiteId, profilDemande, recapPersonnel, siteId, exercice]);

  useEffect(() => {
    void charger();
  }, [charger]);

  function ouvrirLien(lien?: string | null) {
    const nav = parserLienSigp(lien);
    if (nav) onNaviguer(nav);
  }

  async function exporterPdf() {
    setMessage(null);
    setExportEnCours(true);
    try {
      const params = new URLSearchParams({ profil: profilDemande, format: 'pdf' });
      if (siteId) params.append('sites', siteId);
      params.set('du', `${exercice}-01-01`);
      params.set('au', `${exercice}-12-31`);
      const reponse = await fetch(`/api/v1/tableau-de-bord/export?${params}`, {
        headers: { 'x-entite-id': entiteId, accept: 'application/pdf' },
      });
      if (!reponse.ok) {
        setMessage(`Export impossible (${reponse.status}).`);
        return;
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tableau-de-bord-${profilDemande.toLowerCase()}-${exercice}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage('Export PDF impossible.');
    } finally {
      setExportEnCours(false);
    }
  }

  const indicateurs = tableau?.indicateurs ?? [];
  const alertes = tableau?.alertes ?? [];
  const aucunBien = indicateurs.every((i) => i.valeur === '0' || i.valeur === '0.0');
  const principaux = modeAvance
    ? indicateurs.slice(0, 4)
    : choisirIndicateurs(indicateurs, RECAP_PAR_PROFIL[profilDefaut]);
  const secondaires = modeAvance ? indicateurs.slice(4) : [];
  const registreVide = indicateurs.find((i) => i.code === 'NB_BIENS_ACTIFS')?.valeur === '0';
  const sections =
    modeAvance || registreVide ? [] : sectionsPourProfil(indicateurs, profilDefaut, permissions);
  const graphiques = modeAvance
    ? profil === 'DIRECTION' || profil === 'FINANCES'
    : permissions.includes('bien:lire-valorisation') && !registreVide;
  const prenom = moi.nomComplet ? moi.nomComplet.split(' ')[0] : '';
  const dateDuJour = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const libelleProfil = PROFILS_DISPO.find((p) => p.code === profil)?.libelle ?? profil;

  const raccourcis: {
    cle: string;
    vue: VueDashboard;
    titre: string;
    sous: string;
    trace: keyof typeof TRACES;
    visible: boolean;
  }[] = [
    {
      cle: 'biens',
      vue: 'biens',
      titre: 'Biens',
      sous: 'Parc patrimonial',
      trace: 'boite',
      visible: permissions.includes('bien:lire'),
    },
    {
      cle: 'rec',
      vue: 'pieces-entree',
      titre: 'Réceptions',
      sous: 'Entrées de biens',
      trace: 'reception',
      visible: permissions.includes('piece-entree:lire'),
    },
    {
      cle: 'inv',
      vue: 'campagnes',
      titre: 'Inventaire',
      sous: 'Campagnes',
      trace: 'inventaire',
      visible: permissions.includes('campagne:lire'),
    },
    {
      cle: 'etats',
      vue: 'rapports',
      titre: 'États',
      sous: 'Rapports et exports',
      trace: 'etat',
      visible: permissions.includes('etat:produire'),
    },
    {
      cle: 'ass',
      vue: 'assurances',
      titre: 'Assurances',
      sous: 'Polices et garanties',
      trace: 'bouclier',
      visible: permissions.includes('assurance:lire'),
    },
    {
      cle: 'mis',
      vue: 'reservations',
      titre: 'Missions',
      sous: 'Réservations flotte',
      trace: 'mission',
      visible: permissions.includes('exploitation-vehicule:lire'),
    },
  ];

  const carteIndicateur = (ind: Indicateur, grand: boolean): ReactNode => {
    const { trace, ton } = apparence(ind);
    const v = valeurAffichee(ind);
    return (
      <li key={ind.code}>
        <button
          type="button"
          className={`dash2-kpi ton-${ton}${grand ? ' grand' : ''}`}
          disabled={!ind.lien}
          onClick={() => ouvrirLien(ind.lien)}
          title={v.complet}
        >
          <span className="dash2-kpi-tete">
            <span className="dash2-kpi-picto">
              <Picto trace={trace} />
            </span>
            <span className="dash2-kpi-libelle">{ind.libelle}</span>
          </span>
          <span className="dash2-kpi-valeur">
            {v.principal}
            {v.unite && <small>{v.unite}</small>}
          </span>
          {ind.lien && (
            <span className="dash2-kpi-lien">
              Voir le détail <Picto trace="fleche" />
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <section className="dash2">
      <header className="dash2-entete">
        <div>
          <p className="dash2-date">{dateDuJour}</p>
          <h1>Bonjour{prenom ? `, ${prenom}` : ''}</h1>
          <p className="dash2-sous">
            {modeAvance
              ? `Vue ${libelleProfil.toLowerCase()} · exercice ${exercice}`
              : 'Que voulez-vous faire aujourd’hui ?'}
            {modeAvance && tableau?.donneesAu
              ? ` · données au ${new Date(tableau.donneesAu).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`
              : ''}
          </p>
        </div>
        <div className="dash2-entete-droite">
          {offre && (
            <PastilleOffre
              offre={offre}
              essai={moi.abonnement?.etat === 'ESSAI'}
              lectureSeule={Boolean(moi.abonnement?.lectureSeule)}
              onOuvrir={onVoirAbonnement}
            />
          )}
          {!recapPersonnel && (
            <div className="dash2-actions">
              {modeAvance && permissions.includes('bien:lire') && (
                <button
                  type="button"
                  className="bouton bouton-secondaire"
                  onClick={() => onNaviguer({ vue: 'biens' })}
                >
                  Voir les biens
                </button>
              )}
              <button
                type="button"
                className={`bouton dash2-bouton-picto${modeAvance ? '' : ' bouton-secondaire'}`}
                disabled={exportEnCours}
                onClick={() => void exporterPdf()}
              >
                <Picto trace="pdf" />
                {exportEnCours ? 'Export…' : 'Exporter en PDF'}
              </button>
            </div>
          )}
        </div>
      </header>

      <ActionsAccueil permissions={permissions} onNaviguer={(vue, filtres) => onNaviguer({ vue, filtres })} />
      <GuideDemarrage
        key={entiteId}
        entiteId={entiteId}
        permissions={permissions}
        onNaviguer={(vue, filtres) => onNaviguer({ vue, filtres })}
      />

      {!recapPersonnel && (
        <div className="dash2-filtres">
          {modeAvance ? (
            <div className="dash2-onglets" role="tablist" aria-label="Vue du tableau de bord">
              {PROFILS_DISPO.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  role="tab"
                  aria-selected={profil === p.code}
                  className={profil === p.code ? 'actif' : undefined}
                  onClick={() => setProfil(p.code)}
                >
                  {p.libelle}
                </button>
              ))}
            </div>
          ) : (
            <h2 className="dash2-titre-recap">{TITRE_RECAP[profilDefaut]}</h2>
          )}
          <div className="dash2-selects">
            <label>
              <span>Site</span>
              <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">Tous les sites</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Exercice</span>
              <select value={exercice} onChange={(e) => setExercice(e.target.value)}>
                {Array.from({ length: 6 }, (_, i) => String(anneeCourante - i)).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      <AlerteFlash message={message} />

      {recapPersonnel ? (
        <RecapDetenteur entiteId={entiteId} onNaviguer={(vue) => onNaviguer({ vue })} />
      ) : chargement && !tableau ? (
        <div className="dash2-squelette" aria-busy="true" aria-label="Chargement du tableau de bord">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} />
          ))}
        </div>
      ) : (
        <>
          {modeAvance && aucunBien && (profil === 'PATRIMOINE' || profil === 'DIRECTION') && (
            <div className="dash2-demarrage">
              <span>
                <Picto trace="boite" />
              </span>
              <div>
                <strong>Aucun bien enregistré pour l’instant</strong>
                <p>Commencez par une réception, une reprise de l’existant ou un import Excel.</p>
              </div>
              {permissions.includes('piece-entree:lire') && (
                <button type="button" className="bouton" onClick={() => onNaviguer({ vue: 'pieces-entree' })}>
                  Nouvelle réception
                </button>
              )}
            </div>
          )}

          <ul className={`dash2-kpis${chargement ? ' recharge' : ''}`}>
            {principaux.map((i) => carteIndicateur(i, true))}
          </ul>
          {modeAvance && secondaires.length > 0 && (
            <ul className={`dash2-kpis secondaires${chargement ? ' recharge' : ''}`}>
              {secondaires.map((i) => carteIndicateur(i, false))}
            </ul>
          )}

          {sections.map((s) => (
            <section key={s.titre} className="dash2-section">
              <h2>{s.titre}</h2>
              <ul className={`dash2-kpis secondaires${chargement ? ' recharge' : ''}`}>
                {s.indicateurs.map((i) => carteIndicateur(i, false))}
              </ul>
            </section>
          ))}

          <div className="dash2-grille">
            <div className="dash2-colonne">
              {graphiques && tableau?.evolution && tableau.evolution.length > 0 && (
                <article className="dash2-carte">
                  <header>
                    <h2>Évolution du patrimoine</h2>
                    <p>Valeur brute et valeur nette comptable en fin d’exercice (XOF)</p>
                  </header>
                  <GraphiqueEvolution points={tableau.evolution} />
                </article>
              )}

              {graphiques && tableau?.repartitions && (
                <article className="dash2-carte">
                  <header>
                    <h2>Répartition de la valeur</h2>
                    <p>Valeur brute par catégorie et par site</p>
                  </header>
                  <div className="dash2-repartitions">
                    <Repartition titre="Par catégorie" segments={tableau.repartitions.parFamille} />
                    <Repartition titre="Par site" segments={tableau.repartitions.parSite} />
                  </div>
                </article>
              )}

              {!modeAvance && tableau?.recents && (
                <article className="dash2-carte">
                  <header>
                    <h2>Derniers mouvements</h2>
                    <p>Affectations, déplacements et retours</p>
                  </header>
                  <ul className="dash2-recents">
                    {tableau.recents.mouvements.map((m) => (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => onNaviguer({ vue: 'biens', filtres: { bienId: m.bienId } })}
                        >
                          <span>
                            <strong>
                              {m.bien}
                              {m.nbBiens > 1 ? ` et ${m.nbBiens - 1} autre${m.nbBiens > 2 ? 's' : ''}` : ''}
                            </strong>
                            <small>
                              {LIBELLES_MOUVEMENT[m.typePiece] ?? 'Mouvement'}
                              {m.destination ? ` ${m.destination}` : ''}
                              {m.statut === 'CLOTURE' ? '' : ` (${LIBELLES_STATUT[m.statut] ?? 'en cours'})`}
                            </small>
                          </span>
                          <time dateTime={m.creeLe}>{new Date(m.creeLe).toLocaleDateString('fr-FR')}</time>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {tableau.recents.mouvements.length === 0 && (
                    <p className="dash2-muet">Aucun mouvement pour l’instant.</p>
                  )}
                </article>
              )}

              {!modeAvance && tableau?.recents && tableau.recents.biens.length > 0 && (
                <article className="dash2-carte">
                  <header>
                    <h2>Derniers biens ajoutés</h2>
                  </header>
                  <ul className="dash2-recents">
                    {tableau.recents.biens.map((b) => (
                      <li key={b.id}>
                        <button
                          type="button"
                          onClick={() => onNaviguer({ vue: 'biens', filtres: { bienId: b.id } })}
                        >
                          <span>
                            <strong>{b.libelle}</strong>
                            <small>{b.codeBien}</small>
                          </span>
                          <time dateTime={b.creeLe}>{new Date(b.creeLe).toLocaleDateString('fr-FR')}</time>
                        </button>
                      </li>
                    ))}
                  </ul>
                </article>
              )}

              {modeAvance && (
                <article className="dash2-carte">
                  <header>
                    <h2>Accès rapides</h2>
                  </header>
                  <div className="dash2-raccourcis">
                    {raccourcis
                      .filter((r) => r.visible)
                      .map((r) => (
                        <button key={r.cle} type="button" onClick={() => onNaviguer({ vue: r.vue })}>
                          <span className="dash2-raccourci-picto">
                            <Picto trace={r.trace} />
                          </span>
                          <span>
                            <strong>{r.titre}</strong>
                            <small>{r.sous}</small>
                          </span>
                        </button>
                      ))}
                  </div>
                </article>
              )}
            </div>

            <aside className="dash2-colonne">
              <article className="dash2-carte">
                <header>
                  <h2>À traiter</h2>
                  <p>Ce qui attend une action de votre part</p>
                </header>
                <div className="dash2-compteurs">
                  <button type="button" onClick={() => onNaviguer({ vue: 'taches' })}>
                    <span className="dash2-compteur-picto ton-bleu">
                      <Picto trace="tache" />
                    </span>
                    <span>
                      <strong>{nbTaches}</strong>
                      <small>tâche{nbTaches > 1 ? 's' : ''} en attente</small>
                    </span>
                  </button>
                  <button type="button" onClick={() => onNaviguer({ vue: 'notifications' })}>
                    <span className="dash2-compteur-picto ton-violet">
                      <Picto trace="cloche" />
                    </span>
                    <span>
                      <strong>{nonLues}</strong>
                      <small>
                        notification{nonLues > 1 ? 's' : ''} non lue{nonLues > 1 ? 's' : ''}
                      </small>
                    </span>
                  </button>
                </div>
              </article>

              <article className="dash2-carte">
                <header>
                  <h2>
                    Alertes
                    {alertes.length > 0 && <span className="dash2-pastille">{alertes.length}</span>}
                  </h2>
                  <p>Points de contrôle du patrimoine</p>
                </header>
                {alertes.length === 0 ? (
                  <div className="dash2-ok">
                    <span aria-hidden>✓</span>
                    Aucune alerte active : tout est en ordre.
                  </div>
                ) : (
                  <ul className="dash2-alertes">
                    {alertes.map((alerte, index) => (
                      <li key={`${alerte.code ?? 'a'}-${index}`}>
                        <button type="button" onClick={() => ouvrirLien(alerte.lien)} disabled={!alerte.lien}>
                          <span className="dash2-alerte-picto">
                            <Picto trace="alerte" />
                          </span>
                          <span className="dash2-alerte-texte">
                            <strong>{alerte.message ?? alerte.code ?? 'Alerte'}</strong>
                            {alerte.nombre != null && (
                              <small>
                                {alerte.nombre} élément{Number(alerte.nombre) > 1 ? 's' : ''} concerné
                                {Number(alerte.nombre) > 1 ? 's' : ''}
                              </small>
                            )}
                          </span>
                          {alerte.lien && <Picto trace="fleche" className="dash2-alerte-fleche" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

function profilParDefaut(moi: Moi): ProfilUi {
  const profils = moi.profils ?? [];
  if (profils.some((p) => p.includes('DIRECTEUR_PATRIMOINE') || p === 'DIRECTION')) return 'DIRECTION';
  if (profils.some((p) => p.includes('FINANCIER') || p.includes('COMPTABLE'))) return 'FINANCES';
  if (profils.some((p) => p.includes('MAINTENANCE'))) return 'MAINTENANCE';
  return 'PATRIMOINE';
}

export function parserLienSigp(lien?: string | null): NavigationDashboard | null {
  if (!lien?.startsWith('sigp://')) return null;
  try {
    const url = new URL(lien.replace('sigp://', 'https://sigp.local/'));
    const chemin = url.pathname.replace(/^\//, '');
    const vue = (VUE_PAR_LIEN[chemin] ?? chemin) as VueDashboard;
    const filtres: Record<string, string> = {};
    url.searchParams.forEach((v, k) => {
      filtres[k] = v;
    });
    if (filtres.filtre === 'sans-detenteur') {
      filtres.sansDetenteur = 'true';
      delete filtres.filtre;
    }
    return { vue, filtres: Object.keys(filtres).length ? filtres : undefined };
  } catch {
    return null;
  }
}
