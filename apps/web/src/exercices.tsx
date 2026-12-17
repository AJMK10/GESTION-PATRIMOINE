import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type DemandeReouverture,
  type Exercice,
  type PageExercice,
  type PagePeriode,
  type Periode,
  type TacheAsynchrone,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutGerer: boolean;
  peutCloturer?: boolean;
  peutDemanderReouverture?: boolean;
  peutDemanderClotureExercice?: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/** Exercices comptables (US-050 / US-058) — suite export ERP. */
export function Exercices({
  entiteId,
  peutGerer,
  peutCloturer = false,
  peutDemanderReouverture = false,
  peutDemanderClotureExercice = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [exercices, setExercices] = useState<Exercice[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [selection, setSelection] = useState<Exercice | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [annee, setAnnee] = useState(String(new Date().getFullYear() + 1));

  const charger = useCallback(async () => {
    const page = await appeler<PageExercice>('/api/v1/exercices?taille=50', { entiteId });
    setExercices((page.donnees as Exercice[] | undefined) ?? []);
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useActualisation(charger);

  async function ouvrir(ex: Exercice) {
    setSelection(ex);
    setMessage(null);
    const page = await appeler<PagePeriode>(`/api/v1/exercices/${ex.id}/periodes`, { entiteId });
    setPeriodes((page.donnees as Periode[] | undefined) ?? []);
  }

  useEffect(() => {
    const code = filtresInitiaux?.exercice;
    if (!code || exercices.length === 0) return;
    const cible = exercices.find((e) => e.code === code || e.id === code);
    if (cible) void ouvrir(cible);
  }, [filtresInitiaux?.exercice, exercices]);

  useEffect(() => {
    if (selection || exercices.length === 0) return;
    const ouvert = exercices.find((e) => e.statut === 'OUVERT') ?? exercices[0];
    if (ouvert) void ouvrir(ouvert);
  }, [exercices]);

  async function cloturer(p: Periode) {
    setMessage(null);
    try {
      await appeler<Periode>(`/api/v1/periodes/${p.id}/cloture`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${p.version}"`,
        corps: {},
      });
      if (selection) await ouvrir(selection);
      setMessage(
        `Période ${p.libelle} clôturée — suite export ERP et états déjà produits pour cette période.`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Clôture refusée.');
    }
  }

  async function demanderReouverture(p: Periode) {
    setMessage(null);
    const motif = window.prompt('Motif de réouverture (obligatoire) :', 'Correction facture tardive');
    if (!motif || motif.trim().length < 3) {
      setMessage('Motif trop court.');
      return;
    }
    try {
      const demande = await appeler<DemandeReouverture>(`/api/v1/periodes/${p.id}/reouvertures`, {
        entiteId,
        method: 'POST',
        corps: { motif: motif.trim() },
      });
      setMessage(`Demande ${demande.id.slice(0, 8)}… créée (statut ${demande.statut}).`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Réouverture refusée.');
    }
  }

  async function creer() {
    setMessage(null);
    try {
      const exercice = await appeler<Exercice>('/api/v1/exercices', {
        entiteId,
        method: 'POST',
        corps: {
          code: annee,
          dateDebut: `${annee}-01-01`,
          dateFin: `${annee}-12-31`,
        },
      });
      await charger();
      await ouvrir(exercice);
      setModalOuvert(false);
      setMessage(`Exercice ${exercice.code} créé (${exercice.nombrePeriodes} périodes).`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    }
  }

  async function demanderClotureAnnuelle(ex: Exercice) {
    setMessage(null);
    try {
      const tache = await appeler<TacheAsynchrone>(`/api/v1/exercices/${ex.id}/cloture`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${ex.version}"`,
        corps: {},
      });
      setMessage(`Clôture annuelle demandée (tâche ${tache.statut}).`);
      await charger();
      const pageEx = await appeler<PageExercice>('/api/v1/exercices?taille=50', { entiteId });
      const rafraichi = ((pageEx.donnees as Exercice[] | undefined) ?? []).find((e) => e.id === ex.id);
      if (rafraichi) await ouvrir(rafraichi);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Clôture annuelle refusée.');
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Exercices & périodes</h1>
            <p>Exercices comptables et leurs périodes : point de départ de la comptabilité.</p>
          </div>
          {peutGerer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvel exercice"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Suite :{' '}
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
                onClick={() => onNaviguer('dotations')}
              >
                Amortissements
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('ecritures')}
              >
                Écritures / lots
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('rapports', { code: 'E02' })}
              >
                États E02
              </button>
              {' — clôturer la période après export ERP.'}
            </p>
          )}

          {exercices.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun exercice</strong>
              <span>Créez un exercice comptable pour générer les périodes (ex. année en cours).</span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvel exercice"
                  onClick={() => setModalOuvert(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Début</th>
                    <th>Fin</th>
                    <th>Statut</th>
                    <th>Périodes</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {exercices.map((e) => (
                    <tr key={e.id} className={selection?.id === e.id ? 'ligne-active' : undefined}>
                      <td>
                        <code>{e.code}</code>
                      </td>
                      <td>{e.dateDebut}</td>
                      <td>{e.dateFin}</td>
                      <td>
                        <span className="badge">{e.statut}</span>
                      </td>
                      <td>{e.nombrePeriodes ?? '—'}</td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions exercice ${e.code}`}>
                          <BoutonIcone
                            action="voir"
                            title="Voir les périodes"
                            onClick={() => void ouvrir(e)}
                          />
                          {peutDemanderClotureExercice && e.statut === 'OUVERT' && (
                            <BoutonIcone
                              action="valider"
                              title="Demander la clôture annuelle"
                              onClick={() => void demanderClotureAnnuelle(e)}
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

          {selection && (
            <>
              <h3 style={{ marginTop: '1.5rem' }}>Périodes — {selection.code}</h3>
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>N°</th>
                      <th>Libellé</th>
                      <th>Début</th>
                      <th>Fin</th>
                      <th>Statut</th>
                      <th className="col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodes.map((p) => (
                      <tr key={p.id} className={p.statut === 'OUVERTE' ? 'ligne-active' : undefined}>
                        <td>{p.numero}</td>
                        <td>{p.libelle}</td>
                        <td>{p.dateDebut}</td>
                        <td>{p.dateFin}</td>
                        <td>
                          <span className="badge">{p.statut}</span>
                        </td>
                        <td className="col-actions">
                          <div
                            className="org-actions"
                            role="group"
                            aria-label={`Actions période ${p.libelle}`}
                          >
                            {peutCloturer && p.statut === 'OUVERTE' && (
                              <BoutonIcone
                                action="valider"
                                title="Clôturer"
                                avecLibelle
                                libelle="Clôturer"
                                onClick={() => void cloturer(p)}
                              />
                            )}
                            {peutDemanderReouverture && p.statut === 'CLOTUREE' && (
                              <BoutonIcone
                                action="reactiver"
                                title="Rouvrir"
                                onClick={() => void demanderReouverture(p)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvel exercice"
        sousTitre="Création de l’exercice comptable et de ses périodes"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void creer();
          }}
        >
          <label>
            Année
            <input value={annee} onChange={(e) => setAnnee(e.target.value)} required />
          </label>
          <BoutonIcone action="ajouter" avecLibelle libelle="Créer l’exercice" type="submit" />
        </form>
      </Modal>
    </div>
  );
}
