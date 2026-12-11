import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Agent,
  type ApercuPanier,
  type Localisation,
  type PageAgent,
  type PageLocalisation,
  type Panier,
  type ResultatConversionPanier,
} from './api.js';
import { AlerteFlash } from './flash.js';

type Proprietes = {
  entiteId: string;
};

type OperationPanier = 'AFFECTATION' | 'TRANSFERT' | 'RESTITUTION' | 'IMPRESSION_ETIQUETTES';

/** Panier de mouvements par scan (US-045). */
export function PanierMouvements({ entiteId }: Proprietes) {
  const [panier, setPanier] = useState<Panier | null>(null);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [apercu, setApercu] = useState<ApercuPanier | null>(null);
  const [agents, setAgents] = useState<{ id: string; libelle: string }[]>([]);
  const [locaux, setLocaux] = useState<{ id: string; libelle: string }[]>([]);
  const [agentId, setAgentId] = useState('');
  const [localId, setLocalId] = useState('');
  const [dateEffet, setDateEffet] = useState(new Date().toISOString().slice(0, 10));
  const [operation, setOperation] = useState<OperationPanier>('AFFECTATION');

  const charger = useCallback(async () => {
    const p = await appeler<Panier>('/api/v1/paniers/courant', { entiteId });
    setPanier(p);
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement panier impossible.');
    });
    void appeler<PageAgent>('/api/v1/referentiels/agents?taille=100&statut=ACTIF', { entiteId })
      .then((page) => {
        const liste =
          (page.donnees as Agent[] | undefined)?.map((a) => ({
            id: a.id,
            libelle: `${a.prenoms ?? ''} ${a.nom ?? ''}`.trim() || a.matricule || a.id,
          })) ?? [];
        setAgents(liste);
        if (liste[0]) setAgentId(liste[0].id);
      })
      .catch(() => undefined);
    void appeler<PageLocalisation>(
      '/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF',
      { entiteId },
    )
      .then((page) => {
        const liste =
          (page.donnees as Localisation[] | undefined)?.map((l) => ({
            id: l.id,
            libelle: l.libelle ?? l.code ?? l.id,
          })) ?? [];
        setLocaux(liste);
        if (liste[0]) setLocalId(liste[0].id);
      })
      .catch(() => undefined);
  }, [charger, entiteId]);

  async function ajouter() {
    if (!code.trim()) return;
    setEnCours(true);
    setMessage(null);
    setApercu(null);
    try {
      const p = await appeler<Panier>('/api/v1/paniers/courant/lignes', {
        entiteId,
        method: 'POST',
        corps: { codeBien: code.trim() },
      });
      setPanier(p);
      setCode('');
      setMessage('Bien ajouté au panier.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Ajout refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(bienId: string) {
    setEnCours(true);
    setMessage(null);
    try {
      const p = await appeler<Panier>(`/api/v1/paniers/courant/lignes/${bienId}`, {
        entiteId,
        method: 'DELETE',
      });
      setPanier(p);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Retrait refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function vider() {
    setEnCours(true);
    setMessage(null);
    setApercu(null);
    try {
      const p = await appeler<Panier>('/api/v1/paniers/courant/vidage', {
        entiteId,
        method: 'POST',
        corps: {},
      });
      setPanier(p);
      setMessage('Panier vidé.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Vidage refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function controler() {
    setEnCours(true);
    setMessage(null);
    try {
      const a = await appeler<ApercuPanier>('/api/v1/paniers/courant/apercu', {
        entiteId,
        method: 'POST',
        corps: { operation },
      });
      setApercu(a);
      setMessage(`${a.eligibles ?? 0} éligible(s), ${a.nonEligibles ?? 0} exclu(s).`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Aperçu refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function convertir() {
    if (operation === 'AFFECTATION' && (!agentId || !localId)) {
      setMessage('Détenteur et localisation obligatoires.');
      return;
    }
    if ((operation === 'TRANSFERT' || operation === 'RESTITUTION') && !localId) {
      setMessage('Localisation de destination / retour obligatoire.');
      return;
    }
    setEnCours(true);
    setMessage(null);
    try {
      const entete =
        operation === 'AFFECTATION'
          ? {
              typeAffectation: 'INDIVIDUELLE',
              detenteur: { type: 'AGENT', id: agentId },
              localisationId: localId,
              dateEffet,
              etatConstate: 'BON',
              modeSignature: 'PAPIER_SCANNE',
              motif: 'Affectation depuis panier',
            }
          : operation === 'TRANSFERT'
            ? {
                localisationId: localId,
                dateEffet,
                etatConstate: 'BON',
                motif: 'Transfert depuis panier',
              }
            : operation === 'RESTITUTION'
              ? {
                  localisationRetourId: localId,
                  localisationId: localId,
                  dateEffet,
                  etatConstate: 'BON',
                  constat: 'RESTITUE',
                  motif: 'Restitution depuis panier',
                }
              : { dateEffet, localisationId: localId || undefined };
      const resultat = await appeler<ResultatConversionPanier>('/api/v1/paniers/courant/conversion', {
        entiteId,
        method: 'POST',
        cleIdempotence: crypto.randomUUID(),
        corps: {
          operation,
          exclureNonEligibles: true,
          entete,
        },
      });
      await charger();
      setApercu(null);
      setMessage(
        operation === 'IMPRESSION_ETIQUETTES'
          ? `Lot d’impression prêt (${lignes.length} bien(s)).`
          : `Ressource créée : ${resultat.ressourceType} ${resultat.ressourceId}`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Conversion refusée.');
    } finally {
      setEnCours(false);
    }
  }

  const lignes = panier?.lignes ?? [];

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Panier de mouvements</h1>
            <p>
              Scannez ou saisissez des codes, vérifiez leur éligibilité, puis générez le procès-verbal de
              mouvement.
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <form
            className="filtre-ligne"
            onSubmit={(e) => {
              e.preventDefault();
              void ajouter();
            }}
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Code bien ou étiquette"
              aria-label="Code bien"
            />
            <button type="submit" className="bouton" disabled={enCours}>
              Ajouter
            </button>
            <button
              type="button"
              className="bouton bouton-secondaire"
              disabled={enCours}
              onClick={() => void vider()}
            >
              Vider
            </button>
          </form>

          {!panier ? (
            <p className="etat">Chargement…</p>
          ) : lignes.length === 0 ? (
            <div className="empty-state">
              <strong>Panier vide</strong>
              <span>Scannez ou saisissez un code bien pour démarrer une opération.</span>
            </div>
          ) : (
            <table className="tableau tableau-hover">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Libellé</th>
                  <th>Statut</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lignes.map((l) => (
                  <tr key={l.bienId}>
                    <td>
                      <code>{l.codeBien}</code>
                    </td>
                    <td>{l.libelle ?? '—'}</td>
                    <td>
                      <span className="badge">{l.statut ?? '—'}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        disabled={enCours}
                        onClick={() => void retirer(l.bienId)}
                      >
                        Retirer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3 style={{ marginTop: '1.5rem' }}>Conversion</h3>
          <div className="filtre-ligne">
            <select
              value={operation}
              onChange={(e) => {
                setOperation(e.target.value as OperationPanier);
                setApercu(null);
              }}
              aria-label="Opération"
            >
              <option value="AFFECTATION">Affectation</option>
              <option value="TRANSFERT">Transfert</option>
              <option value="RESTITUTION">Restitution</option>
              <option value="IMPRESSION_ETIQUETTES">Impression étiquettes</option>
            </select>
            {(operation === 'AFFECTATION' || operation === 'TRANSFERT' || operation === 'RESTITUTION') && (
              <>
                {operation === 'AFFECTATION' && (
                  <select value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label="Détenteur">
                    {agents.length === 0 && <option value="">Aucun agent</option>}
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.libelle}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={localId}
                  onChange={(e) => setLocalId(e.target.value)}
                  aria-label="Localisation"
                >
                  {locaux.length === 0 && <option value="">Aucun local</option>}
                  {locaux.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.libelle}
                    </option>
                  ))}
                </select>
                <input type="date" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} />
              </>
            )}
            <button
              type="button"
              className="bouton bouton-secondaire"
              disabled={enCours || lignes.length === 0}
              onClick={() => void controler()}
            >
              Aperçu
            </button>
            <button
              type="button"
              className="bouton"
              disabled={enCours || lignes.length === 0}
              onClick={() => void convertir()}
            >
              Convertir
            </button>
          </div>

          {apercu && (
            <ul>
              {apercu.resultats.map((r) => (
                <li key={r.bienId}>
                  {r.bienId.slice(0, 8)}… —{' '}
                  {r.eligible ? 'éligible' : `exclu (${r.code ?? r.message ?? '—'})`}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
