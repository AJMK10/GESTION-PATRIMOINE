import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

interface Client {
  groupe_id: string;
  code: string;
  organisation: string;
  pays: string;
  email: string | null;
  offre: string;
  statut: string;
  periodicite: string;
  fin_essai_le: string | null;
  prochaine_echeance: string | null;
  biens: string;
  utilisateurs: string;
  inscrit_le: string;
  total_paye: string;
  dernier_paiement_le: string | null;
  fin_prevue_le: string | null;
  resiliation_demandee_le: string | null;
  resiliation_motif: string | null;
}

interface SignatureResiliation {
  signe_le: string;
  signataire: string;
  mode_signature: string;
  empreinte_signee: string;
  adresse_ip: string | null;
  agent_utilisateur: string | null;
  motif: string | null;
  html: string;
}

interface Paiement {
  cree_le: string;
  organisation: string;
  montant: string;
  moyen: string;
  prestataire: string;
  statut: string;
  numero_facture: string | null;
  motif_echec: string | null;
}

interface Demande {
  id: string;
  nom: string;
  organisation: string;
  email: string;
  telephone: string | null;
  pays: string | null;
  nombre_biens: string | null;
  message: string | null;
  offre_code: string | null;
  statut: string;
  cree_le: string;
}

interface Synthese {
  indicateurs: {
    clients: number;
    essais: number;
    actifs: number;
    suspendus: number;
    resiliationsProgrammees: number;
    encaisse30j: number;
    demandesNouvelles: number;
  };
  clients: Client[];
  paiements: Paiement[];
  demandes: Demande[];
}

const fcfa = (n: number | string) => `${new Intl.NumberFormat('fr-FR').format(Number(n))} FCFA`;
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

/** Console d'exploitation de la plateforme (équipe Burinfort SA). */
export function ConsolePlateforme() {
  const [donnees, setDonnees] = useState<Synthese | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<'clients' | 'paiements' | 'demandes'>('clients');
  const [filtre, setFiltre] = useState('');

  const charger = useCallback(async () => {
    try {
      setDonnees(await appeler<Synthese>('/api/v1/plateforme/synthese'));
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Console indisponible.');
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function agir(c: Client, action: 'PROLONGER_ESSAI' | 'SUSPENDRE' | 'REACTIVER') {
    let jours: number | undefined;
    if (action === 'PROLONGER_ESSAI') {
      const saisie = window.prompt(
        `Prolonger l’essai de « ${c.organisation} » de combien de jours (1 à 60) ?`,
        '7',
      );
      if (!saisie) return;
      jours = Number(saisie);
    } else if (
      !window.confirm(
        `${action === 'SUSPENDRE' ? 'Suspendre' : 'Réactiver'} l’espace de « ${c.organisation} » ?`,
      )
    ) {
      return;
    }
    try {
      await appeler(`/api/v1/plateforme/clients/${c.groupe_id}/actions`, {
        method: 'POST',
        corps: { action, ...(jours ? { jours } : {}) },
      });
      setMessage(`Action effectuée pour ${c.organisation}.`);
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action refusée.');
    }
  }

  /** Ouvre la preuve de signature électronique de la résiliation (attestation figée + métadonnées). */
  async function voirSignature(c: Client) {
    // Fenêtre ouverte avant l'await réseau : au-delà de ce tick, le navigateur ne traite plus
    // l'appel comme déclenché par le clic et peut bloquer la popup.
    const fenetre = window.open('', '_blank');
    try {
      const signatures = await appeler<SignatureResiliation[]>(
        `/api/v1/plateforme/clients/${c.groupe_id}/signature-resiliation`,
      );
      const s = signatures[0];
      if (!s) {
        fenetre?.close();
        setMessage(`Aucune signature enregistrée pour « ${c.organisation} ».`);
        return;
      }
      if (fenetre) {
        fenetre.document.write(s.html);
        fenetre.document.close();
      } else {
        setMessage('Autorisez les fenêtres pop-up pour afficher l’attestation signée.');
      }
      setMessage(
        `Signée par ${s.signataire} le ${new Date(s.signe_le).toLocaleString('fr-FR')} ` +
          `(${s.mode_signature}${s.adresse_ip ? `, IP ${s.adresse_ip}` : ''}).`,
      );
    } catch (e) {
      fenetre?.close();
      setMessage(e instanceof ErreurApi ? e.message : 'Signature indisponible.');
    }
  }

  async function changerStatut(d: Demande, statut: string) {
    try {
      await appeler(`/api/v1/plateforme/demandes/${d.id}/statut`, { method: 'POST', corps: { statut } });
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Mise à jour refusée.');
    }
  }

  async function relancer() {
    try {
      const r = await appeler<{ envoyees: number }>('/api/v1/plateforme/relances/executer', {
        method: 'POST',
        corps: {},
      });
      setMessage(`${r.envoyees} relance(s) envoyée(s).`);
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Relances en échec.');
    }
  }

  if (!donnees) {
    return (
      <div className="contenu">
        <AlerteFlash message={message} />
        Chargement de la console…
      </div>
    );
  }

  const i = donnees.indicateurs;
  const clients = donnees.clients.filter((c) =>
    `${c.organisation} ${c.code} ${c.email ?? ''}`.toLowerCase().includes(filtre.toLowerCase()),
  );

  return (
    <div className="contenu console">
      <AlerteFlash message={message} />
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Console Burinfort</h1>
            <p>Exploitation de la plateforme SIGP : clients, encaissements, prospects</p>
          </div>
          <button type="button" className="bouton bouton-secondaire" onClick={() => void relancer()}>
            Envoyer les relances dues
          </button>
        </div>
        <div className="ak-card-body">
          <div className="console-kpis">
            <Kpi libelle="Clients" valeur={i.clients} />
            <Kpi libelle="En essai" valeur={i.essais} />
            <Kpi libelle="Actifs (payants)" valeur={i.actifs} />
            <Kpi libelle="Suspendus" valeur={i.suspendus} />
            <Kpi libelle="Résiliations programmées" valeur={i.resiliationsProgrammees} />
            <Kpi libelle="Encaissé (30 j)" valeur={fcfa(i.encaisse30j)} />
            <Kpi libelle="Démos à traiter" valeur={i.demandesNouvelles} />
          </div>
          <div className="console-onglets" role="tablist">
            {(
              [
                ['clients', `Clients (${donnees.clients.length})`],
                ['paiements', `Paiements (${donnees.paiements.length})`],
                ['demandes', `Demandes de démo (${donnees.demandes.length})`],
              ] as const
            ).map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                role="tab"
                aria-selected={onglet === cle}
                className={onglet === cle ? 'actif' : undefined}
                onClick={() => setOnglet(cle)}
              >
                {libelle}
              </button>
            ))}
          </div>

          {onglet === 'clients' && (
            <>
              <input
                className="console-recherche"
                placeholder="Rechercher une organisation, un code, un e-mail…"
                value={filtre}
                onChange={(e) => setFiltre(e.target.value)}
              />
              <div className="table-wrap">
                <table className="tableau">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Offre</th>
                      <th>Statut</th>
                      <th>Échéance / fin d’essai</th>
                      <th>Biens</th>
                      <th>Util.</th>
                      <th>Total payé</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((c) => (
                      <tr key={c.groupe_id}>
                        <td>
                          <strong>{c.organisation}</strong>
                          <br />
                          <small>
                            {c.code} · {c.pays} · {c.email ?? '—'} · inscrit le {date(c.inscrit_le)}
                          </small>
                        </td>
                        <td>
                          {c.offre}
                          <br />
                          <small>{c.periodicite === 'ANNUELLE' ? 'annuel' : 'mensuel'}</small>
                        </td>
                        <td>
                          <span className={`badge console-statut-${c.statut.toLowerCase()}`}>{c.statut}</span>
                          {c.fin_prevue_le && c.statut !== 'RESILIE' && (
                            <>
                              <br />
                              <small className="console-resiliation" title={c.resiliation_motif ?? undefined}>
                                Résiliation prévue le {date(c.fin_prevue_le)}
                              </small>
                            </>
                          )}
                          {(c.fin_prevue_le || c.statut === 'RESILIE') && (
                            <>
                              <br />
                              <button
                                type="button"
                                className="bouton-texte"
                                onClick={() => void voirSignature(c)}
                              >
                                Voir la signature
                              </button>
                            </>
                          )}
                        </td>
                        <td>{c.statut === 'ESSAI' ? date(c.fin_essai_le) : date(c.prochaine_echeance)}</td>
                        <td>{c.biens}</td>
                        <td>{c.utilisateurs}</td>
                        <td>{fcfa(c.total_paye)}</td>
                        <td className="console-actions">
                          {c.statut === 'ESSAI' && (
                            <button
                              type="button"
                              className="bouton bouton-secondaire"
                              onClick={() => void agir(c, 'PROLONGER_ESSAI')}
                            >
                              Prolonger
                            </button>
                          )}
                          {c.statut === 'SUSPENDU' ? (
                            <button
                              type="button"
                              className="bouton bouton-secondaire"
                              onClick={() => void agir(c, 'REACTIVER')}
                            >
                              Réactiver
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="bouton bouton-secondaire"
                              onClick={() => void agir(c, 'SUSPENDRE')}
                            >
                              Suspendre
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {onglet === 'paiements' && (
            <div className="table-wrap">
              <table className="tableau">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Client</th>
                    <th>Montant</th>
                    <th>Moyen</th>
                    <th>Statut</th>
                    <th>Facture</th>
                  </tr>
                </thead>
                <tbody>
                  {donnees.paiements.map((p, n) => (
                    <tr key={`${p.cree_le}-${n}`}>
                      <td>{new Date(p.cree_le).toLocaleString('fr-FR')}</td>
                      <td>{p.organisation}</td>
                      <td>{fcfa(p.montant)}</td>
                      <td>
                        {p.moyen}
                        {p.prestataire === 'SIMULATION' && <small> (simulation)</small>}
                      </td>
                      <td>
                        <span className="badge">{p.statut}</span>
                        {p.motif_echec && <small> {p.motif_echec}</small>}
                      </td>
                      <td>{p.numero_facture ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {onglet === 'demandes' && (
            <div className="table-wrap">
              <table className="tableau">
                <thead>
                  <tr>
                    <th>Reçue le</th>
                    <th>Contact</th>
                    <th>Besoin</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {donnees.demandes.map((d) => (
                    <tr key={d.id}>
                      <td>{date(d.cree_le)}</td>
                      <td>
                        <strong>{d.organisation}</strong>
                        <br />
                        <small>
                          {d.nom} · <a href={`mailto:${d.email}`}>{d.email}</a>
                          {d.telephone ? ` · ${d.telephone}` : ''} {d.pays ? ` · ${d.pays}` : ''}
                        </small>
                      </td>
                      <td>
                        {d.nombre_biens ?? '—'} biens{d.offre_code ? ` · ${d.offre_code}` : ''}
                        {d.message && (
                          <>
                            <br />
                            <small>{d.message}</small>
                          </>
                        )}
                      </td>
                      <td>
                        <select
                          value={d.statut}
                          onChange={(e) => void changerStatut(d, e.target.value)}
                          aria-label="Statut de la demande"
                        >
                          <option value="NOUVELLE">Nouvelle</option>
                          <option value="CONTACTEE">Contactée</option>
                          <option value="GAGNEE">Gagnée</option>
                          <option value="PERDUE">Perdue</option>
                        </select>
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

function Kpi({ libelle, valeur }: { libelle: string; valeur: string | number }) {
  return (
    <div className="console-kpi">
      <small>{libelle}</small>
      <strong>{valeur}</strong>
    </div>
  );
}
