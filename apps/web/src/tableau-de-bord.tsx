import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Indicateur,
  type Localisation,
  type Moi,
  type PageLocalisation,
  type TableauDeBord,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';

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
  vue: VueDashboard;
  filtres?: Record<string, string>;
};

export type TableauDeBordEnrichi = TableauDeBord & {
  profil?: string;
  donneesAu?: string;
  repartitions?: {
    parFamille: { code: string; libelle: string; valeur: string; nombre: string }[];
    parSite: { code: string; libelle: string; valeur: string; nombre: string }[];
  };
  evolution?: { exercice: string; valeurBrute: string; vnc: string }[];
};

type ProfilUi = 'PATRIMOINE' | 'DIRECTION' | 'FINANCES' | 'MAINTENANCE';

interface Proprietes {
  entiteId: string;
  moi: Moi;
  nbTaches: number;
  nonLues: number;
  permissions: string[];
  onNaviguer: (nav: NavigationDashboard) => void;
}

const FORMATEUR = new Intl.NumberFormat('fr-FR');

const PROFILS_DISPO: { code: ProfilUi; libelle: string }[] = [
  { code: 'PATRIMOINE', libelle: 'Patrimoine' },
  { code: 'DIRECTION', libelle: 'Direction' },
  { code: 'FINANCES', libelle: 'Finances' },
  { code: 'MAINTENANCE', libelle: 'Maintenance' },
];

/** Tableau de bord US-100 — widgets cliquables, filtres, alertes, export PDF. */
export function TableauDeBordPage({ entiteId, moi, nbTaches, nonLues, permissions, onNaviguer }: Proprietes) {
  const profilDefaut = useMemo(() => profilParDefaut(moi), [moi]);
  const [profil, setProfil] = useState<ProfilUi>(profilDefaut);
  const [siteId, setSiteId] = useState('');
  const [exercice, setExercice] = useState(String(new Date().getFullYear()));
  const [sites, setSites] = useState<Localisation[]>([]);
  const [tableau, setTableau] = useState<TableauDeBordEnrichi | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  useEffect(() => {
    void appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&statut=ACTIF', {
      entiteId,
    })
      .then((page) => {
        setSites(((page.donnees as Localisation[]) ?? []).filter((l) => l.niveau === 'SITE'));
      })
      .catch(() => setSites([]));
  }, [entiteId]);

  const charger = useCallback(async () => {
    setChargement(true);
    setMessage(null);
    try {
      const params = new URLSearchParams({ profil });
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
  }, [entiteId, profil, siteId, exercice]);

  useEffect(() => {
    void charger();
  }, [charger]);

  function ouvrirLien(lien?: string | null) {
    const nav = parserLienSigp(lien);
    if (nav) onNaviguer(nav);
  }

  async function exporterPdf() {
    setMessage(null);
    try {
      const params = new URLSearchParams({ profil, format: 'pdf' });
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
      a.download = `tableau-de-bord-${profil.toLowerCase()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage('Export PDF impossible.');
    }
  }

  const indicateurs = tableau?.indicateurs ?? [];
  const alertes = tableau?.alertes ?? [];
  const aucunBien = indicateurs.every((i) => i.valeur === '0' || i.valeur === '0.0');

  return (
    <section className="dash">
      <div className="dash-hero">
        <div>
          <h1>Bonjour{moi.nomComplet ? `, ${moi.nomComplet.split(' ')[0]}` : ''}</h1>
          <p>
            Vue d’ensemble {profil.toLowerCase()}
            {tableau?.donneesAu ? ` · données au ${new Date(tableau.donneesAu).toLocaleString('fr-FR')}` : ''}
          </p>
        </div>
        <div className="toolbar">
          {permissions.includes('bien:lire') && (
            <BoutonIcone
              action="voir"
              avecLibelle
              libelle="Voir les biens"
              onClick={() => onNaviguer({ vue: 'biens' })}
            />
          )}
          <BoutonIcone
            action="imprimer"
            avecLibelle
            libelle="Export PDF"
            onClick={() => void exporterPdf()}
          />
        </div>
      </div>

      <div className="dash-filtres ak-card">
        <div className="ak-card-body dash-filtres-grille">
          <label>
            Profil
            <select value={profil} onChange={(e) => setProfil(e.target.value as ProfilUi)}>
              {PROFILS_DISPO.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Site
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">Tous les sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Exercice
            <input
              type="number"
              min={2000}
              max={2100}
              value={exercice}
              onChange={(e) => setExercice(e.target.value)}
            />
          </label>
        </div>
      </div>

      <AlerteFlash message={message} />
      {chargement && <p className="etat">Chargement du tableau de bord…</p>}

      {!chargement && aucunBien && (profil === 'PATRIMOINE' || profil === 'DIRECTION') ? (
        <div className="empty-state">
          <strong>Aucun bien enregistré</strong>
          <span>Commencez par une réception, une reprise ou un import.</span>
        </div>
      ) : null}

      {!chargement && (
        <ul className="indicateurs">
          {indicateurs.map((indicateur) => (
            <li key={indicateur.code}>
              <button
                type="button"
                className="indicateur-cliquable"
                disabled={!indicateur.lien}
                onClick={() => ouvrirLien(indicateur.lien)}
                title={indicateur.lien ? 'Voir le détail' : undefined}
              >
                <span>{indicateur.libelle}</span>
                <strong>
                  {formaterValeur(indicateur)} {indicateur.unite ?? ''}
                </strong>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="dash-grid">
        <div className="dash-card dash-span-8">
          <h2>Raccourcis</h2>
          <div className="quick-actions">
            {permissions.includes('bien:lire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'biens' })}>
                <strong>Biens</strong>
                <span>Parc patrimonial</span>
              </button>
            )}
            {permissions.includes('piece-entree:lire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'pieces-entree' })}>
                <strong>Réceptions</strong>
                <span>Entrées de biens</span>
              </button>
            )}
            {permissions.includes('campagne:lire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'campagnes' })}>
                <strong>Inventaire</strong>
                <span>Campagnes</span>
              </button>
            )}
            {permissions.includes('etat:produire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'rapports' })}>
                <strong>États</strong>
                <span>Exports CSV</span>
              </button>
            )}
            {permissions.includes('assurance:lire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'assurances' })}>
                <strong>Assurances</strong>
                <span>Polices & garanties</span>
              </button>
            )}
            {permissions.includes('exploitation-vehicule:lire') && (
              <button type="button" onClick={() => onNaviguer({ vue: 'reservations' })}>
                <strong>Missions</strong>
                <span>Réservations flotte</span>
              </button>
            )}
            <button type="button" onClick={() => onNaviguer({ vue: 'taches' })}>
              <strong>Tâches</strong>
              <span>{nbTaches} en attente</span>
            </button>
            <button type="button" onClick={() => onNaviguer({ vue: 'notifications' })}>
              <strong>Notifications</strong>
              <span>{nonLues} non lues</span>
            </button>
          </div>

          {(profil === 'DIRECTION' || profil === 'FINANCES') && tableau?.repartitions && (
            <div className="dash-repartitions">
              <h3>Répartition par catégorie</h3>
              <div className="barres-repartition">
                {tableau.repartitions.parFamille.map((s) => (
                  <div key={s.code} className="barre-ligne">
                    <span>
                      {s.libelle} <em>({s.nombre})</em>
                    </span>
                    <div className="barre-track">
                      <div
                        className="barre-fill"
                        style={{ width: `${largeurRelative(s.valeur, tableau.repartitions!.parFamille)}%` }}
                      />
                    </div>
                    <strong>{FORMATEUR.format(Number(s.valeur))} XOF</strong>
                  </div>
                ))}
                {tableau.repartitions.parFamille.length === 0 && (
                  <p className="etat">Aucune répartition disponible.</p>
                )}
              </div>

              <h3>Répartition par site</h3>
              <div className="barres-repartition">
                {tableau.repartitions.parSite.map((s) => (
                  <div key={s.code} className="barre-ligne">
                    <span>
                      {s.libelle} <em>({s.nombre})</em>
                    </span>
                    <div className="barre-track">
                      <div
                        className="barre-fill barre-fill-alt"
                        style={{ width: `${largeurRelative(s.valeur, tableau.repartitions!.parSite)}%` }}
                      />
                    </div>
                    <strong>{FORMATEUR.format(Number(s.valeur))} XOF</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(profil === 'DIRECTION' || profil === 'FINANCES') && tableau?.evolution && (
            <div className="dash-evolution">
              <h3>Évolution sur 5 exercices</h3>
              <table className="tableau org-table">
                <thead>
                  <tr>
                    <th>Exercice</th>
                    <th>Valeur brute</th>
                    <th>VNC</th>
                  </tr>
                </thead>
                <tbody>
                  {tableau.evolution.map((p) => (
                    <tr key={p.exercice}>
                      <td>
                        <code>{p.exercice}</code>
                      </td>
                      <td>{FORMATEUR.format(Number(p.valeurBrute))} XOF</td>
                      <td>{FORMATEUR.format(Number(p.vnc))} XOF</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="dash-card dash-span-4">
          <h2>Alertes</h2>
          {alertes.length === 0 ? (
            <p className="etat">Aucune alerte active.</p>
          ) : (
            <ul className="alert-list">
              {alertes.map((alerte, index) => (
                <li key={`${alerte.code ?? 'a'}-${index}`}>
                  <button type="button" className="alerte-lien" onClick={() => ouvrirLien(alerte.lien)}>
                    <div>
                      <strong>{alerte.message ?? alerte.code ?? 'Alerte'}</strong>
                      {alerte.nombre != null && <span>{alerte.nombre} occurrence(s)</span>}
                    </div>
                    <span className="badge badge-warn">Suivi</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function formaterValeur(indicateur: Indicateur): string {
  const n = Number(indicateur.valeur);
  if (Number.isNaN(n)) return indicateur.valeur;
  if (indicateur.unite === '%') return FORMATEUR.format(n);
  return FORMATEUR.format(n);
}

function largeurRelative(valeur: string, segments: { valeur: string }[]): number {
  const max = Math.max(...segments.map((s) => Number(s.valeur) || 0), 1);
  return Math.max(4, Math.round((100 * (Number(valeur) || 0)) / max));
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
    const vue = url.pathname.replace(/^\//, '') as VueDashboard;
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
