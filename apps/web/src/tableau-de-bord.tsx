import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';

import {
  deplacerDUnCran,
  deplacerVers,
  fusionnerBlocs,
  NB_MAX_CHIFFRES,
  TITRES_BLOCS,
  type BlocAccueil,
  type DispositionAccueil,
  type IdBloc,
  type TailleBloc,
} from './accueil-disposition.js';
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
import { Picto } from './picto.js';
import { PastilleOffre } from './offre.js';
import { RecapDetenteur } from './recap-detenteur.js';
import {
  choisirIndicateurs,
  LIBELLES_MOUVEMENT,
  pictoIndicateur,
  PICTOS_MOUVEMENT,
  LIBELLES_STATUT,
  RECAP_PAR_PROFIL,
  RECAP_PARTICULIER,
  sectionsPourProfil,
  TITRE_RECAP,
  type ProfilUi,
} from './recap-profil.js';
import { Trait as IconeTrait } from './trait.js';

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
  /** Espace d'un particulier : moins de chiffres, des mots du foyer. */
  particulier: boolean;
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
  fleche: 'M5 12h14M13 6l6 6-6 6',
  pdf: 'M12 4v11M7 10l5 5 5-5M5 20h14',
} as const;

function Trait({ trace, className }: { trace: keyof typeof TRACES; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d={TRACES[trace]} />
    </svg>
  );
}

type Ton = 'bleu' | 'violet' | 'vert' | 'ambre' | 'rouge' | 'gris';

/** Couleur d'un indicateur, déduite de son code. */
function tonIndicateur(ind: Indicateur): Ton {
  const code = ind.code.toUpperCase();
  const valeur = Number(ind.valeur) || 0;
  if (/MANQUANT|ECART|RETARD|ECHEC|SANS_|RENOUVELER/.test(code)) return valeur > 0 ? 'rouge' : 'gris';
  if (/VNC/.test(code)) return 'vert';
  if (/VALEUR|DOTATION|COUT|ACQUISITION|SORTIES/.test(code)) return 'violet';
  if (/TAUX|PCT|AVANCEMENT/.test(code)) return 'ambre';
  return 'bleu';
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
  particulier,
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
  const [disposition, setDisposition] = useState<DispositionAccueil>(() => ({
    blocs: fusionnerBlocs(null),
    chiffres: null,
  }));
  const [edition, setEdition] = useState(false);
  const [glisse, setGlisse] = useState<IdBloc | null>(null);
  const [survol, setSurvol] = useState<IdBloc | null>(null);

  useEffect(() => {
    let actif = true;
    void appeler<{ disposition: DispositionAccueil | null }>('/api/v1/moi/accueil', { entiteId })
      .then((r) => {
        if (!actif) return;
        setDisposition({
          blocs: fusionnerBlocs(r.disposition?.blocs ?? null),
          chiffres: r.disposition?.chiffres ?? null,
        });
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [entiteId]);

  function changerDisposition(suivante: DispositionAccueil) {
    setDisposition(suivante);
    void appeler('/api/v1/moi/accueil', { entiteId, method: 'PUT', corps: suivante }).catch(() =>
      setMessage('Votre accueil n’a pas pu être enregistré. Réessayez.'),
    );
  }

  async function remettreParDefaut() {
    setDisposition({ blocs: fusionnerBlocs(null), chiffres: null });
    try {
      await appeler('/api/v1/moi/accueil', { entiteId, method: 'DELETE' });
    } catch {
      setMessage('L’accueil d’origine n’a pas pu être enregistré. Réessayez.');
    }
  }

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

  // Sans le droit de voir les chiffres, l'accueil garde ses autres blocs, sans message d'erreur.
  const peutLireChiffres = permissions.includes('tableau-bord:lire');

  const charger = useCallback(async () => {
    if (recapPersonnel || !peutLireChiffres) return;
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
  }, [entiteId, profilDemande, recapPersonnel, peutLireChiffres, siteId, exercice]);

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
  // Chez un particulier, un bien sans responsable ni étiquette est normal.
  const alertes = (tableau?.alertes ?? []).filter((al) => !particulier || !/SANS_/.test(al.code ?? ''));
  const aucunBien = indicateurs.every((i) => i.valeur === '0' || i.valeur === '0.0');
  const chiffresPerso = disposition.chiffres;
  const principaux = chiffresPerso
    ? choisirIndicateurs(indicateurs, chiffresPerso)
    : modeAvance
      ? indicateurs.slice(0, 4)
      : choisirIndicateurs(indicateurs, particulier ? RECAP_PARTICULIER : RECAP_PAR_PROFIL[profilDefaut]);
  const codesPrincipaux = new Set(principaux.map((i) => i.code));
  const secondaires = modeAvance ? indicateurs.filter((i) => !codesPrincipaux.has(i.code)) : [];
  const registreVide = indicateurs.find((i) => i.code === 'NB_BIENS_ACTIFS')?.valeur === '0';
  const sections = (
    modeAvance || registreVide || particulier
      ? []
      : sectionsPourProfil(indicateurs, profilDefaut, permissions)
  )
    .map((s) => ({ ...s, indicateurs: s.indicateurs.filter((i) => !codesPrincipaux.has(i.code)) }))
    .filter((s) => s.indicateurs.length > 0);
  // Chiffres qu'on peut ajouter en haut : tous ceux que le tableau connaît et qui n'y sont pas déjà.
  const chiffresAjoutables = choisirIndicateurs(
    indicateurs,
    indicateurs.map((i) => i.code),
  ).filter((i) => !codesPrincipaux.has(i.code));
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
    visible: boolean;
  }[] = [
    {
      cle: 'biens',
      vue: 'biens',
      titre: 'Biens',
      sous: 'Parc patrimonial',
      visible: permissions.includes('bien:lire'),
    },
    {
      cle: 'rec',
      vue: 'pieces-entree',
      titre: 'Réceptions',
      sous: 'Entrées de biens',
      visible: permissions.includes('piece-entree:lire'),
    },
    {
      cle: 'inv',
      vue: 'campagnes',
      titre: 'Inventaire',
      sous: 'Campagnes',
      visible: permissions.includes('campagne:lire'),
    },
    {
      cle: 'etats',
      vue: 'rapports',
      titre: 'États',
      sous: 'Rapports et exports',
      visible: permissions.includes('etat:produire'),
    },
    {
      cle: 'ass',
      vue: 'assurances',
      titre: 'Assurances',
      sous: 'Polices et garanties',
      visible: permissions.includes('assurance:lire'),
    },
    {
      cle: 'mis',
      vue: 'reservations',
      titre: 'Missions',
      sous: 'Réservations flotte',
      visible: permissions.includes('exploitation-vehicule:lire'),
    },
  ];

  /** Change les chiffres du haut (la première fois, on part de ceux affichés). */
  function changerChiffres(modifier: (codes: string[]) => string[]) {
    const codes = modifier(principaux.map((i) => i.code)).slice(0, NB_MAX_CHIFFRES);
    changerDisposition({ ...disposition, chiffres: codes });
  }

  function decalerChiffre(code: string, sens: -1 | 1) {
    changerChiffres((c) =>
      deplacerDUnCran(
        c.map((id) => ({ id })),
        code,
        sens,
        new Set(c),
      ).map((x) => x.id),
    );
  }

  const carteIndicateur = (ind: Indicateur, grand: boolean, editable = false): ReactNode => {
    const ton = tonIndicateur(ind);
    const v = valeurAffichee(ind);
    return (
      <li key={ind.code} className={editable ? 'accueil-chiffre-editable' : undefined}>
        <button
          type="button"
          className={`dash2-kpi ton-${ton}${grand ? ' grand' : ''}`}
          disabled={!ind.lien || edition}
          onClick={() => ouvrirLien(ind.lien)}
          title={v.complet}
        >
          <span className="dash2-kpi-tete">
            <span className="dash2-kpi-picto">
              <Picto vue={pictoIndicateur(ind.code)} />
            </span>
            <span className="dash2-kpi-libelle">{ind.libelle}</span>
          </span>
          <span className="dash2-kpi-valeur">
            {v.principal}
            {v.unite && <small>{v.unite}</small>}
          </span>
          {ind.lien && !edition && (
            <span className="dash2-kpi-lien">
              Voir le détail <Trait trace="fleche" />
            </span>
          )}
        </button>
        {editable && (
          <span className="accueil-chiffre-outils">
            <button
              type="button"
              aria-label={`Avancer « ${ind.libelle} »`}
              title="Avancer"
              onClick={() => decalerChiffre(ind.code, -1)}
            >
              ←
            </button>
            <button
              type="button"
              aria-label={`Reculer « ${ind.libelle} »`}
              title="Reculer"
              onClick={() => decalerChiffre(ind.code, 1)}
            >
              →
            </button>
            <button
              type="button"
              aria-label={`Retirer « ${ind.libelle} »`}
              title="Retirer ce chiffre"
              onClick={() => changerChiffres((c) => c.filter((x) => x !== ind.code))}
            >
              ✕
            </button>
          </span>
        )}
      </li>
    );
  };

  /** Un chiffre sur une ligne : libellé à gauche, valeur alignée à droite (cartes thématiques). */
  const ligneMesure = (
    cle: string,
    ton: string,
    picto: string,
    libelle: string,
    valeur: ReactNode,
    action: (() => void) | null,
    titre?: string,
  ): ReactNode => (
    <li key={cle}>
      <button
        type="button"
        className={`dash2-mesure ton-${ton}`}
        disabled={!action || edition}
        onClick={() => action?.()}
        title={titre}
      >
        <span className="dash2-mesure-picto">
          <Picto vue={picto} />
        </span>
        <span className="dash2-mesure-libelle">{libelle}</span>
        <span className="dash2-mesure-valeur">{valeur}</span>
      </button>
    </li>
  );

  const ligneIndicateur = (ind: Indicateur): ReactNode => {
    const v = valeurAffichee(ind);
    return ligneMesure(
      ind.code,
      tonIndicateur(ind),
      pictoIndicateur(ind.code),
      ind.libelle,
      <>
        {v.principal}
        {v.unite && <small>{v.unite}</small>}
      </>,
      ind.lien ? () => ouvrirLien(ind.lien) : null,
      v.complet,
    );
  };

  // Contenu de chaque bloc ; un bloc absent ici n'a pas lieu d'être (droits, mode, données).
  const contenus: Partial<Record<IdBloc, ReactNode>> = {
    actions: (
      <ActionsAccueil
        permissions={permissions}
        particulier={particulier}
        onNaviguer={(vue, filtres) => onNaviguer({ vue, filtres })}
      />
    ),
    guide: (
      <>
        <button type="button" className="bandeau-tutoriel" onClick={() => onNaviguer({ vue: 'tutoriel' })}>
          <Picto vue="tutoriel" />
          <span className="bandeau-tutoriel-texte">
            <strong>Guide pas à pas</strong>
            <small>Les étapes de A à Z, dans l’ordre, avec ce qui reste à faire.</small>
          </span>
          <span className="accueil-action-fleche" aria-hidden="true">
            <IconeTrait nom="arrow-right" />
          </span>
        </button>
        <GuideDemarrage
          key={entiteId}
          particulier={particulier}
          entiteId={entiteId}
          permissions={permissions}
          onNaviguer={(vue, filtres) => onNaviguer({ vue, filtres })}
        />
      </>
    ),
  };

  if (recapPersonnel) {
    contenus['mon-recap'] = <RecapDetenteur entiteId={entiteId} onNaviguer={(vue) => onNaviguer({ vue })} />;
  } else if (!peutLireChiffres) {
    // Pas de chiffres pour ce compte : le bloc reste vide plutôt qu'en attente sans fin.
  } else if (chargement && !tableau) {
    contenus.chiffres = (
      <div className="dash2-squelette" aria-busy="true" aria-label="Chargement du tableau de bord">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} />
        ))}
      </div>
    );
  } else {
    contenus.chiffres = (
      <>
        {modeAvance && aucunBien && (profil === 'PATRIMOINE' || profil === 'DIRECTION') && (
          <div className="dash2-demarrage">
            <span>
              <Picto vue="biens" />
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
          {principaux.map((i) => carteIndicateur(i, true, edition))}
        </ul>
        {edition && (
          <div className="accueil-ajout-chiffre">
            {principaux.length >= NB_MAX_CHIFFRES ? (
              <small>{NB_MAX_CHIFFRES} chiffres au plus : retirez-en un pour en ajouter un autre.</small>
            ) : chiffresAjoutables.length > 0 ? (
              <label>
                <span>Ajouter un chiffre :</span>
                <select
                  value=""
                  onChange={(e) => {
                    const code = e.target.value;
                    if (code) changerChiffres((c) => [...c, code]);
                  }}
                >
                  <option value="">Choisir…</option>
                  {chiffresAjoutables.map((i) => (
                    <option key={i.code} value={i.code}>
                      {i.libelle}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {chiffresPerso && (
              <button
                type="button"
                className="accueil-lien"
                onClick={() => changerDisposition({ ...disposition, chiffres: null })}
              >
                Chiffres d’origine
              </button>
            )}
          </div>
        )}
        {modeAvance && secondaires.length > 0 && (
          <ul className={`dash2-kpis secondaires${chargement ? ' recharge' : ''}`}>
            {secondaires.map((i) => carteIndicateur(i, false))}
          </ul>
        )}
      </>
    );

    if (sections.length > 0) {
      contenus.themes = (
        <div
          className="accueil-themes"
          // Cartes réparties sans orpheline : 4 cartes → 2 par ligne, sinon 3 au plus.
          style={
            {
              '--theme-colonnes': sections.length === 4 ? 2 : Math.min(sections.length, 3),
            } as CSSProperties
          }
        >
          {sections.map((s) => (
            <article key={s.titre} className="dash2-carte dash2-theme">
              <header>
                <h2>
                  <Picto vue={s.picto} />
                  {s.titre}
                </h2>
              </header>
              <ul className={`dash2-mesures${chargement ? ' recharge' : ''}`}>
                {s.indicateurs.map((i) => ligneIndicateur(i))}
              </ul>
            </article>
          ))}
        </div>
      );
    }

    if (graphiques && tableau?.evolution && tableau.evolution.length > 0) {
      contenus.evolution = (
        <article className="dash2-carte">
          <header>
            <h2>
              <Picto vue="hausse" />
              Évolution du patrimoine
            </h2>
            <p>Valeur brute et valeur nette comptable en fin d’exercice (XOF)</p>
          </header>
          <GraphiqueEvolution points={tableau.evolution} />
        </article>
      );
    }

    if (graphiques && tableau?.repartitions) {
      contenus.repartition = (
        <article className="dash2-carte">
          <header>
            <h2>
              <Picto vue="rapports" />
              Répartition de la valeur
            </h2>
            <p>Valeur brute par catégorie et par site</p>
          </header>
          <div className="dash2-repartitions">
            <Repartition titre="Par catégorie" segments={tableau.repartitions.parFamille} />
            <Repartition titre="Par site" segments={tableau.repartitions.parSite} />
          </div>
        </article>
      );
    }

    if (!modeAvance && tableau?.recents) {
      contenus.mouvements = (
        <article className="dash2-carte">
          <header>
            <h2>
              <Picto vue="deplacer-bien" />
              Derniers mouvements
            </h2>
            <p>Affectations, déplacements et retours</p>
          </header>
          <ul className="dash2-recents">
            {tableau.recents.mouvements.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => onNaviguer({ vue: 'biens', filtres: { bienId: m.bienId } })}
                >
                  <Picto vue={PICTOS_MOUVEMENT[m.typePiece] ?? 'deplacer-bien'} />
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
      );
    }

    if (!modeAvance && tableau?.recents && tableau.recents.biens.length > 0) {
      contenus['biens-recents'] = (
        <article className="dash2-carte">
          <header>
            <h2>
              <Picto vue="biens" />
              Derniers biens ajoutés
            </h2>
          </header>
          <ul className="dash2-recents">
            {tableau.recents.biens.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => onNaviguer({ vue: 'biens', filtres: { bienId: b.id } })}>
                  <Picto vue="biens" />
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
      );
    }

    if (modeAvance) {
      contenus.raccourcis = (
        <article className="dash2-carte">
          <header>
            <h2>
              <Picto vue="rapide" />
              Accès rapides
            </h2>
          </header>
          <div className="dash2-raccourcis">
            {raccourcis
              .filter((r) => r.visible)
              .map((r) => (
                <button key={r.cle} type="button" onClick={() => onNaviguer({ vue: r.vue })}>
                  <span className="dash2-raccourci-picto">
                    <Picto vue={r.vue} />
                  </span>
                  <span>
                    <strong>{r.titre}</strong>
                    <small>{r.sous}</small>
                  </span>
                </button>
              ))}
          </div>
        </article>
      );
    }

    contenus['a-traiter'] = (
      <article className="dash2-carte">
        <header>
          <h2>
            <Picto vue="taches" />À traiter
          </h2>
          <p>Ce qui attend une action de votre part</p>
        </header>
        <ul className="dash2-mesures">
          {ligneMesure('taches', 'bleu', 'taches', 'Tâches en attente', nbTaches, () =>
            onNaviguer({ vue: 'taches' }),
          )}
          {ligneMesure('notifications', 'violet', 'notifications', 'Notifications non lues', nonLues, () =>
            onNaviguer({ vue: 'notifications' }),
          )}
        </ul>
      </article>
    );

    contenus.alertes = (
      <article className="dash2-carte">
        <header>
          <h2>
            <Picto vue="declarer" />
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
          <ul className="dash2-mesures">
            {alertes.map((alerte, index) =>
              ligneMesure(
                `${alerte.code ?? 'a'}-${index}`,
                'ambre',
                'declarer',
                alerte.message ?? alerte.code ?? 'Alerte',
                alerte.nombre ?? '',
                alerte.lien ? () => ouvrirLien(alerte.lien) : null,
                alerte.nombre != null
                  ? `${alerte.nombre} élément${Number(alerte.nombre) > 1 ? 's' : ''} concerné${Number(alerte.nombre) > 1 ? 's' : ''}`
                  : undefined,
              ),
            )}
          </ul>
        )}
      </article>
    );
  }

  const disponibles = disposition.blocs.filter((b) => contenus[b.id] !== undefined);
  const affiches = disponibles.filter((b) => !b.masque);
  const masques = disponibles.filter((b) => b.masque);
  const idsAffiches = new Set<string>(affiches.map((b) => b.id));

  function modifierBloc(id: IdBloc, changement: Partial<BlocAccueil>) {
    changerDisposition({
      ...disposition,
      blocs: disposition.blocs.map((b) => (b.id === id ? { ...b, ...changement } : b)),
    });
  }

  function decalerBloc(id: IdBloc, sens: -1 | 1) {
    changerDisposition({ ...disposition, blocs: deplacerDUnCran(disposition.blocs, id, sens, idsAffiches) });
  }

  function deposerSur(cibleId: IdBloc) {
    if (glisse && glisse !== cibleId) {
      changerDisposition({ ...disposition, blocs: deplacerVers(disposition.blocs, glisse, cibleId) });
    }
    setGlisse(null);
    setSurvol(null);
  }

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
          <div className="dash2-actions">
            <button
              type="button"
              className={`bouton${edition ? '' : ' bouton-secondaire'}`}
              aria-pressed={edition}
              onClick={() => setEdition((e) => !e)}
            >
              <IconeTrait nom={edition ? 'check' : 'pencil'} /> {edition ? 'Terminer' : 'Personnaliser'}
            </button>
            {!recapPersonnel && modeAvance && permissions.includes('bien:lire') && (
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer({ vue: 'biens' })}
              >
                Voir les biens
              </button>
            )}
            {!recapPersonnel && peutLireChiffres && (
              <button
                type="button"
                className={`bouton dash2-bouton-picto${modeAvance ? '' : ' bouton-secondaire'}`}
                disabled={exportEnCours}
                onClick={() => void exporterPdf()}
              >
                <Trait trace="pdf" />
                {exportEnCours ? 'Export…' : 'Exporter en PDF'}
              </button>
            )}
          </div>
        </div>
      </header>

      {edition && (
        <div className="accueil-barre-edition" role="region" aria-label="Personnaliser l’accueil">
          <p>
            <strong>Personnalisez votre accueil.</strong> Glissez un bloc pour le déplacer (ou utilisez ↑ ↓),
            changez sa taille, masquez ce qui ne vous sert pas. Vos choix sont enregistrés pour vous seul.
          </p>
          <div className="accueil-barre-actions">
            {masques.length > 0 && (
              <label>
                <span>Réafficher :</span>
                <select
                  value=""
                  onChange={(e) => {
                    const id = e.target.value as IdBloc;
                    if (id) modifierBloc(id, { masque: false });
                  }}
                >
                  <option value="">Choisir un bloc…</option>
                  {masques.map((b) => (
                    <option key={b.id} value={b.id}>
                      {TITRES_BLOCS[b.id]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => void remettreParDefaut()}
            >
              Remettre par défaut
            </button>
            <button type="button" className="bouton" onClick={() => setEdition(false)}>
              Terminer
            </button>
          </div>
        </div>
      )}

      {!recapPersonnel && peutLireChiffres && (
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
            <h2 className="dash2-titre-recap">
              {particulier ? TITRE_RECAP.PATRIMOINE : TITRE_RECAP[profilDefaut]}
            </h2>
          )}
          <div className="dash2-selects">
            <label>
              <span>{particulier ? 'Lieu' : 'Site'}</span>
              <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">{particulier ? 'Tous les lieux' : 'Tous les sites'}</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{particulier ? 'Année' : 'Exercice'}</span>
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

      <div className={`accueil-blocs${edition ? ' edition' : ''}`}>
        {affiches.map((b, i) => (
          <div
            key={b.id}
            className={[
              'accueil-bloc',
              `taille-${b.taille}`,
              glisse === b.id ? 'glisse' : '',
              glisse && survol === b.id && glisse !== b.id ? 'cible' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            draggable={edition}
            onDragStart={(e) => {
              setGlisse(b.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', b.id);
            }}
            onDragOver={(e) => {
              if (!glisse) return;
              e.preventDefault();
              if (survol !== b.id) setSurvol(b.id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              deposerSur(b.id);
            }}
            onDragEnd={() => {
              setGlisse(null);
              setSurvol(null);
            }}
          >
            {edition && (
              <div className="accueil-bloc-outils">
                <span className="accueil-poignee" aria-hidden="true" title="Glisser pour déplacer">
                  ⠿
                </span>
                <strong>{TITRES_BLOCS[b.id]}</strong>
                <span className="accueil-bloc-boutons">
                  <button
                    type="button"
                    aria-label={`Monter « ${TITRES_BLOCS[b.id]} »`}
                    title="Monter"
                    disabled={i === 0}
                    onClick={() => decalerBloc(b.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Descendre « ${TITRES_BLOCS[b.id]} »`}
                    title="Descendre"
                    disabled={i === affiches.length - 1}
                    onClick={() => decalerBloc(b.id, 1)}
                  >
                    ↓
                  </button>
                  <select
                    aria-label={`Taille de « ${TITRES_BLOCS[b.id]} »`}
                    value={b.taille}
                    onChange={(e) => modifierBloc(b.id, { taille: e.target.value as TailleBloc })}
                  >
                    <option value="petit">Petit</option>
                    <option value="moyen">Moyen</option>
                    <option value="large">Toute la largeur</option>
                  </select>
                  <button
                    type="button"
                    className="accueil-masquer"
                    aria-label={`Masquer « ${TITRES_BLOCS[b.id]} »`}
                    title="Masquer ce bloc"
                    onClick={() => modifierBloc(b.id, { masque: true })}
                  >
                    ✕ Masquer
                  </button>
                </span>
              </div>
            )}
            <div className="accueil-bloc-contenu">{contenus[b.id]}</div>
          </div>
        ))}
        {affiches.length === 0 && (
          <p className="dash2-muet">
            Tous les blocs sont masqués.{' '}
            <button type="button" className="accueil-lien" onClick={() => setEdition(true)}>
              Personnaliser l’accueil
            </button>
          </p>
        )}
      </div>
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
