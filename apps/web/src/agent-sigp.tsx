import { useCallback, useEffect, useMemo, useState } from 'react';

import { appeler, type BienResume, ErreurApi } from './api.js';
import { ChoixBien } from './choix-bien.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';

// Types échangés avec l'API (apps/api/src/supervision/supervision.service.ts).
type EtatPoste = 'INCONNU' | 'BON' | 'ATTENTION' | 'PANNE';
type JetonInscription = {
  id: string;
  libelle: string;
  apercu: string;
  expireLe: string;
  nombreInscriptions: number;
  statut: 'ACTIF' | 'EXPIRE' | 'REVOQUE';
  creeLe: string;
  creePar: string;
};
type AlertePoste = {
  id: string;
  code: string;
  libelle: string;
  niveau: 'ATTENTION' | 'PANNE';
  message: string;
  apparueLe: string;
  derniereFoisLe: string;
  resolueLe: string | null;
  demandeInterventionNumero: string | null;
};
type PosteSupervise = {
  id: string;
  nomMachine: string;
  numeroSerie: string | null;
  fabricant: string | null;
  modele: string | null;
  systeme: string | null;
  versionAgent: string | null;
  etat: EtatPoste;
  bien: { id: string; code: string; libelle: string } | null;
  rattachement: 'AUTOMATIQUE' | 'MANUEL' | null;
  inscritLe: string;
  dernierReleveLe: string | null;
  derniereAdresseIp: string | null;
  silencieux: boolean;
  alertesOuvertes: number;
  retire: boolean;
};
type Sante = {
  disques: {
    nom: string;
    type: string | null;
    tailleGo: number | null;
    sante: string | null;
    predictionPanne: boolean;
    usurePourcent: number | null;
    temperatureC: number | null;
  }[];
  volumes: { lettre: string; tailleGo: number; libreGo: number }[];
  batterie: { capaciteConcueMwh: number; capacitePleineMwh: number } | null;
  temperatureC: number | null;
  memoireGo: number | null;
  plantages7j: number;
  arretsBrutaux7j: number;
  erreursMemoire7j: number;
  demarreLe: string | null;
};
type DetailPoste = PosteSupervise & {
  adressesMac: string[];
  sante: Sante | null;
  alertes: AlertePoste[];
  releves: { recuLe: string; etat: string }[];
};

const ETATS: Record<EtatPoste, { libelle: string; ton: string }> = {
  BON: { libelle: 'Bon état', ton: 'succes' },
  ATTENTION: { libelle: 'À surveiller', ton: 'attente' },
  PANNE: { libelle: 'En panne', ton: 'erreur' },
  INCONNU: { libelle: 'Pas encore relevé', ton: 'attente' },
};

const FILTRES = [
  ['tous', 'Toutes'],
  ['panne', 'En panne'],
  ['attention', 'À surveiller'],
  ['silencieux', 'Silencieuses'],
  ['libres', 'Sans bien rattaché'],
] as const;
type Filtre = (typeof FILTRES)[number][0];

const DUREES = [
  { jours: 7, libelle: '7 jours (conseillé)' },
  { jours: 30, libelle: '30 jours' },
  { jours: 90, libelle: '90 jours (maximum)' },
] as const;

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');
const dateHeure = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'Jamais';
const SANTE_DISQUE: Record<string, string> = { healthy: 'Bon', warning: 'Fatigué', unhealthy: 'Défaillant' };
const santeDisque = (s: string | null) => (s ? (SANTE_DISQUE[s.toLowerCase()] ?? s) : null);
const nb = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const go = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('fr-FR')} Go`);

function erreur(e: unknown, defaut: string) {
  return e instanceof ErreurApi ? e.message : defaut;
}

/**
 * Agent SIGP (matrice comparative n° 31) : un petit programme installé sur chaque ordinateur le
 * reconnaît par son numéro de série (même si l'étiquette a été arrachée), le compte pendant les
 * inventaires et fait remonter ses pannes à la maintenance.
 */
export function AgentSigp({
  entiteId,
  peutGerer,
  posteInitial,
}: {
  entiteId: string;
  peutGerer: boolean;
  /** Ouvert depuis une notification. */
  posteInitial?: string | undefined;
}) {
  const [postes, setPostes] = useState<PosteSupervise[]>([]);
  const [jetons, setJetons] = useState<JetonInscription[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [nouveauJeton, setNouveauJeton] = useState<{ libelle: string; dureeJours: number } | null>(null);
  const [jetonCree, setJetonCree] = useState<string | null>(null);
  const [copie, setCopie] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailPoste | null>(null);
  const [bienChoisi, setBienChoisi] = useState<BienResume | null>(null);
  const [motifRetrait, setMotifRetrait] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const [p, j] = await Promise.all([
        appeler<PosteSupervise[]>('/api/v1/agent-sigp/gestion/postes', { entiteId }),
        peutGerer
          ? appeler<JetonInscription[]>('/api/v1/agent-sigp/gestion/jetons', { entiteId })
          : Promise.resolve([]),
      ]);
      setPostes(p);
      setJetons(j);
    } catch (e) {
      setMessage(erreur(e, 'Chargement impossible.'));
    }
  }, [entiteId, peutGerer]);

  const ouvrir = useCallback(
    async (id: string) => {
      try {
        setBienChoisi(null);
        setMotifRetrait(null);
        setDetail(await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${id}`, { entiteId }));
      } catch (e) {
        setMessage(erreur(e, 'Machine introuvable.'));
      }
    },
    [entiteId],
  );

  useEffect(() => {
    void charger();
  }, [charger]);
  useEffect(() => {
    if (posteInitial) void ouvrir(posteInitial);
  }, [posteInitial, ouvrir]);

  const actifs = useMemo(() => postes.filter((p) => !p.retire), [postes]);
  const compte = useMemo(
    () => ({
      tous: actifs.length,
      panne: actifs.filter((p) => p.etat === 'PANNE').length,
      attention: actifs.filter((p) => p.etat === 'ATTENTION').length,
      silencieux: actifs.filter((p) => p.silencieux).length,
      libres: actifs.filter((p) => !p.bien).length,
    }),
    [actifs],
  );
  const affiches = actifs.filter((p) =>
    filtre === 'panne'
      ? p.etat === 'PANNE'
      : filtre === 'attention'
        ? p.etat === 'ATTENTION'
        : filtre === 'silencieux'
          ? p.silencieux
          : filtre === 'libres'
            ? !p.bien
            : true,
  );
  const origine = typeof window === 'undefined' ? 'https://sigp-web.onrender.com' : window.location.origin;

  async function creerJeton(f: { libelle: string; dureeJours: number }) {
    setEnCours(true);
    setMessage(null);
    try {
      const r = await appeler<{ jeton: string }>('/api/v1/agent-sigp/gestion/jetons', {
        entiteId,
        method: 'POST',
        corps: { libelle: f.libelle.trim(), dureeJours: f.dureeJours },
      });
      setNouveauJeton(null);
      setCopie(null);
      setJetonCree(r.jeton);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Création refusée.'));
    } finally {
      setEnCours(false);
    }
  }

  async function revoquerJeton(j: JetonInscription) {
    setEnCours(true);
    try {
      await appeler(`/api/v1/agent-sigp/gestion/jetons/${j.id}/revocation`, {
        entiteId,
        method: 'POST',
        corps: {},
      });
      setMessage(
        `✓ Jeton « ${j.libelle} » révoqué : il n’inscrit plus de machine. Les machines déjà inscrites continuent.`,
      );
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Révocation refusée.'));
    } finally {
      setEnCours(false);
    }
  }

  async function rattacher(poste: DetailPoste, bienId: string | null) {
    setEnCours(true);
    try {
      const d = await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}/rattachement`, {
        entiteId,
        method: 'POST',
        corps: { bienId },
      });
      setDetail(d);
      setBienChoisi(null);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Rattachement refusé.'));
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(poste: DetailPoste, motif: string) {
    setEnCours(true);
    try {
      await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/retrait`, {
        entiteId,
        method: 'POST',
        corps: { motif: motif.trim() },
      });
      setDetail(null);
      setMessage(`✓ « ${poste.nomMachine} » retirée : sa clé ne fonctionne plus.`);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Retrait refusé.'));
    } finally {
      setEnCours(false);
    }
  }

  async function copier(texte: string, quoi: string) {
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(quoi);
    } catch {
      setMessage('Copie impossible : sélectionnez le texte et copiez-le à la main.');
    }
  }

  const commande = jetonCree ? `sigp-agent.exe installer --serveur ${origine} --jeton ${jetonCree}` : '';

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Agent SIGP sur les ordinateurs</h1>
            <p>
              Un petit programme installé sur chaque ordinateur Windows le reconnaît par son numéro de série,
              même sans étiquette, le compte pendant les inventaires et signale ses pannes (disque, batterie,
              surchauffe, plantages) à la maintenance.
            </p>
          </div>
          {peutGerer && (
            <BoutonIcone
              action="cle"
              avecLibelle
              libelle="Créer un jeton d’installation"
              onClick={() => setNouveauJeton({ libelle: '', dureeJours: 7 })}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <div className="agent-sigp-resume">
            {FILTRES.map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                className={`agent-sigp-filtre${filtre === cle ? ' actif' : ''}${cle === 'panne' && compte.panne > 0 ? ' alerte' : ''}`}
                aria-pressed={filtre === cle}
                onClick={() => setFiltre(cle)}
              >
                <strong>{compte[cle]}</strong>
                <span>{libelle}</span>
              </button>
            ))}
          </div>
          <div className="table-wrap">
            <table
              className="tableau tableau-hover org-table"
              aria-label="Ordinateurs suivis par l’agent SIGP"
            >
              <thead>
                <tr>
                  <th>Ordinateur</th>
                  <th>Bien dans SIGP</th>
                  <th>État</th>
                  <th>Dernier relevé</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {affiches.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      {actifs.length === 0
                        ? 'Aucun ordinateur pour l’instant : installez l’agent (explications ci-dessous).'
                        : 'Aucun ordinateur dans ce filtre.'}
                    </td>
                  </tr>
                )}
                {affiches.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.nomMachine}</strong>
                      <br />
                      <small className="muted">
                        {[p.fabricant, p.modele].filter(Boolean).join(' ') || 'Modèle inconnu'}
                        {p.numeroSerie ? ` · n° ${p.numeroSerie}` : ''}
                      </small>
                    </td>
                    <td>
                      {p.bien ? (
                        <>
                          <strong>{p.bien.code}</strong>
                          <br />
                          <small className="muted">
                            {p.bien.libelle}
                            {p.rattachement === 'AUTOMATIQUE' ? ' · reconnu par son n° de série' : ''}
                          </small>
                        </>
                      ) : (
                        <span className="badge-attribution badge-attribution-attente">À rattacher</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge-attribution badge-attribution-${ETATS[p.etat].ton}`}>
                        {ETATS[p.etat].libelle}
                      </span>
                      {p.alertesOuvertes > 0 && (
                        <>
                          <br />
                          <small className="muted">
                            {p.alertesOuvertes} alerte{p.alertesOuvertes > 1 ? 's' : ''}
                          </small>
                        </>
                      )}
                    </td>
                    <td>
                      {dateHeure(p.dernierReleveLe)}
                      {p.silencieux && (
                        <>
                          <br />
                          <span className="badge-attribution badge-attribution-attente">
                            Silencieuse depuis 7 jours
                          </span>
                        </>
                      )}
                    </td>
                    <td className="col-actions">
                      <BoutonIcone
                        action="voir"
                        libelle="Voir la machine"
                        onClick={() => void ouvrir(p.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <details className="agent-sigp-aide" open={actifs.length === 0}>
            <summary>Installer l’agent sur les ordinateurs</summary>
            <ol>
              <li>
                Téléchargez l’agent :{' '}
                <a href="/telechargements/sigp-agent.exe" download>
                  sigp-agent.exe
                </a>{' '}
                (Windows 10 et 11, processeur Intel ou AMD) ou{' '}
                <a href="/telechargements/sigp-agent-arm64.exe" download>
                  sigp-agent-arm64.exe
                </a>{' '}
                (processeur ARM, ex. Snapdragon).
              </li>
              <li>
                {peutGerer
                  ? 'Créez un jeton d’installation (bouton en haut).'
                  : 'Demandez un jeton d’installation à votre administrateur SIGP.'}
              </li>
              <li>
                Sur chaque ordinateur, ouvrez l’invite de commandes <strong>en tant qu’administrateur</strong>{' '}
                et lancez la commande donnée avec le jeton. Le service informatique peut aussi la déployer sur
                tout le parc (stratégie de groupe, Intune, script de démarrage).
              </li>
              <li>
                L’ordinateur apparaît ici aussitôt. S’il a le même numéro de série qu’un bien de SIGP, il y
                est rattaché tout seul ; sinon, rattachez-le à la main.
              </li>
            </ol>
            <ul>
              <li>
                L’agent ne lit que l’état du matériel. Il ne lit jamais les fichiers, la navigation, l’écran
                ou le clavier. La commande <code>sigp-agent.exe apercu</code> montre exactement ce qui est
                envoyé.
              </li>
              <li>
                Il envoie un relevé chaque heure, en HTTPS, avec une clé propre à la machine, chiffrée par
                Windows.
              </li>
              <li>
                Tant que l’agent n’est pas signé numériquement, Windows peut afficher « Windows a protégé
                votre ordinateur » quand on le lance à la main : cliquez sur « Informations complémentaires »
                puis « Exécuter quand même ». Un déploiement par le service informatique n’affiche pas ce
                message.
              </li>
              <li>
                Pendant un inventaire ouvert, un ordinateur vu en marche compte comme trouvé à son lieu prévu,
                avec la mention « Vu en marche par l’agent SIGP ».
              </li>
              <li>
                Pour retirer l’agent d’une machine : <code>sigp-agent.exe desinstaller</code>.
              </li>
            </ul>
          </details>
        </div>
      </div>

      {peutGerer && (
        <div className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>Jetons d’installation</h2>
              <p>Un jeton sert à inscrire des machines pendant sa durée. Il n’ouvre aucun accès aux biens.</p>
            </div>
          </div>
          <div className="ak-card-body">
            <div className="table-wrap">
              <table className="tableau org-table" aria-label="Jetons d’installation">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Jeton</th>
                    <th>Valable jusqu’au</th>
                    <th>Machines inscrites</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jetons.length === 0 && (
                    <tr>
                      <td colSpan={6}>Aucun jeton pour l’instant.</td>
                    </tr>
                  )}
                  {jetons.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <strong>{j.libelle}</strong>
                        <br />
                        <small className="muted">
                          Créé le {date(j.creeLe)} par {j.creePar}
                        </small>
                      </td>
                      <td>
                        <code>{j.apercu}</code>
                      </td>
                      <td>{date(j.expireLe)}</td>
                      <td>{j.nombreInscriptions}</td>
                      <td>
                        <span
                          className={`badge-attribution badge-attribution-${j.statut === 'ACTIF' ? 'succes' : j.statut === 'EXPIRE' ? 'attente' : 'erreur'}`}
                        >
                          {j.statut === 'ACTIF' ? 'Actif' : j.statut === 'EXPIRE' ? 'Expiré' : 'Révoqué'}
                        </span>
                      </td>
                      <td className="col-actions">
                        {j.statut === 'ACTIF' && (
                          <BoutonIcone
                            action="supprimer"
                            libelle="Révoquer le jeton"
                            disabled={enCours}
                            onClick={() => void revoquerJeton(j)}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <Modal
        ouvert={nouveauJeton != null}
        onFermer={() => setNouveauJeton(null)}
        titre="Créer un jeton d’installation"
        sousTitre="Choisissez la durée la plus courte possible : le temps d’équiper les machines."
      >
        {nouveauJeton && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void creerJeton(nouveauJeton);
            }}
          >
            <label>
              Nom du jeton
              <input
                required
                minLength={3}
                maxLength={80}
                placeholder="Ex. Ordinateurs du siège, décembre"
                value={nouveauJeton.libelle}
                onChange={(e) => setNouveauJeton({ ...nouveauJeton, libelle: e.target.value })}
              />
            </label>
            <label>
              Durée de validité
              <select
                value={nouveauJeton.dureeJours}
                onChange={(e) => setNouveauJeton({ ...nouveauJeton, dureeJours: Number(e.target.value) })}
              >
                {DUREES.map((d) => (
                  <option key={d.jours} value={d.jours}>
                    {d.libelle}
                  </option>
                ))}
              </select>
            </label>
            <div className="agent-sigp-actions">
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => setNouveauJeton(null)}
              >
                Annuler
              </button>
              <button type="submit" className="bouton" disabled={enCours}>
                Créer le jeton
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        ouvert={jetonCree != null}
        onFermer={() => setJetonCree(null)}
        titre="Jeton créé : copiez-le maintenant"
        sousTitre="Il ne sera plus jamais affiché. Ne l’envoyez pas par e-mail ; donnez-le au service informatique de vive voix ou dans son coffre à secrets."
        largeur="lg"
      >
        {jetonCree && (
          <div className="agent-sigp-jeton">
            <p>Commande à lancer sur chaque ordinateur (invite de commandes en administrateur) :</p>
            <pre className="cles-api-exemple">{commande}</pre>
            <div className="agent-sigp-actions">
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => void copier(jetonCree, 'jeton')}
              >
                {copie === 'jeton' ? '✓ Jeton copié' : 'Copier le jeton seul'}
              </button>
              <button type="button" className="bouton" onClick={() => void copier(commande, 'commande')}>
                {copie === 'commande' ? '✓ Commande copiée' : 'Copier la commande'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={detail != null}
        onFermer={() => setDetail(null)}
        titre={detail?.nomMachine ?? ''}
        sousTitre={
          detail
            ? `${[detail.fabricant, detail.modele].filter(Boolean).join(' ')}${detail.numeroSerie ? ` · n° de série ${detail.numeroSerie}` : ''}`
            : ''
        }
        largeur="lg"
      >
        {detail && (
          <div className="agent-sigp-detail">
            <p>
              <span className={`badge-attribution badge-attribution-${ETATS[detail.etat].ton}`}>
                {ETATS[detail.etat].libelle}
              </span>{' '}
              <small className="muted">
                Dernier relevé : {dateHeure(detail.dernierReleveLe)}
                {detail.derniereAdresseIp ? ` depuis ${detail.derniereAdresseIp}` : ''} ·{' '}
                {detail.systeme ?? 'Windows'} · agent {detail.versionAgent ?? '?'}
              </small>
            </p>

            <h3>Pannes et alertes</h3>
            {detail.alertes.length === 0 ? (
              <p className="muted">Aucune alerte.</p>
            ) : (
              <ul className="agent-sigp-alertes">
                {detail.alertes.map((a) => (
                  <li
                    key={a.id}
                    className={a.resolueLe ? 'resolue' : a.niveau === 'PANNE' ? 'panne' : 'attention'}
                  >
                    <strong>{a.libelle}</strong> — {a.message}
                    <br />
                    <small className="muted">
                      Depuis le {dateHeure(a.apparueLe)}
                      {a.resolueLe ? ` · résolue le ${dateHeure(a.resolueLe)}` : ''}
                      {a.demandeInterventionNumero
                        ? ` · demande d’intervention ${a.demandeInterventionNumero}`
                        : ''}
                    </small>
                  </li>
                ))}
              </ul>
            )}

            {detail.sante && (
              <>
                <h3>État du matériel</h3>
                <table className="tableau agent-sigp-sante">
                  <tbody>
                    {detail.sante.disques.map((d, i) => (
                      <tr key={`d${i}`}>
                        <th>Disque {d.nom}</th>
                        <td>
                          {[
                            d.type,
                            go(d.tailleGo),
                            santeDisque(d.sante),
                            d.usurePourcent != null ? `usure ${nb(d.usurePourcent)} %` : null,
                            d.temperatureC != null ? `${nb(d.temperatureC)} °C` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          {d.predictionPanne ? ' · panne annoncée' : ''}
                        </td>
                      </tr>
                    ))}
                    {detail.sante.volumes.map((v) => (
                      <tr key={v.lettre}>
                        <th>Lecteur {v.lettre}</th>
                        <td>
                          {go(v.libreGo)} libres sur {go(v.tailleGo)}
                        </td>
                      </tr>
                    ))}
                    {detail.sante.batterie && (
                      <tr>
                        <th>Batterie</th>
                        <td>
                          {Math.round(
                            (detail.sante.batterie.capacitePleineMwh /
                              detail.sante.batterie.capaciteConcueMwh) *
                              100,
                          )}{' '}
                          % de sa charge d’origine
                        </td>
                      </tr>
                    )}
                    <tr>
                      <th>Mémoire</th>
                      <td>{go(detail.sante.memoireGo)}</td>
                    </tr>
                    {detail.sante.temperatureC != null && (
                      <tr>
                        <th>Température</th>
                        <td>{nb(detail.sante.temperatureC)} °C</td>
                      </tr>
                    )}
                    <tr>
                      <th>Sur 7 jours</th>
                      <td>
                        {detail.sante.plantages7j} plantage(s), {detail.sante.arretsBrutaux7j} arrêt(s)
                        brutal(aux), {detail.sante.erreursMemoire7j} erreur(s) matérielle(s) grave(s)
                      </td>
                    </tr>
                    {detail.sante.demarreLe && (
                      <tr>
                        <th>Démarrée le</th>
                        <td>{dateHeure(detail.sante.demarreLe)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </>
            )}

            <h3>Bien dans SIGP</h3>
            {detail.bien ? (
              <p>
                <strong>{detail.bien.code}</strong> — {detail.bien.libelle}
                {detail.rattachement === 'AUTOMATIQUE'
                  ? ' (reconnu par son numéro de série)'
                  : ' (rattaché à la main)'}
                {peutGerer && !detail.retire && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="lien-action"
                      disabled={enCours}
                      onClick={() => void rattacher(detail, null)}
                    >
                      Détacher
                    </button>
                  </>
                )}
              </p>
            ) : peutGerer && !detail.retire ? (
              <div className="agent-sigp-rattacher">
                <ChoixBien
                  entiteId={entiteId}
                  statuts={['EN_SERVICE', 'EN_STOCK', 'EN_PRET']}
                  bien={bienChoisi}
                  onChoisir={setBienChoisi}
                />
                {bienChoisi && (
                  <button
                    type="button"
                    className="bouton"
                    disabled={enCours}
                    onClick={() => void rattacher(detail, bienChoisi.id)}
                  >
                    Rattacher à ce bien
                  </button>
                )}
              </div>
            ) : (
              <p className="muted">Aucun bien rattaché.</p>
            )}

            {peutGerer && !detail.retire && (
              <div className="agent-sigp-retrait">
                {motifRetrait == null ? (
                  <button
                    type="button"
                    className="bouton bouton-secondaire"
                    onClick={() => setMotifRetrait('')}
                  >
                    Retirer cette machine
                  </button>
                ) : (
                  <form
                    className="formulaire"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void retirer(detail, motifRetrait);
                    }}
                  >
                    <label>
                      Pourquoi la retirer ? (sa clé cessera de fonctionner)
                      <input
                        required
                        minLength={3}
                        maxLength={300}
                        placeholder="Ex. machine sortie du parc, volée, réinstallée"
                        value={motifRetrait}
                        onChange={(e) => setMotifRetrait(e.target.value)}
                      />
                    </label>
                    <div className="agent-sigp-actions">
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => setMotifRetrait(null)}
                      >
                        Annuler
                      </button>
                      <button type="submit" className="bouton bouton-danger" disabled={enCours}>
                        Retirer
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
