import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Exercice,
  type PageExercice,
  type PagePeriode,
  type PageTraitementDotation,
  type Periode,
  type TacheAsynchrone,
  type TraitementDotation,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutCreer: boolean;
  peutValider?: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/** Traitements de dotation (US-053) — suite révision de durée / plan actuel. */
export function TraitementsDotation({
  entiteId,
  peutCreer,
  peutValider = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [traitements, setTraitements] = useState<TraitementDotation[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [periodeId, setPeriodeId] = useState(filtresInitiaux?.periodeId ?? '');
  const [mode, setMode] = useState<'SIMULATION' | 'DEFINITIF'>('SIMULATION');
  const [granularite, setGranularite] = useState<'MOIS' | 'TRIMESTRE' | 'ANNEE'>('MOIS');
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [cibleId, setCibleId] = useState<string | null>(filtresInitiaux?.traitementId ?? null);

  const charger = useCallback(async () => {
    const page = await appeler<PageTraitementDotation>('/api/v1/traitements-dotation?taille=50', {
      entiteId,
    });
    setTraitements((page.donnees as TraitementDotation[] | undefined) ?? []);
  }, [entiteId]);

  const chargerPeriodes = useCallback(async () => {
    const pageEx = await appeler<PageExercice>('/api/v1/exercices?taille=20', { entiteId });
    const exercices = (pageEx.donnees as Exercice[] | undefined) ?? [];
    const ouvert = exercices.find((e) => e.statut === 'OUVERT') ?? exercices[0];
    if (!ouvert) {
      setPeriodes([]);
      return;
    }
    const pageP = await appeler<PagePeriode>(`/api/v1/exercices/${ouvert.id}/periodes`, { entiteId });
    const liste = (pageP.donnees as Periode[] | undefined) ?? [];
    setPeriodes(liste);
    setPeriodeId((prev) => {
      if (prev) return prev;
      if (filtresInitiaux?.periodeId) return filtresInitiaux.periodeId;
      const ouverte = liste.find((p) => p.statut === 'OUVERTE');
      return ouverte?.id ?? liste[liste.length - 1]?.id ?? '';
    });
  }, [entiteId, filtresInitiaux?.periodeId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void chargerPeriodes().catch(() => undefined);
  }, [charger, chargerPeriodes]);

  useEffect(() => {
    if (filtresInitiaux?.traitementId) setCibleId(filtresInitiaux.traitementId);
    if (filtresInitiaux?.periodeId) setPeriodeId(filtresInitiaux.periodeId);
  }, [filtresInitiaux?.traitementId, filtresInitiaux?.periodeId]);

  useEffect(() => {
    if (!cibleId || traitements.length === 0) return;
    document.getElementById(`dotation-${cibleId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [cibleId, traitements]);

  useActualisation(charger);

  async function lancer() {
    setMessage(null);
    if (!periodeId) {
      setMessage('Choisissez une période.');
      return;
    }
    setEnCours(true);
    try {
      let tache = await appeler<TacheAsynchrone>('/api/v1/traitements-dotation', {
        entiteId,
        method: 'POST',
        corps: {
          mode,
          granularite,
          periodeId,
          typePlans: ['COMPTABLE'],
        },
      });
      for (let i = 0; i < 10 && !tache.resultat?.ressourceId; i++) {
        await new Promise((r) => setTimeout(r, 500));
        tache = await appeler<TacheAsynchrone>(`/api/v1/taches-asynchrones/${tache.id}`, {
          entiteId,
        });
        if (tache.statut === 'ECHOUEE' || tache.statut === 'TERMINEE') break;
      }
      const id = tache.resultat?.ressourceId;
      if (id) setCibleId(id);
      await charger();
      setMessage(
        tache.statut === 'ECHOUEE'
          ? `Échec : ${tache.probleme?.detail ?? tache.message ?? 'erreur'}`
          : mode === 'SIMULATION'
            ? 'Simulation terminée — lancez un définitif puis validation DPAT (k.traore).'
            : 'Définitif à valider (DPAT ≠ lanceur, SoD).',
      );
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Lancement refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function valider(t: TraitementDotation) {
    setMessage(null);
    try {
      const apres = await appeler<TraitementDotation>(`/api/v1/traitements-dotation/${t.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${t.version ?? 0}"`,
        corps: {},
      });
      setMessage(
        `Comptabilisé ${apres.numero ?? apres.id} — écritures DOTATION générées. Suite : Écritures → lot CSV.`,
      );
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Validation refusée (SoD ?).');
    }
  }

  const aValider = traitements.find((t) => t.statut === 'A_VALIDER');

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Amortissements</h1>
            <p>
              Calcul des amortissements de l’exercice ouvert : simulation, puis calcul définitif et validation
              avant génération des écritures.
            </p>
          </div>
          {peutCreer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle={enCours ? 'Calcul…' : `Lancer ${mode === 'SIMULATION' ? 'simulation' : 'définitif'}`}
              onClick={() => void lancer()}
              disabled={!periodeId}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Parcours :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('exercices')}
              >
                Exercices
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('valorisation')}
              >
                Valorisation / plans
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('ecritures')}
              >
                Écritures
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('rapports', { code: 'E04' })}
              >
                État E04
              </button>
              {aValider && peutValider && <> — {aValider.numero ?? 'DOT'} à valider (compte DPAT).</>}
            </p>
          )}

          {periodes.length === 0 && (
            <div className="empty-state">
              <strong>Aucune période ouverte</strong>
              <span>Ouvrez ou créez un exercice comptable avant de calculer les amortissements.</span>
              {onNaviguer && (
                <BoutonIcone
                  action="ouvrir"
                  avecLibelle
                  libelle="Aller aux Exercices"
                  onClick={() => onNaviguer('exercices')}
                />
              )}
            </div>
          )}

          {peutCreer && periodes.length > 0 && (
            <div className="toolbar-inline" style={{ marginBottom: '1rem' }}>
              <label>
                Période
                <select value={periodeId} onChange={(e) => setPeriodeId(e.target.value)}>
                  {periodes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.libelle} ({p.statut})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Mode
                <select value={mode} onChange={(e) => setMode(e.target.value as 'SIMULATION' | 'DEFINITIF')}>
                  <option value="SIMULATION">Simulation</option>
                  <option value="DEFINITIF">Définitif</option>
                </select>
              </label>
              <label>
                Granularité
                <select
                  value={granularite}
                  onChange={(e) => setGranularite(e.target.value as 'MOIS' | 'TRIMESTRE' | 'ANNEE')}
                >
                  <option value="MOIS">Mois</option>
                  <option value="TRIMESTRE">Trimestre</option>
                  <option value="ANNEE">Année (jusqu’à la période)</option>
                </select>
              </label>
            </div>
          )}

          {traitements.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun traitement</strong>
              <span>
                Prérequis : exercice ouvert + plan d’amortissement ACTIF. Lancez une simulation puis un
                définitif, validation DPAT (≠ lanceur).
              </span>
              {onNaviguer && (
                <BoutonIcone
                  action="ouvrir"
                  avecLibelle
                  libelle="Vérifier Valorisation / plans"
                  onClick={() => onNaviguer('valorisation')}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Mode</th>
                    <th>Plans</th>
                    <th>Biens</th>
                    <th>Total</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {traitements.map((t) => (
                    <tr
                      key={t.id}
                      id={`dotation-${t.id}`}
                      className={t.id === cibleId || t.statut === 'A_VALIDER' ? 'ligne-active' : undefined}
                    >
                      <td>
                        <code className="org-code">{t.numero ?? t.id.slice(0, 8)}</code>
                      </td>
                      <td>{t.mode}</td>
                      <td>{(t.typePlans ?? []).join(', ')}</td>
                      <td>{t.nombreBiens ?? '—'}</td>
                      <td>{t.totalDotations ?? '—'}</td>
                      <td>
                        <span className="badge">{t.statut}</span>
                      </td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions ${t.numero ?? t.id}`}>
                          {peutValider && t.statut === 'A_VALIDER' && (
                            <BoutonIcone
                              action="valider"
                              avecLibelle
                              libelle="Valider DPAT"
                              onClick={() => void valider(t)}
                            />
                          )}
                          {t.statut === 'COMPTABILISE' && onNaviguer && (
                            <BoutonIcone
                              action="voir"
                              title="Écritures"
                              onClick={() => onNaviguer('ecritures')}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
