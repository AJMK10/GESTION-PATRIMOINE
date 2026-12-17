import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Exercice,
  type PageExercice,
  type RapprochementComptable,
  type TacheAsynchrone,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutExecuter: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

const BALANCE_DEMO = [
  'compte;solde',
  '14;-2400000.00',
  '23;189000000.00',
  '2441;67610000.00',
  '401;-254210000.00',
].join('\n');

/** Rapprochement SIGP / balance ERP (US-059) — suite clôture / export. */
export function Rapprochements({ entiteId, peutExecuter, filtresInitiaux, onNaviguer }: Proprietes) {
  const [exercices, setExercices] = useState<Exercice[]>([]);
  const [exerciceId, setExerciceId] = useState(filtresInitiaux?.exerciceId ?? '');
  const [dateArrete, setDateArrete] = useState(
    filtresInitiaux?.dateArrete ?? new Date().toISOString().slice(0, 10),
  );
  const [csv, setCsv] = useState(BALANCE_DEMO);
  const [rapprochement, setRapprochement] = useState<RapprochementComptable | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [justifCompte, setJustifCompte] = useState('');
  const [justifTexte, setJustifTexte] = useState('Écart temporaire — lot ERP en cours d’intégration');

  const chargerExercices = useCallback(async () => {
    const page = await appeler<PageExercice>('/api/v1/exercices?taille=50', { entiteId });
    const liste = (page.donnees as Exercice[] | undefined) ?? [];
    setExercices(liste);
    setExerciceId(
      (prev) =>
        prev ||
        filtresInitiaux?.exerciceId ||
        liste.find((e) => e.statut === 'OUVERT')?.id ||
        liste[0]?.id ||
        '',
    );
  }, [entiteId, filtresInitiaux?.exerciceId]);

  useEffect(() => {
    void chargerExercices().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement exercices impossible.');
    });
  }, [chargerExercices]);

  const chargerDetail = useCallback(
    async (id: string) => {
      const r = await appeler<RapprochementComptable>(`/api/v1/rapprochements-comptables/${id}`, {
        entiteId,
      });
      setRapprochement(r);
      return r;
    },
    [entiteId],
  );

  useEffect(() => {
    const id = filtresInitiaux?.rapprochementId;
    if (!id) return;
    void chargerDetail(id).catch(() => undefined);
  }, [filtresInitiaux?.rapprochementId, chargerDetail]);

  useActualisation(() => {
    if (!rapprochement?.id) return;
    void chargerDetail(rapprochement.id).catch(() => undefined);
  });

  async function lancer() {
    setMessage(null);
    if (!exerciceId) {
      setMessage('Choisissez un exercice.');
      return;
    }
    if (!csv.trim()) {
      setMessage('Balance CSV requise.');
      return;
    }
    setEnCours(true);
    try {
      let tache = await appeler<TacheAsynchrone>(
        `/api/v1/rapprochements-comptables?exerciceId=${encodeURIComponent(exerciceId)}&dateArrete=${encodeURIComponent(dateArrete)}`,
        {
          entiteId,
          method: 'POST',
          corps: { csv },
        },
      );
      for (let i = 0; i < 8 && !tache.resultat?.ressourceId; i++) {
        await new Promise((r) => setTimeout(r, 500));
        tache = await appeler<TacheAsynchrone>(`/api/v1/taches-asynchrones/${tache.id}`, { entiteId });
        if (tache.statut === 'ECHOUEE' || tache.statut === 'TERMINEE') break;
      }
      const id = tache.resultat?.ressourceId;
      if (!id) {
        setMessage(
          tache.statut === 'ECHOUEE'
            ? `Rapprochement échoué : ${tache.probleme?.detail ?? tache.message ?? 'erreur'}`
            : 'Tâche lancée sans ressource — réessayez.',
        );
        return;
      }
      await chargerDetail(id);
      setMessage(
        'Rapprochement calculé — justifiez les écarts si besoin, puis soumettez (GEST) / validez (DAF).',
      );
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Lancement impossible.');
    } finally {
      setEnCours(false);
    }
  }

  async function justifier() {
    if (!rapprochement || !justifCompte.trim()) {
      setMessage('Compte à justifier requis.');
      return;
    }
    setMessage(null);
    try {
      const apres = await appeler<RapprochementComptable>(
        `/api/v1/rapprochements-comptables/${rapprochement.id}/justifications/${encodeURIComponent(justifCompte.trim())}`,
        {
          entiteId,
          method: 'PUT',
          ifMatch: `"${rapprochement.version ?? 0}"`,
          corps: { justification: justifTexte.trim() },
        },
      );
      setRapprochement(apres);
      setMessage(`Justification enregistrée pour ${justifCompte}.`);
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Justification refusée.');
    }
  }

  async function soumettre() {
    if (!rapprochement) return;
    setMessage(null);
    try {
      const apres = await appeler<RapprochementComptable>(
        `/api/v1/rapprochements-comptables/${rapprochement.id}/soumission`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${rapprochement.version ?? 0}"`,
          corps: {},
        },
      );
      setRapprochement(apres);
      setMessage('Soumis — validation DAF (m.ouedraogo), SoD.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Soumission refusée.');
    }
  }

  async function valider() {
    if (!rapprochement) return;
    setMessage(null);
    try {
      const apres = await appeler<RapprochementComptable>(
        `/api/v1/rapprochements-comptables/${rapprochement.id}/validation`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${rapprochement.version ?? 0}"`,
          corps: {},
        },
      );
      setRapprochement(apres);
      setMessage('Rapprochement validé — continuité comptable bouclée (export → clôture → balance).');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Validation refusée (SoD ?).');
    }
  }

  async function rejeter() {
    if (!rapprochement) return;
    const motif = window.prompt('Motif de rejet :', 'Écarts non justifiés');
    if (!motif?.trim()) return;
    setMessage(null);
    try {
      const apres = await appeler<RapprochementComptable>(
        `/api/v1/rapprochements-comptables/${rapprochement.id}/rejet`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${rapprochement.version ?? 0}"`,
          corps: { motif: motif.trim() },
        },
      );
      setRapprochement(apres);
      setMessage('Rapprochement rejeté.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Rejet refusé.');
    }
  }

  const lignes = rapprochement?.lignes ?? [];
  const ecarts = lignes.filter((l) => Number(l.ecart) !== 0);

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Rapprochement comptable</h1>
            <p>Comparaison de la balance comptable avec les soldes du patrimoine, après clôture.</p>
          </div>
          {peutExecuter && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle={enCours ? 'Calcul…' : 'Lancer le rapprochement'}
              onClick={() => void lancer()}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Amont :{' '}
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
                onClick={() => onNaviguer('ecritures')}
              >
                Écritures / lots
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
                onClick={() => onNaviguer('campagnes')}
              >
                Campagnes inventaire
              </button>
            </p>
          )}

          {peutExecuter && (
            <div className="formulaire" style={{ marginBottom: '1.25rem' }}>
              <div className="toolbar-inline">
                <label>
                  Exercice
                  <select value={exerciceId} onChange={(e) => setExerciceId(e.target.value)}>
                    {exercices.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.code} ({e.statut})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Date d’arrêté
                  <input type="date" value={dateArrete} onChange={(e) => setDateArrete(e.target.value)} />
                </label>
              </div>
              <label>
                Balance ERP (CSV compte;solde)
                <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={6} />
              </label>
            </div>
          )}

          {!rapprochement ? (
            <div className="empty-state">
              <strong>Aucun rapprochement affiché</strong>
              <span>
                Après export du lot et clôture de période : importez la balance ERP et lancez le calcul.
              </span>
            </div>
          ) : (
            <>
              <p>
                Statut <span className="badge">{rapprochement.statut}</span>
                {' · '}
                arrêté {rapprochement.dateArrete}
                {' · '}
                {lignes.length} compte(s), {ecarts.length} écart(s)
              </p>

              <div className="actions-groupe" style={{ marginBottom: '1rem' }}>
                {peutExecuter && rapprochement.statut === 'EN_COURS' && (
                  <BoutonIcone
                    action="ouvrir"
                    avecLibelle
                    libelle="Soumettre"
                    onClick={() => void soumettre()}
                  />
                )}
                {peutExecuter && rapprochement.statut === 'SOUMIS' && (
                  <>
                    <BoutonIcone
                      action="valider"
                      avecLibelle
                      libelle="Valider DAF"
                      onClick={() => void valider()}
                    />
                    <BoutonIcone
                      action="supprimer"
                      avecLibelle
                      libelle="Rejeter"
                      onClick={() => void rejeter()}
                    />
                  </>
                )}
              </div>

              {peutExecuter && rapprochement.statut === 'EN_COURS' && ecarts.length > 0 && (
                <div className="toolbar-inline" style={{ marginBottom: '1rem' }}>
                  <label>
                    Compte à justifier
                    <select value={justifCompte} onChange={(e) => setJustifCompte(e.target.value)}>
                      <option value="">—</option>
                      {ecarts.map((l) => (
                        <option key={l.compte} value={l.compte}>
                          {l.compte} (écart {l.ecart})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Justification
                    <input value={justifTexte} onChange={(e) => setJustifTexte(e.target.value)} />
                  </label>
                  <BoutonIcone
                    action="modifier"
                    avecLibelle
                    libelle="Justifier"
                    onClick={() => void justifier()}
                  />
                </div>
              )}

              <div className="table-wrap">
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>Compte</th>
                      <th>Solde SIGP</th>
                      <th>Solde balance</th>
                      <th>Écart</th>
                      <th>Justification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map((l) => (
                      <tr key={l.compte} className={Number(l.ecart) !== 0 ? 'ligne-active' : undefined}>
                        <td>
                          <code className="org-code">{l.compte}</code>
                        </td>
                        <td>{l.soldeSigp}</td>
                        <td>{l.soldeBalance}</td>
                        <td>
                          <strong>{l.ecart}</strong>
                        </td>
                        <td>{l.justification ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
