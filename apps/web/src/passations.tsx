import { useCallback, useEffect, useState } from 'react';

import { type Agent, appeler, ErreurApi, type PageAgent } from './api.js';
import { ApercuDocument } from './document-imprimable.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';

// Types échangés avec l'API (apps/api/src/inventaire/passation.types.ts).
type PersonnePassation = { agentId: string; nomComplet: string; matricule: string; fonction: string | null };
type MandatComptable = {
  id: string;
  agent: PersonnePassation;
  datePriseFonction: string;
  dateCessation: string | null;
  acteNomination: string | null;
  origine: 'INSTALLATION' | 'PASSATION';
  passationId: string | null;
  motifCessation: string | null;
  enPoste: boolean;
};
type NatureReserve = 'MANQUANT' | 'DETERIORE' | 'NON_INSCRIT' | 'DOCUMENT_MANQUANT' | 'AUTRE';
type Bilan = {
  theoriques: number;
  valeurTheorique: number;
  conformes: number;
  deplaces: number;
  changementsEtat: number;
  manquants: number;
  valeurManquants: number;
  excedentaires: number;
  doublons: number;
  nonInventories: number;
  listeManquants: {
    bienId: string;
    code: string;
    libelle: string;
    valeur: number;
    decision: string | null;
  }[];
};
type Signature = { le: string; mode: 'COMPTE' | 'PAPIER'; enregistreePar: string };
type Passation = {
  id: string;
  numero: string;
  statut: 'INVENTAIRE' | 'A_SIGNER' | 'APPROUVEE' | 'ANNULEE';
  datePassation: string;
  sortant: PersonnePassation & { mandatId: string; depuis: string; acteNomination: string | null };
  entrant: PersonnePassation & { acteNomination: string | null };
  campagne: { id: string; code: string; libelle: string; statut: string };
  observations: string | null;
  bilan: Bilan | null;
  bilanEtabliLe: string | null;
  reserves: {
    id: string;
    formuleePar: 'ENTRANT' | 'SORTANT';
    nature: NatureReserve;
    codeBien: string | null;
    description: string;
  }[];
  signatureSortant: Signature | null;
  signatureEntrant: Signature | null;
  referencePapier: string | null;
  approuveLe: string | null;
  approuvePar: string | null;
  pvEmpreinte: string | null;
  motifAnnulation: string | null;
  creeLe: string;
  creePar: string;
  version: number;
  actions: {
    signerComme: 'SORTANT' | 'ENTRANT' | null;
    approuver: boolean;
    raisonApprobationImpossible: string | null;
  };
};
type Pv = { titre: string; html: string; empreinte: string; definitif: boolean };

const STATUTS: Record<Passation['statut'], { libelle: string; ton: string }> = {
  INVENTAIRE: { libelle: 'Inventaire en cours', ton: 'attente' },
  A_SIGNER: { libelle: 'À signer', ton: 'attente' },
  APPROUVEE: { libelle: 'Approuvée', ton: 'succes' },
  ANNULEE: { libelle: 'Annulée', ton: 'erreur' },
};
const STATUTS_CAMPAGNE: Record<string, string> = {
  PREPARATION: 'en préparation',
  OUVERTURE_EN_COURS: 'en ouverture',
  OUVERTE: 'ouverte',
  EN_COURS: 'comptage en cours',
  COMPTAGE_TERMINE: 'comptage terminé',
  RAPPROCHEMENT: 'écarts à traiter',
  VALIDEE: 'validée, signatures de la commission attendues',
  CLOTUREE: 'clôturée',
  ANNULEE: 'annulée',
};
const NATURES: Record<NatureReserve, string> = {
  MANQUANT: 'Bien manquant',
  DETERIORE: 'Bien détérioré',
  NON_INSCRIT: 'Bien présent mais non inscrit',
  DOCUMENT_MANQUANT: 'Document ou registre manquant',
  AUTRE: 'Autre réserve',
};

const jour = (iso: string | null) => {
  if (!iso) return '—';
  const [a, m, j] = iso.slice(0, 10).split('-');
  return `${j}/${m}/${a}`;
};
const horodatage = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const montant = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} F CFA`;
const aujourdHui = () => new Date().toISOString().slice(0, 10);
const nomAgent = (a: Agent) => `${a.prenoms ?? ''} ${a.nom}`.trim();

function messageErreur(e: unknown, defaut: string) {
  return e instanceof ErreurApi ? e.message : defaut;
}

type Proprietes = {
  entiteId: string;
  peutLire: boolean;
  peutGerer: boolean;
  peutValider: boolean;
  passationInitiale?: string;
  onOuvrirCampagne: (campagneId: string) => void;
};

/**
 * Passation de service entre comptables-matières (EF-PUB-02) : le comptable en poste, puis pour
 * chaque relève l'inventaire contradictoire, le bilan et les réserves, les deux signatures et
 * l'approbation, qui fige le procès-verbal et transfère la charge des biens.
 */
export function Passations({
  entiteId,
  peutLire,
  peutGerer,
  peutValider,
  passationInitiale,
  onOuvrirCampagne,
}: Proprietes) {
  const [mandats, setMandats] = useState<MandatComptable[]>([]);
  const [passations, setPassations] = useState<Passation[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [ouverteId, setOuverteId] = useState<string | null>(passationInitiale ?? null);
  const [designation, setDesignation] = useState<{ agentId: string; date: string; acte: string } | null>(
    null,
  );
  const [cessation, setCessation] = useState<{ date: string; motif: string } | null>(null);
  const [preparation, setPreparation] = useState<{
    entrantAgentId: string;
    date: string;
    acte: string;
    presidentAgentId: string;
    observations: string;
  } | null>(null);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      if (peutLire) {
        const [m, p] = await Promise.all([
          appeler<MandatComptable[]>('/api/v1/comptables-matieres', { entiteId }),
          appeler<Passation[]>('/api/v1/passations', { entiteId }),
        ]);
        setMandats(m);
        setPassations(p);
      } else {
        setPassations(await appeler<Passation[]>('/api/v1/passations/miennes', { entiteId }));
      }
    } catch (e) {
      setMessage(messageErreur(e, 'Chargement impossible.'));
    }
  }, [entiteId, peutLire]);

  useEffect(() => {
    void charger();
  }, [charger]);

  useEffect(() => {
    if (passationInitiale) setOuverteId(passationInitiale);
  }, [passationInitiale]);

  useEffect(() => {
    if (!peutGerer && !peutValider) return;
    appeler<PageAgent>('/api/v1/referentiels/agents?taille=200&statut=ACTIF', { entiteId })
      .then((a) => setAgents((a.donnees ?? []) as Agent[]))
      .catch(() => setAgents([]));
  }, [entiteId, peutGerer, peutValider]);

  const enPoste = mandats.find((m) => m.enPoste) ?? null;
  const enCoursDePassation = passations.find((p) => p.statut === 'INVENTAIRE' || p.statut === 'A_SIGNER');

  async function executer(travail: () => Promise<unknown>, succes: string, defaut: string) {
    setEnCours(true);
    setMessage(null);
    try {
      await travail();
      setMessage(`✓ ${succes}`);
      await charger();
      return true;
    } catch (e) {
      setMessage(messageErreur(e, defaut));
      return false;
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="contenu">
      <AlerteFlash message={message} />

      {peutLire && (
        <div className="ak-card">
          <div className="ak-card-header">
            <div>
              <h1>Comptable-matières en poste</h1>
              <p>
                La personne qui a la garde des biens et tient le livre-journal des matières. Sa relève se fait
                par une passation de service, avec un inventaire contradictoire.
              </p>
            </div>
            {peutValider && !enPoste && (
              <BoutonIcone
                action="personne"
                avecLibelle
                libelle="Désigner le comptable"
                onClick={() => setDesignation({ agentId: '', date: aujourdHui(), acte: '' })}
              />
            )}
          </div>
          <div className="ak-card-body">
            {enPoste ? (
              <div className="passation-en-poste">
                <div>
                  <strong>{enPoste.agent.nomComplet}</strong>
                  <br />
                  <small className="muted">
                    Matricule {enPoste.agent.matricule}
                    {enPoste.agent.fonction ? ` · ${enPoste.agent.fonction}` : ''}
                  </small>
                </div>
                <div>
                  En poste depuis le <strong>{jour(enPoste.datePriseFonction)}</strong>
                  {enPoste.acteNomination && (
                    <>
                      <br />
                      <small className="muted">{enPoste.acteNomination}</small>
                    </>
                  )}
                </div>
                {peutValider && !enCoursDePassation && (
                  <button
                    type="button"
                    className="lien-action"
                    onClick={() => setCessation({ date: aujourdHui(), motif: '' })}
                  >
                    Fin de fonction sans successeur
                  </button>
                )}
              </div>
            ) : (
              <p className="muted">
                Aucun comptable-matières n’est désigné.{' '}
                {peutValider ? 'Désignez la personne en poste aujourd’hui.' : 'L’autorité doit le désigner.'}
              </p>
            )}
            {mandats.length > 1 && (
              <details className="passation-historique">
                <summary>Comptables précédents ({mandats.length - 1})</summary>
                <ul>
                  {mandats
                    .filter((m) => !m.enPoste)
                    .map((m) => (
                      <li key={m.id}>
                        <strong>{m.agent.nomComplet}</strong> — du {jour(m.datePriseFonction)} au{' '}
                        {jour(m.dateCessation)}
                        {m.motifCessation ? <small className="muted"> · {m.motifCessation}</small> : null}
                      </li>
                    ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}

      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>{peutLire ? 'Passations de service' : 'Mes passations de service'}</h1>
            <p>
              Le comptable sortant remet les biens au comptable entrant : inventaire contradictoire,
              procès-verbal signé par les deux, puis approuvé par l’autorité.
            </p>
          </div>
          {peutGerer && enPoste && !enCoursDePassation && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Préparer une passation"
              onClick={() =>
                setPreparation({
                  entrantAgentId: '',
                  date: aujourdHui(),
                  acte: '',
                  presidentAgentId: '',
                  observations: '',
                })
              }
            />
          )}
        </div>
        <div className="ak-card-body">
          <div className="table-wrap">
            <table className="tableau tableau-hover org-table" aria-label="Passations de service">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th>Date</th>
                  <th>Comptable sortant</th>
                  <th>Comptable entrant</th>
                  <th>Statut</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {passations.length === 0 && (
                  <tr>
                    <td colSpan={6}>Aucune passation de service pour l’instant.</td>
                  </tr>
                )}
                {passations.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.numero}</strong>
                    </td>
                    <td>{jour(p.datePassation)}</td>
                    <td>{p.sortant.nomComplet}</td>
                    <td>{p.entrant.nomComplet}</td>
                    <td>
                      <span className={`badge-attribution badge-attribution-${STATUTS[p.statut].ton}`}>
                        {STATUTS[p.statut].libelle}
                      </span>
                      {p.actions.signerComme && (
                        <>
                          <br />
                          <small className="muted">Votre signature est attendue</small>
                        </>
                      )}
                    </td>
                    <td className="col-actions">
                      <BoutonIcone
                        action="voir"
                        libelle={`Ouvrir la passation ${p.numero}`}
                        onClick={() => setOuverteId(p.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {ouverteId && (
        <DetailPassation
          key={ouverteId}
          entiteId={entiteId}
          id={ouverteId}
          peutGerer={peutGerer}
          peutValider={peutValider}
          onFermer={() => setOuverteId(null)}
          onChange={() => void charger()}
          onOuvrirCampagne={onOuvrirCampagne}
        />
      )}

      <Modal
        ouvert={designation != null}
        onFermer={() => setDesignation(null)}
        titre="Désigner le comptable-matières"
        sousTitre="Pour la première désignation. Ensuite, chaque relève passe par une passation de service."
      >
        {designation && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void executer(
                () =>
                  appeler('/api/v1/comptables-matieres', {
                    entiteId,
                    method: 'POST',
                    corps: {
                      agentId: designation.agentId,
                      datePriseFonction: designation.date,
                      acteNomination: designation.acte.trim() || null,
                    },
                  }),
                'Comptable-matières désigné.',
                'Désignation impossible.',
              ).then((ok) => ok && setDesignation(null));
            }}
          >
            <ChoixAgent
              libelle="Agent désigné"
              agents={agents}
              valeur={designation.agentId}
              onChange={(agentId) => setDesignation({ ...designation, agentId })}
            />
            <label>
              Date de prise de fonction
              <input
                type="date"
                required
                value={designation.date}
                onChange={(e) => setDesignation({ ...designation, date: e.target.value })}
              />
            </label>
            <label>
              Acte de nomination (facultatif)
              <input
                maxLength={200}
                placeholder="Ex. Arrêté n° 12/2026 du 2 janvier 2026"
                value={designation.acte}
                onChange={(e) => setDesignation({ ...designation, acte: e.target.value })}
              />
            </label>
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Désigner"
              type="submit"
              disabled={enCours || !designation.agentId}
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={cessation != null}
        onFermer={() => setCessation(null)}
        titre="Fin de fonction sans successeur"
        sousTitre="Décès, suspension, absence prolongée… S’il y a un successeur, préparez plutôt une passation de service."
      >
        {cessation && enPoste && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void executer(
                () =>
                  appeler(`/api/v1/comptables-matieres/${enPoste.id}/cessation`, {
                    entiteId,
                    method: 'POST',
                    corps: { dateCessation: cessation.date, motif: cessation.motif.trim() },
                  }),
                'Fin de fonction enregistrée.',
                'Enregistrement impossible.',
              ).then((ok) => ok && setCessation(null));
            }}
          >
            <p>
              <strong>{enPoste.agent.nomComplet}</strong>, en poste depuis le{' '}
              {jour(enPoste.datePriseFonction)}.
            </p>
            <label>
              Date de fin de fonction
              <input
                type="date"
                required
                value={cessation.date}
                onChange={(e) => setCessation({ ...cessation, date: e.target.value })}
              />
            </label>
            <label>
              Motif
              <input
                required
                minLength={3}
                maxLength={300}
                value={cessation.motif}
                onChange={(e) => setCessation({ ...cessation, motif: e.target.value })}
              />
            </label>
            <BoutonIcone
              action="enregistrer"
              avecLibelle
              libelle="Enregistrer"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={preparation != null}
        onFermer={() => setPreparation(null)}
        titre="Préparer une passation de service"
        sousTitre="SIGP crée l’inventaire contradictoire, auquel les deux comptables participent."
        largeur="lg"
      >
        {preparation && enPoste && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void executer(
                async () => {
                  const p = await appeler<Passation>('/api/v1/passations', {
                    entiteId,
                    method: 'POST',
                    corps: {
                      entrantAgentId: preparation.entrantAgentId,
                      datePassation: preparation.date,
                      acteNominationEntrant: preparation.acte.trim() || null,
                      presidentAgentId: preparation.presidentAgentId || null,
                      observations: preparation.observations.trim() || null,
                    },
                  });
                  setOuverteId(p.id);
                },
                'Passation préparée : menez maintenant l’inventaire contradictoire.',
                'Préparation impossible.',
              ).then((ok) => ok && setPreparation(null));
            }}
          >
            <p>
              Comptable sortant : <strong>{enPoste.agent.nomComplet}</strong>, en poste depuis le{' '}
              {jour(enPoste.datePriseFonction)}.
            </p>
            <ChoixAgent
              libelle="Comptable entrant"
              agents={agents.filter((a) => a.id !== enPoste.agent.agentId)}
              valeur={preparation.entrantAgentId}
              onChange={(entrantAgentId) => setPreparation({ ...preparation, entrantAgentId })}
            />
            <label>
              Date de la passation (le comptable entrant prend la charge des biens ce jour-là)
              <input
                type="date"
                required
                value={preparation.date}
                onChange={(e) => setPreparation({ ...preparation, date: e.target.value })}
              />
            </label>
            <label>
              Acte de nomination du comptable entrant (facultatif)
              <input
                maxLength={200}
                value={preparation.acte}
                onChange={(e) => setPreparation({ ...preparation, acte: e.target.value })}
              />
            </label>
            <ChoixAgent
              libelle="Président de la commission d’inventaire (facultatif)"
              agents={agents.filter(
                (a) => a.id !== enPoste.agent.agentId && a.id !== preparation.entrantAgentId,
              )}
              valeur={preparation.presidentAgentId}
              facultatif
              onChange={(presidentAgentId) => setPreparation({ ...preparation, presidentAgentId })}
            />
            <label>
              Observations (facultatif)
              <textarea
                rows={2}
                maxLength={2000}
                placeholder="Ex. Départ à la retraite, mutation…"
                value={preparation.observations}
                onChange={(e) => setPreparation({ ...preparation, observations: e.target.value })}
              />
            </label>
            <BoutonIcone
              action="creer"
              avecLibelle
              libelle="Préparer la passation"
              type="submit"
              disabled={enCours || !preparation.entrantAgentId}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}

function ChoixAgent({
  libelle,
  agents,
  valeur,
  onChange,
  facultatif = false,
}: {
  libelle: string;
  agents: Agent[];
  valeur: string;
  onChange: (agentId: string) => void;
  facultatif?: boolean;
}) {
  return (
    <label>
      {libelle}
      <select required={!facultatif} value={valeur} onChange={(e) => onChange(e.target.value)}>
        <option value="">{facultatif ? '— Aucun —' : '— Choisir un agent —'}</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {nomAgent(a)} ({a.matricule})
          </option>
        ))}
      </select>
    </label>
  );
}

function Etape({
  numero,
  titre,
  etat,
  children,
}: {
  numero: number;
  titre: string;
  etat: 'fait' | 'actif' | 'attente';
  children: React.ReactNode;
}) {
  return (
    <section className={`passation-etape passation-etape-${etat}`}>
      <h3>
        <span className="passation-etape-numero">{etat === 'fait' ? '✓' : numero}</span> {titre}
      </h3>
      <div className="passation-etape-corps">{children}</div>
    </section>
  );
}

function DetailPassation({
  entiteId,
  id,
  peutGerer,
  peutValider,
  onFermer,
  onChange,
  onOuvrirCampagne,
}: {
  entiteId: string;
  id: string;
  peutGerer: boolean;
  peutValider: boolean;
  onFermer: () => void;
  onChange: () => void;
  onOuvrirCampagne: (campagneId: string) => void;
}) {
  const [p, setP] = useState<Passation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [pv, setPv] = useState<Pv | null>(null);
  const [reserve, setReserve] = useState<{
    formuleePar: 'ENTRANT' | 'SORTANT';
    nature: NatureReserve;
    description: string;
  }>({
    formuleePar: 'ENTRANT',
    nature: 'DETERIORE',
    description: '',
  });
  const [papier, setPapier] = useState<{ qualite: 'SORTANT' | 'ENTRANT'; reference: string } | null>(null);
  const [annulation, setAnnulation] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setP(await appeler<Passation>(`/api/v1/passations/${id}`, { entiteId }));
    } catch (e) {
      setMessage(messageErreur(e, 'Passation introuvable.'));
    }
  }, [entiteId, id]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function agir(
    chemin: string,
    options: { methode?: string; corps?: unknown; version?: boolean },
    succes: string,
  ) {
    if (!p) return false;
    setEnCours(true);
    setMessage(null);
    try {
      const nouveau = await appeler<Passation>(`/api/v1/passations/${p.id}${chemin}`, {
        entiteId,
        method: options.methode ?? 'POST',
        corps: options.methode === 'DELETE' ? undefined : (options.corps ?? {}),
        ...(options.version ? { ifMatch: String(p.version) } : {}),
      });
      setP(nouveau);
      setMessage(`✓ ${succes}`);
      onChange();
      return true;
    } catch (e) {
      setMessage(messageErreur(e, 'Action impossible.'));
      return false;
    } finally {
      setEnCours(false);
    }
  }

  async function voirPv() {
    if (!p) return;
    try {
      setPv(await appeler<Pv>(`/api/v1/passations/${p.id}/pv`, { entiteId }));
    } catch (e) {
      setMessage(messageErreur(e, 'Procès-verbal indisponible.'));
    }
  }

  if (!p) {
    return (
      <div className="ak-card">
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {!message && <p className="muted">Chargement…</p>}
        </div>
      </div>
    );
  }

  const enCoursP = p.statut === 'INVENTAIRE' || p.statut === 'A_SIGNER';
  const signee = !!p.signatureSortant || !!p.signatureEntrant;
  const reservesModifiables = peutGerer && p.statut === 'A_SIGNER' && !signee;
  const campagneCloturee = p.campagne.statut === 'CLOTUREE';
  const texteSignature = (s: Signature | null, nom: string) =>
    s
      ? s.mode === 'COMPTE'
        ? `✓ Signé par ${nom} le ${horodatage(s.le)}`
        : `✓ PV papier signé par ${nom} — constaté par ${s.enregistreePar} le ${horodatage(s.le)}`
      : 'Signature attendue';

  return (
    <div className="ak-card passation-detail">
      <div className="ak-card-header">
        <div>
          <h2>
            Passation {p.numero}{' '}
            <span className={`badge-attribution badge-attribution-${STATUTS[p.statut].ton}`}>
              {STATUTS[p.statut].libelle}
            </span>
          </h2>
          <p>
            De <strong>{p.sortant.nomComplet}</strong> à <strong>{p.entrant.nomComplet}</strong>, au{' '}
            {jour(p.datePassation)}.{p.observations ? ` ${p.observations}` : ''}
          </p>
        </div>
        <div className="passation-detail-actions">
          <BoutonIcone
            action="imprimer"
            avecLibelle
            libelle={p.statut === 'APPROUVEE' ? 'Procès-verbal' : 'Projet de PV'}
            onClick={() => void voirPv()}
          />
          <button type="button" className="lien-action" onClick={onFermer}>
            Fermer
          </button>
        </div>
      </div>
      <div className="ak-card-body">
        <AlerteFlash message={message} />
        {p.statut === 'ANNULEE' && <p className="muted">Annulée : {p.motifAnnulation}</p>}

        <Etape
          numero={1}
          titre="Inventaire contradictoire"
          etat={p.statut === 'INVENTAIRE' ? 'actif' : 'fait'}
        >
          <p>
            Campagne <strong>{p.campagne.code}</strong> :{' '}
            {STATUTS_CAMPAGNE[p.campagne.statut] ?? p.campagne.statut}.
          </p>
          {p.statut === 'INVENTAIRE' && (
            <p className="muted">
              Depuis la page Inventaires : créez les zones, ouvrez la campagne, comptez les biens en présence
              des deux comptables, traitez les écarts, puis validez et faites signer la commission. Revenez
              ici une fois la campagne clôturée.
            </p>
          )}
          <div className="passation-boutons">
            <BoutonIcone
              action="ouvrir"
              avecLibelle
              libelle="Ouvrir l’inventaire"
              onClick={() => onOuvrirCampagne(p.campagne.id)}
            />
            {p.statut === 'INVENTAIRE' && peutGerer && (
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle="Établir le bilan"
                disabled={enCours || !campagneCloturee}
                title={campagneCloturee ? undefined : 'Possible une fois l’inventaire clôturé'}
                onClick={() =>
                  void agir(
                    '/bilan',
                    { version: true },
                    'Bilan établi : le procès-verbal peut être relu et signé.',
                  )
                }
              />
            )}
          </div>
        </Etape>

        <Etape
          numero={2}
          titre="Bilan et réserves"
          etat={p.bilan ? (signee || p.statut === 'APPROUVEE' ? 'fait' : 'actif') : 'attente'}
        >
          {p.bilan ? (
            <>
              <dl className="passation-bilan">
                <div>
                  <dt>Biens attendus</dt>
                  <dd>
                    {p.bilan.theoriques} <small className="muted">({montant(p.bilan.valeurTheorique)})</small>
                  </dd>
                </div>
                <div>
                  <dt>Conformes</dt>
                  <dd>{p.bilan.conformes}</dd>
                </div>
                <div>
                  <dt>Ailleurs / autre état</dt>
                  <dd>
                    {p.bilan.deplaces} / {p.bilan.changementsEtat}
                  </dd>
                </div>
                <div className={p.bilan.manquants > 0 ? 'passation-alerte' : undefined}>
                  <dt>Manquants</dt>
                  <dd>
                    {p.bilan.manquants} <small className="muted">({montant(p.bilan.valeurManquants)})</small>
                  </dd>
                </div>
                <div>
                  <dt>Trouvés en plus</dt>
                  <dd>{p.bilan.excedentaires}</dd>
                </div>
                <div className={p.bilan.nonInventories > 0 ? 'passation-alerte' : undefined}>
                  <dt>Non couverts par l’inventaire</dt>
                  <dd>{p.bilan.nonInventories}</dd>
                </div>
              </dl>
              {p.bilan.listeManquants.length > 0 && (
                <details>
                  <summary>Liste des biens manquants</summary>
                  <ul>
                    {p.bilan.listeManquants.map((m) => (
                      <li key={m.bienId}>
                        <strong>{m.code}</strong> — {m.libelle} ({montant(m.valeur)})
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <h4>Réserves</h4>
              {p.reserves.length === 0 ? (
                <p className="muted">Aucune réserve.</p>
              ) : (
                <ul className="passation-reserves">
                  {p.reserves.map((r) => (
                    <li key={r.id}>
                      <span>
                        <strong>
                          {r.formuleePar === 'ENTRANT' ? 'Comptable entrant' : 'Comptable sortant'}
                        </strong>{' '}
                        — {NATURES[r.nature]}
                        {r.codeBien ? ` (${r.codeBien})` : ''} : {r.description}
                      </span>
                      {reservesModifiables && (
                        <BoutonIcone
                          action="supprimer"
                          libelle="Retirer la réserve"
                          disabled={enCours}
                          onClick={() =>
                            void agir(`/reserves/${r.id}`, { methode: 'DELETE' }, 'Réserve retirée.')
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {reservesModifiables && (
                <form
                  className="formulaire passation-reserve-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void agir(
                      '/reserves',
                      { corps: { ...reserve, description: reserve.description.trim() } },
                      'Réserve ajoutée.',
                    ).then((ok) => ok && setReserve({ ...reserve, description: '' }));
                  }}
                >
                  <label>
                    Formulée par
                    <select
                      value={reserve.formuleePar}
                      onChange={(e) =>
                        setReserve({ ...reserve, formuleePar: e.target.value as 'ENTRANT' | 'SORTANT' })
                      }
                    >
                      <option value="ENTRANT">Le comptable entrant</option>
                      <option value="SORTANT">Le comptable sortant</option>
                    </select>
                  </label>
                  <label>
                    Nature
                    <select
                      value={reserve.nature}
                      onChange={(e) => setReserve({ ...reserve, nature: e.target.value as NatureReserve })}
                    >
                      {(Object.keys(NATURES) as NatureReserve[]).map((n) => (
                        <option key={n} value={n}>
                          {NATURES[n]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="passation-reserve-texte">
                    Réserve
                    <input
                      required
                      minLength={3}
                      maxLength={1000}
                      placeholder="Ex. Écran du poste 3 fissuré"
                      value={reserve.description}
                      onChange={(e) => setReserve({ ...reserve, description: e.target.value })}
                    />
                  </label>
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Ajouter"
                    type="submit"
                    disabled={enCours}
                  />
                </form>
              )}
              {p.statut === 'A_SIGNER' && signee && (
                <p className="muted">Le procès-verbal est signé : les réserves ne changent plus.</p>
              )}
            </>
          ) : (
            <p className="muted">Le bilan s’établit une fois l’inventaire clôturé.</p>
          )}
        </Etape>

        <Etape
          numero={3}
          titre="Signatures des deux comptables"
          etat={
            p.signatureSortant && p.signatureEntrant ? 'fait' : p.statut === 'A_SIGNER' ? 'actif' : 'attente'
          }
        >
          <ul className="passation-signatures">
            <li>
              <strong>Sortant</strong> — {texteSignature(p.signatureSortant, p.sortant.nomComplet)}
            </li>
            <li>
              <strong>Entrant</strong> — {texteSignature(p.signatureEntrant, p.entrant.nomComplet)}
            </li>
          </ul>
          {p.actions.signerComme && (
            <>
              <p className="muted">
                Relisez le projet de procès-verbal avant de signer. En signant, vous{' '}
                {p.actions.signerComme === 'SORTANT' ? 'remettez' : 'prenez en charge'} les biens inventoriés,
                sous les réserves inscrites.
              </p>
              <BoutonIcone
                action="signature"
                avecLibelle
                libelle="Je signe le procès-verbal"
                disabled={enCours}
                onClick={() => void agir('/signature', {}, 'Votre signature est enregistrée.')}
              />
            </>
          )}
          {peutGerer &&
            p.statut === 'A_SIGNER' &&
            !p.actions.signerComme &&
            (!p.signatureSortant || !p.signatureEntrant) && (
              <button
                type="button"
                className="lien-action"
                onClick={() =>
                  setPapier({ qualite: p.signatureSortant ? 'ENTRANT' : 'SORTANT', reference: '' })
                }
              >
                Un comptable a signé le PV sur papier
              </button>
            )}
        </Etape>

        <Etape
          numero={4}
          titre="Approbation par l’autorité"
          etat={p.statut === 'APPROUVEE' ? 'fait' : p.actions.approuver ? 'actif' : 'attente'}
        >
          {p.statut === 'APPROUVEE' ? (
            <p>
              Approuvée par <strong>{p.approuvePar}</strong> le{' '}
              {p.approuveLe ? horodatage(p.approuveLe) : '—'}. {p.entrant.nomComplet} est comptable-matières
              depuis le {jour(p.datePassation)}.
              <br />
              <small className="muted">Empreinte du procès-verbal : {p.pvEmpreinte}</small>
            </p>
          ) : p.actions.approuver ? (
            <>
              <p className="muted">
                L’approbation fige le procès-verbal et transfère la charge des biens au comptable entrant à la
                date de la passation.
              </p>
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle="Approuver la passation"
                disabled={enCours}
                onClick={() =>
                  void agir(
                    '/approbation',
                    { version: true },
                    'Passation approuvée : le nouveau comptable est en poste.',
                  )
                }
              />
            </>
          ) : (
            <p className="muted">
              {peutValider && p.actions.raisonApprobationImpossible
                ? p.actions.raisonApprobationImpossible
                : 'Une autorité distincte des deux comptables approuve le procès-verbal signé.'}
            </p>
          )}
        </Etape>

        {peutGerer && enCoursP && (
          <button type="button" className="lien-action passation-annuler" onClick={() => setAnnulation('')}>
            Annuler cette passation
          </button>
        )}
      </div>

      <Modal
        ouvert={pv != null}
        onFermer={() => setPv(null)}
        titre={pv?.titre ?? ''}
        largeur="lg"
        sousTitre={pv?.definitif ? 'Version approuvée, figée.' : 'Projet : il évolue jusqu’à l’approbation.'}
      >
        {pv && <ApercuDocument html={pv.html} titre={pv.titre} />}
      </Modal>

      <Modal
        ouvert={papier != null}
        onFermer={() => setPapier(null)}
        titre="Signature sur papier"
        sousTitre="Le comptable n’a pas de compte SIGP : il a signé le PV imprimé, dont vous gardez l’original."
      >
        {papier && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void agir(
                '/signature-papier',
                { corps: { qualite: papier.qualite, reference: papier.reference.trim() } },
                'Signature papier enregistrée.',
              ).then((ok) => ok && setPapier(null));
            }}
          >
            <label>
              Qui a signé
              <select
                value={papier.qualite}
                onChange={(e) => setPapier({ ...papier, qualite: e.target.value as 'SORTANT' | 'ENTRANT' })}
              >
                {!p.signatureSortant && (
                  <option value="SORTANT">Le comptable sortant — {p.sortant.nomComplet}</option>
                )}
                {!p.signatureEntrant && (
                  <option value="ENTRANT">Le comptable entrant — {p.entrant.nomComplet}</option>
                )}
              </select>
            </label>
            <label>
              Où est rangé l’original signé
              <input
                required
                minLength={3}
                maxLength={200}
                placeholder="Ex. Classeur Passations 2026, pièce 4"
                value={papier.reference}
                onChange={(e) => setPapier({ ...papier, reference: e.target.value })}
              />
            </label>
            <BoutonIcone
              action="enregistrer"
              avecLibelle
              libelle="Enregistrer la signature"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>

      <Modal ouvert={annulation != null} onFermer={() => setAnnulation(null)} titre="Annuler la passation">
        {annulation != null && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void agir('/annulation', { corps: { motif: annulation.trim() } }, 'Passation annulée.').then(
                (ok) => ok && setAnnulation(null),
              );
            }}
          >
            <p className="muted">
              Le comptable sortant reste en poste. L’inventaire contradictoire déjà créé n’est pas supprimé.
            </p>
            <label>
              Motif
              <input
                required
                minLength={3}
                maxLength={300}
                value={annulation}
                onChange={(e) => setAnnulation(e.target.value)}
              />
            </label>
            <BoutonIcone
              action="supprimer"
              avecLibelle
              libelle="Annuler la passation"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}
