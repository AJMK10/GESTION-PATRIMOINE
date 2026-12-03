import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Agent,
  type CampagneInventaire,
  type Localisation,
  type PageAgent,
  type PageLocalisation,
  type PageZoneInventaire,
  type PropositionZone,
  type ZoneInventaire,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';

type Critere = 'SITE' | 'BATIMENT' | 'ETAGE' | 'LOCAL';

type Proprietes = {
  entiteId: string;
  campagne: CampagneInventaire;
  peutCreer: boolean;
  onFermer: () => void;
  onChange: () => void;
};

/** Gestion des zones d’une campagne (découpage terrain). */
export function ZonesCampagne({ entiteId, campagne, peutCreer, onFermer, onChange }: Proprietes) {
  const editable = campagne.statut === 'PREPARATION' && peutCreer;
  const [zones, setZones] = useState<ZoneInventaire[]>([]);
  const [locaux, setLocaux] = useState<Localisation[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);

  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [locIds, setLocIds] = useState<string[]>([]);
  const [chefId, setChefId] = useState('');
  const [inventoristes, setInventoristes] = useState<string[]>([]);

  const [critere, setCritere] = useState<Critere>('LOCAL');
  const [tailleMax, setTailleMax] = useState('');
  const [propositions, setPropositions] = useState<PropositionZone[]>([]);
  const [selectionProps, setSelectionProps] = useState<Set<number>>(new Set());

  const locauxLibres = useMemo(() => {
    const pris = new Set(zones.flatMap((z) => z.localisationIds ?? []));
    return locaux.filter((l) => !pris.has(l.id));
  }, [locaux, zones]);

  const charger = useCallback(async () => {
    const page = await appeler<PageZoneInventaire>(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
      entiteId,
    });
    setZones((page.donnees as ZoneInventaire[] | undefined) ?? []);
  }, [campagne.id, entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement des zones impossible.');
    });
    void appeler<PageLocalisation>(
      '/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF',
      {
        entiteId,
      },
    )
      .then((page) => setLocaux((page.donnees as Localisation[] | undefined) ?? []))
      .catch(() => undefined);
    void appeler<PageAgent>('/api/v1/referentiels/agents?taille=100&statut=ACTIF', { entiteId })
      .then((page) => {
        const liste = ((page.donnees as Agent[] | undefined) ?? []).filter((a) => Boolean(a.utilisateurId));
        setAgents(liste);
        if (liste[0] && !chefId) {
          setChefId(liste[0].id);
          setInventoristes([liste[0].id]);
        }
      })
      .catch(() => undefined);
  }, [charger, entiteId]);

  function basculerLocal(id: string) {
    setLocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function basculerInventoriste(id: string) {
    setInventoristes((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function creerZoneManuelle() {
    setMessage(null);
    if (!code.trim() || !libelle.trim() || locIds.length === 0 || !chefId || inventoristes.length === 0) {
      setMessage('Code, libellé, au moins un local et une équipe sont obligatoires.');
      return;
    }
    setChargement(true);
    try {
      await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
        entiteId,
        method: 'POST',
        corps: {
          code: code.trim(),
          libelle: libelle.trim(),
          localisationIds: locIds,
          equipe: {
            chefEquipeAgentId: chefId,
            inventoristeAgentIds: inventoristes,
          },
        },
      });
      setCode('');
      setLibelle('');
      setLocIds([]);
      await charger();
      onChange();
      setMessage('Zone créée.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Création de zone refusée.');
    } finally {
      setChargement(false);
    }
  }

  async function proposer() {
    setMessage(null);
    setChargement(true);
    try {
      const corps: { critere: Critere; tailleMaxBiens?: number } = { critere };
      const n = Number(tailleMax);
      if (tailleMax.trim() && Number.isFinite(n) && n > 0) corps.tailleMaxBiens = Math.floor(n);
      const liste = await appeler<PropositionZone[]>(
        `/api/v1/campagnes-inventaire/${campagne.id}/zones:generer`,
        {
          entiteId,
          method: 'POST',
          corps,
        },
      );
      setPropositions(liste);
      setSelectionProps(new Set(liste.map((_, i) => i)));
      setMessage(
        liste.length === 0
          ? 'Aucune proposition (locaux déjà affectés ou périmètre vide).'
          : `${liste.length} proposition(s) de zone.`,
      );
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Génération impossible.');
    } finally {
      setChargement(false);
    }
  }

  async function appliquerPropositions() {
    if (!chefId || inventoristes.length === 0) {
      setMessage('Choisissez un chef d’équipe et au moins un inventoriste.');
      return;
    }
    const aCreer = propositions.filter((_, i) => selectionProps.has(i));
    if (aCreer.length === 0) {
      setMessage('Sélectionnez au moins une proposition.');
      return;
    }
    setChargement(true);
    setMessage(null);
    let ok = 0;
    try {
      for (const p of aCreer) {
        await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
          entiteId,
          method: 'POST',
          corps: {
            code: p.code,
            libelle: p.libelle,
            localisationIds: p.localisationIds,
            equipe: {
              chefEquipeAgentId: chefId,
              inventoristeAgentIds: inventoristes,
            },
          },
        });
        ok += 1;
      }
      setPropositions([]);
      setSelectionProps(new Set());
      await charger();
      onChange();
      setMessage(
        `${ok} zone(s) créée(s). Étape suivante : fermez ce panneau puis cliquez « Ouvrir » sur la campagne.`,
      );
    } catch (e: unknown) {
      setMessage(
        e instanceof ErreurApi
          ? `${ok} créée(s), puis erreur : ${e.message}`
          : `${ok} créée(s), puis erreur.`,
      );
      await charger();
      onChange();
    } finally {
      setChargement(false);
    }
  }

  /** Démo : propose par local puis applique toutes les propositions. */
  async function decoupageRapideDemo() {
    setMessage(null);
    if (!chefId || inventoristes.length === 0) {
      setMessage('Choisissez un chef d’équipe et au moins un inventoriste.');
      return;
    }
    setChargement(true);
    try {
      setCritere('LOCAL');
      const liste = await appeler<PropositionZone[]>(
        `/api/v1/campagnes-inventaire/${campagne.id}/zones:generer`,
        {
          entiteId,
          method: 'POST',
          corps: { critere: 'LOCAL' },
        },
      );
      if (liste.length === 0) {
        setMessage('Aucun local libre à découper (déjà affectés ou périmètre vide).');
        return;
      }
      setPropositions(liste);
      setSelectionProps(new Set(liste.map((_, i) => i)));
      let ok = 0;
      for (const p of liste) {
        await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
          entiteId,
          method: 'POST',
          corps: {
            code: p.code,
            libelle: p.libelle,
            localisationIds: p.localisationIds,
            equipe: {
              chefEquipeAgentId: chefId,
              inventoristeAgentIds: inventoristes,
            },
          },
        });
        ok += 1;
      }
      setPropositions([]);
      setSelectionProps(new Set());
      await charger();
      onChange();
      setMessage(`${ok} zone(s) créée(s) automatiquement. Fermez puis ouvrez la campagne pour scanner.`);
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Découpage rapide refusé.');
      await charger();
      onChange();
    } finally {
      setChargement(false);
    }
  }

  function libelleLocal(id: string): string {
    const l = locaux.find((x) => x.id === id);
    return l ? `${l.code} — ${l.libelle}` : id.slice(0, 8);
  }

  return (
    <div className="zones-campagne">
      <div className="zones-campagne-entete">
        <div>
          <h2>Zones de {campagne.code}</h2>
          <p className="etat">
            {campagne.libelle} · statut {campagne.statut}
            {editable ? ' · modification autorisée' : ' · consultation seule'}
          </p>
        </div>
        <button type="button" className="bouton secondaire" onClick={onFermer}>
          Fermer
        </button>
      </div>

      <AlerteFlash message={message} />

      <section className="ak-card">
        <div className="ak-card-header">
          <h3>Zones existantes ({zones.length})</h3>
        </div>
        <div className="ak-card-body">
          <table className="tableau tableau-hover">
            <thead>
              <tr>
                <th>Code</th>
                <th>Libellé</th>
                <th>Statut</th>
                <th>Locaux</th>
                <th>Biens attendus</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => (
                <tr key={z.id}>
                  <td>
                    <code>{z.code}</code>
                  </td>
                  <td>{z.libelle}</td>
                  <td>
                    <span className="badge">{z.statut}</span>
                  </td>
                  <td>
                    <details>
                      <summary>{z.localisationIds?.length ?? 0} local(aux)</summary>
                      <ul className="liste-compacte">
                        {(z.localisationIds ?? []).map((id) => (
                          <li key={id}>{libelleLocal(id)}</li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td>{z.nombreBiensAttendus ?? '—'}</td>
                </tr>
              ))}
              {zones.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <div className="empty-state" style={{ padding: '1rem 0' }}>
                      <strong>Aucune zone</strong>
                      <span>Utilisez le découpage rapide (1 zone / local) pour la démo.</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <>
          <section className="ak-card">
            <div className="ak-card-header">
              <h3>Générer un découpage</h3>
            </div>
            <div className="ak-card-body formulaire">
              <p className="etat">
                Démo : 1 zone par local du site. Ou proposez d’abord, puis appliquez la sélection.
              </p>
              <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle={chargement ? 'Découpage…' : 'Découpage rapide (locaux)'}
                  disabled={chargement || !chefId}
                  onClick={() => void decoupageRapideDemo()}
                />
              </div>
              <div className="grille-2">
                <label>
                  Critère
                  <select value={critere} onChange={(e) => setCritere(e.target.value as Critere)}>
                    <option value="SITE">Par site</option>
                    <option value="BATIMENT">Par bâtiment</option>
                    <option value="ETAGE">Par étage</option>
                    <option value="LOCAL">Par local</option>
                  </select>
                </label>
                <label>
                  Taille max. biens / zone (optionnel)
                  <input
                    type="number"
                    min={1}
                    value={tailleMax}
                    onChange={(e) => setTailleMax(e.target.value)}
                    placeholder="ex. 50"
                  />
                </label>
              </div>
              <button type="button" className="bouton" disabled={chargement} onClick={() => void proposer()}>
                Proposer les zones
              </button>

              {propositions.length > 0 && (
                <div className="propositions">
                  <table className="tableau">
                    <thead>
                      <tr>
                        <th />
                        <th>Code</th>
                        <th>Libellé</th>
                        <th>Locaux</th>
                        <th>Biens</th>
                      </tr>
                    </thead>
                    <tbody>
                      {propositions.map((p, i) => (
                        <tr key={`${p.code}-${i}`}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectionProps.has(i)}
                              onChange={() => {
                                setSelectionProps((prev) => {
                                  const n = new Set(prev);
                                  if (n.has(i)) n.delete(i);
                                  else n.add(i);
                                  return n;
                                });
                              }}
                            />
                          </td>
                          <td>
                            <code>{p.code}</code>
                          </td>
                          <td>{p.libelle}</td>
                          <td>{p.localisationIds.length}</td>
                          <td>{p.nombreBiensAttendus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <button
                    type="button"
                    className="bouton"
                    disabled={chargement || selectionProps.size === 0}
                    onClick={() => void appliquerPropositions()}
                  >
                    Créer les zones sélectionnées ({selectionProps.size})
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="ak-card">
            <div className="ak-card-header">
              <h3>Créer une zone manuellement</h3>
            </div>
            <div className="ak-card-body formulaire">
              <div className="grille-2">
                <label>
                  Code
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Z-MAG"
                    required
                  />
                </label>
                <label>
                  Libellé
                  <input
                    value={libelle}
                    onChange={(e) => setLibelle(e.target.value)}
                    placeholder="Magasin principal"
                    required
                  />
                </label>
              </div>

              <label>
                Chef d’équipe
                <select value={chefId} onChange={(e) => setChefId(e.target.value)}>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {(a.matricule ? `${a.matricule} — ` : '') +
                        [a.nom, a.prenoms].filter(Boolean).join(' ')}
                      {a.utilisateurId ? '' : ' (sans compte)'}
                    </option>
                  ))}
                </select>
              </label>

              <fieldset>
                <legend>Inventoristes</legend>
                <div className="cases">
                  {agents.map((a) => (
                    <label key={a.id} className="case">
                      <input
                        type="checkbox"
                        checked={inventoristes.includes(a.id)}
                        onChange={() => basculerInventoriste(a.id)}
                      />
                      {(a.matricule ? `${a.matricule} — ` : '') +
                        [a.nom, a.prenoms].filter(Boolean).join(' ')}
                      {a.utilisateurId ? '' : ' (sans compte)'}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend>
                  Locaux à inclure ({locIds.length} sélectionné(s) · {locauxLibres.length} libre(s))
                </legend>
                <div className="cases cases-scroll">
                  {locauxLibres.map((l) => (
                    <label key={l.id} className="case">
                      <input
                        type="checkbox"
                        checked={locIds.includes(l.id)}
                        onChange={() => basculerLocal(l.id)}
                      />
                      {l.code} — {l.libelle}
                    </label>
                  ))}
                  {locauxLibres.length === 0 && (
                    <p className="etat">Tous les locaux sont déjà affectés à une zone.</p>
                  )}
                </div>
              </fieldset>

              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle={chargement ? 'Création…' : 'Créer la zone'}
                disabled={chargement}
                onClick={() => void creerZoneManuelle()}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
