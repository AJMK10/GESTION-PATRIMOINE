import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

import {
  apercuAvantMiseAJour,
  avancer,
  compteARebours,
  DELAI_OBLIGATOIRE_MS,
  ETAPES_MISE_A_JOUR,
  type JournalVersions,
  miseAJourObligatoire,
  type NouveauteVisible,
  nouveautesDepuis,
  nouveautesPour,
} from './mise-a-jour-logique.js';
import { Trait } from './trait.js';

// Fichier identique dans l'application web et l'application mobile : le modifier dans les deux.

const VERSION = __SIGP_VERSION__;
const CLE_VERSION_VUE = 'sigp-version-vue';
const CLE_ECHEANCE = 'sigp-maj-obligatoire';
/** Laissé juste avant le rechargement : la page suivante annonce « mise à jour terminée ». */
const CLE_MAJ_FAITE = 'sigp-maj-faite';
/** Fréquence à laquelle on demande au serveur s'il existe une nouvelle version. */
const INTERVALLE_VERIFICATION_MS = 15 * 60 * 1000;

/** Demande au bandeau d'ouvrir « Voir ce qui change » (recherche lancée depuis les Réglages). */
const EVENEMENT_VOIR_MAJ = 'sigp:voir-mise-a-jour';

/** Version de SIGP en cours d'utilisation sur cet appareil. */
export const VERSION_SIGP = VERSION;

export type ResultatRecherche = 'disponible' | 'a-jour' | 'impossible';

/**
 * Recherche à la demande (bouton des Réglages), en plus de la vérification automatique : si une
 * version plus récente existe, elle est téléchargée et la fenêtre « Voir ce qui change » s'ouvre.
 */
export async function rechercherMiseAJour(): Promise<ResultatRecherche> {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return 'impossible';
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'impossible';
  if (!reg.waiting) {
    try {
      await reg.update();
    } catch {
      return 'impossible';
    }
    const installation = reg.installing;
    if (installation) {
      await new Promise<void>((fini) => {
        installation.addEventListener('statechange', () => {
          if (installation.state !== 'installing') fini();
        });
        window.setTimeout(fini, 30_000);
      });
    }
  }
  if (!reg.waiting) {
    // Page ouverte sans copie locale (première visite) : une version plus récente s'est installée
    // directement ; la page affichée reste l'ancienne tant qu'elle n'est pas rechargée.
    const derniere = (await lireJournal())?.versions[0]?.version;
    if (!derniere || derniere === VERSION) return 'a-jour';
  }
  window.dispatchEvent(new Event(EVENEMENT_VOIR_MAJ));
  return 'disponible';
}

/** Droits de la personne connectée (null : pas connectée ou droits illisibles). */
export type ChargeurPermissions = () => Promise<string[] | null>;

async function lireJournal(): Promise<JournalVersions | null> {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as JournalVersions;
  } catch {
    return null;
  }
}

const attendre = (ms: number) => new Promise<void>((ok) => window.setTimeout(ok, ms));

/**
 * Mise à jour au choix du client : le navigateur garde une copie de la version utilisée ; quand
 * une nouvelle version est prête, un bandeau le signale avec son titre et rien ne change tant que la
 * personne n'a pas cliqué « Mettre à jour ». « Voir ce qui change » détaille AVANT le clic ce que la
 * mise à jour lui apporte (selon ses droits), sa durée et le conseil d'enregistrer. Le clic montre l'avancement en pourcentage, puis la page
 * suivante confirme la version atteinte et ce qui change pour cette personne. Seul un correctif
 * déclaré obligatoire s'installe de lui-même, dix minutes après avoir été annoncé.
 */
export function MiseAJour({ chargerPermissions }: { chargerPermissions: ChargeurPermissions }) {
  const [disponible, setDisponible] = useState(false);
  const [apercu, setApercu] = useState<{ versionCible: string; nouveautes: NouveauteVisible[] } | null>(null);
  const [details, setDetails] = useState(false);
  const [echeance, setEcheance] = useState<number | null>(null);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [progression, setProgression] = useState<{ pourcent: number; etape: number } | null>(null);
  const enCours = useRef(false);
  const cible = useRef(0);
  const finChangement = useRef<(() => void) | null>(null);

  // Service worker : détection d'une version en attente, vérifications régulières.
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    const avaitControleur = Boolean(navigator.serviceWorker.controller);
    let rechargement = false;
    const surChangement = () => {
      // Notre propre mise à jour : la barre de progression se charge du rechargement.
      if (enCours.current) {
        finChangement.current?.();
        return;
      }
      // Un autre onglet a mis à jour : celui-ci recharge aussi, sinon il garderait des fichiers
      // supprimés de la copie locale.
      if (!avaitControleur || rechargement) return;
      rechargement = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', surChangement);
    let minuterie: number | undefined;
    registerSW({
      immediate: true,
      onNeedRefresh() {
        setDisponible(true);
      },
      onRegisteredSW(_url, registration) {
        if (!registration) return;
        const verifier = () => {
          if (document.visibilityState === 'visible') void registration.update().catch(() => undefined);
        };
        minuterie = window.setInterval(verifier, INTERVALLE_VERIFICATION_MS);
        document.addEventListener('visibilitychange', verifier);
      },
    });
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', surChangement);
      if (minuterie) window.clearInterval(minuterie);
    };
  }, []);

  // Recherche lancée depuis les Réglages : montrer tout de suite ce qui change.
  useEffect(() => {
    const voir = () => {
      setDisponible(true);
      setDetails(true);
    };
    window.addEventListener(EVENEMENT_VOIR_MAJ, voir);
    return () => window.removeEventListener(EVENEMENT_VOIR_MAJ, voir);
  }, []);

  // Correctif obligatoire : compte à rebours de dix minutes, puis mise à jour d'office.
  useEffect(() => {
    if (!disponible) return;
    let annule = false;
    void Promise.all([lireJournal(), chargerPermissions().catch(() => null)]).then(([journal, droits]) => {
      if (annule || !journal) return;
      setApercu({
        versionCible: journal.versions[0]?.version ?? '',
        nouveautes: apercuAvantMiseAJour(journal, VERSION, droits),
      });
      if (!miseAJourObligatoire(journal, VERSION)) return;
      // L'échéance est gardée : fermer et rouvrir la page ne relance pas les dix minutes.
      const version = journal.versions[0]?.version ?? '';
      let fin = Date.now() + DELAI_OBLIGATOIRE_MS;
      try {
        const garde = JSON.parse(window.localStorage.getItem(CLE_ECHEANCE) ?? 'null') as {
          version: string;
          echeance: number;
        } | null;
        if (garde?.version === version) fin = garde.echeance;
        else window.localStorage.setItem(CLE_ECHEANCE, JSON.stringify({ version, echeance: fin }));
      } catch {
        // stockage indisponible : échéance de cette page seulement
      }
      setEcheance((e) => e ?? fin);
    });
    return () => {
      annule = true;
    };
  }, [disponible, chargerPermissions]);

  useEffect(() => {
    if (echeance === null) return;
    const t = window.setInterval(() => setMaintenant(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [echeance]);

  async function lancer() {
    if (enCours.current) return;
    enCours.current = true;
    setDetails(false);
    cible.current = ETAPES_MISE_A_JOUR[0].jusqua;
    setProgression({ pourcent: 0, etape: 0 });
    const animation = window.setInterval(
      () => setProgression((p) => p && { ...p, pourcent: avancer(p.pourcent, cible.current) }),
      60,
    );
    // 1. Préparation : quelle version va-t-on atteindre ?
    const [journal] = await Promise.all([lireJournal(), attendre(900)]);
    const versionCible = journal?.versions[0]?.version ?? '';
    // 2. Installation : la nouvelle version, déjà téléchargée, est vérifiée.
    cible.current = ETAPES_MISE_A_JOUR[1].jusqua;
    setProgression((p) => p && { ...p, etape: 1 });
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    await attendre(1600);
    // 3. Redémarrage : la barre atteint 100 %, puis la nouvelle version prend la main. Elle le fait
    // en dernier, car son activation recharge la page.
    cible.current = ETAPES_MISE_A_JOUR[2].jusqua;
    setProgression((p) => p && { ...p, etape: 2 });
    await attendre(1500);
    window.clearInterval(animation);
    setProgression({ pourcent: 100, etape: 2 });
    try {
      window.localStorage.setItem(CLE_MAJ_FAITE, JSON.stringify({ de: VERSION, a: versionCible }));
    } catch {
      // stockage indisponible : la nouvelle page annoncera la mise à jour sans l'ancienne version
    }
    await attendre(400);
    const recharger = () => window.location.reload();
    finChangement.current = recharger;
    if (reg?.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      // Filet de sécurité si le changement de version n'est pas signalé.
      window.setTimeout(recharger, 4000);
    } else {
      recharger();
    }
  }

  useEffect(() => {
    if (echeance !== null && maintenant >= echeance) void lancer();
  }, [echeance, maintenant]);

  const titreMaj = apercu?.nouveautes[0]?.titre;

  return (
    <>
      {disponible && (
        <div
          className={`bandeau-mise-a-jour${echeance !== null && !progression ? ' obligatoire' : ''}${progression ? ' en-cours' : ''}`}
          role="status"
          aria-live="polite"
        >
          {progression ? (
            <div className="maj-progression">
              <div className="maj-progression-texte">
                <strong>Mise à jour de SIGP en cours</strong>
                <span>{ETAPES_MISE_A_JOUR[progression.etape]?.libelle}</span>
                <span className="maj-pourcent">{Math.floor(progression.pourcent)} %</span>
              </div>
              <div
                className="maj-barre"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor(progression.pourcent)}
              >
                <span style={{ width: `${progression.pourcent}%` }} />
              </div>
            </div>
          ) : (
            <>
              <span className="bandeau-mise-a-jour-icone" aria-hidden="true">
                ⟳
              </span>
              <span>
                <strong>
                  Une mise à jour de SIGP est disponible
                  {titreMaj ? ` : ${titreMaj}` : ''}.
                </strong>{' '}
                {echeance !== null
                  ? `Correctif important : la mise à jour se fera automatiquement dans ${compteARebours(echeance - maintenant)}.`
                  : 'Vous gardez votre version actuelle tant que vous ne cliquez pas.'}
              </span>
              <button type="button" className="bandeau-mise-a-jour-details" onClick={() => setDetails(true)}>
                Voir ce qui change
              </button>
              <button type="button" className="bandeau-mise-a-jour-bouton" onClick={() => void lancer()}>
                Mettre à jour maintenant
              </button>
            </>
          )}
        </div>
      )}
      {disponible && details && !progression && (
        <AvantMiseAJour
          versionCible={apercu?.versionCible ?? ''}
          nouveautes={apercu?.nouveautes ?? null}
          resteObligatoire={echeance !== null ? compteARebours(echeance - maintenant) : null}
          onPlusTard={() => setDetails(false)}
          onMettreAJour={() => void lancer()}
        />
      )}
      <MiseAJourTerminee chargerPermissions={chargerPermissions} />
    </>
  );
}

/** Avant le clic : ce que la mise à jour change pour la personne, sa durée, et quoi faire avant. */
function AvantMiseAJour({
  versionCible,
  nouveautes,
  resteObligatoire,
  onPlusTard,
  onMettreAJour,
}: {
  versionCible: string;
  /** null : nouveautés en cours de chargement. */
  nouveautes: NouveauteVisible[] | null;
  resteObligatoire: string | null;
  onPlusTard: () => void;
  onMettreAJour: () => void;
}) {
  useEffect(() => {
    const echap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onPlusTard();
    };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onPlusTard]);

  return (
    <div className="maj-terminee-fond" role="presentation" onClick={onPlusTard}>
      <div
        className="maj-terminee"
        role="dialog"
        aria-modal="true"
        aria-labelledby="maj-avant-titre"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="maj-terminee-coche maj-avant-icone" aria-hidden="true">
          ⟳
        </span>
        <h2 id="maj-avant-titre">Nouvelle version de SIGP</h2>
        {versionCible && versionCible !== VERSION && (
          <p className="maj-terminee-version maj-avant-version">
            Vous passerez de la version <strong>{VERSION}</strong> à la version{' '}
            <strong>{versionCible}</strong>.
          </p>
        )}
        {nouveautes === null ? (
          <p className="maj-terminee-sous">Chargement des nouveautés…</p>
        ) : nouveautes.length > 0 ? (
          <>
            <p className="maj-terminee-sous">Ce qui change pour vous :</p>
            {nouveautes.map((v) => (
              <section key={v.version}>
                {v.titre && <h3>{v.titre}</h3>}
                <ul>
                  {v.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <p className="maj-terminee-sous">
            Améliorations de fiabilité et corrections : rien ne change dans votre façon de travailler.
          </p>
        )}
        <div className="maj-avant-infos">
          <p>
            <Trait nom="clock" /> Durée : quelques secondes. La page se recharge ensuite toute seule.
          </p>
          <p>
            <Trait nom="save" /> Enregistrez d’abord ce que vous êtes en train de saisir.
          </p>
          {resteObligatoire !== null && (
            <p>
              <Trait nom="triangle-alert" /> Correctif important : il s’installera automatiquement dans{' '}
              {resteObligatoire}.
            </p>
          )}
        </div>
        <div className="maj-avant-boutons">
          <button type="button" className="maj-terminee-bouton secondaire" onClick={onPlusTard}>
            Plus tard
          </button>
          <button type="button" className="maj-terminee-bouton" onClick={onMettreAJour}>
            Mettre à jour maintenant
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Après une mise à jour, une seule fois : confirme la version atteinte et explique ce qui change,
 * en ne gardant que ce qui concerne la personne (selon ses droits).
 */
function MiseAJourTerminee({ chargerPermissions }: { chargerPermissions: ChargeurPermissions }) {
  const [annonce, setAnnonce] = useState<{ nouveautes: NouveauteVisible[] } | null>(null);

  useEffect(() => {
    let vue: string | null = null;
    let faite: { de?: string } | null = null;
    try {
      vue = window.localStorage.getItem(CLE_VERSION_VUE);
      faite = JSON.parse(window.localStorage.getItem(CLE_MAJ_FAITE) ?? 'null') as { de?: string } | null;
      window.localStorage.setItem(CLE_VERSION_VUE, VERSION);
      window.localStorage.removeItem(CLE_MAJ_FAITE);
    } catch {
      return;
    }
    const depuis = faite?.de ?? vue;
    // Première visite sur ce navigateur, ou rien de nouveau : rien à annoncer.
    if (!depuis || depuis === VERSION) return;
    let annule = false;
    void Promise.all([lireJournal(), chargerPermissions().catch(() => null)]).then(([journal, droits]) => {
      if (annule) return;
      const versions = journal ? nouveautesDepuis(journal, depuis, VERSION) : [];
      setAnnonce({ nouveautes: nouveautesPour(versions, droits) });
    });
    return () => {
      annule = true;
    };
  }, [chargerPermissions]);

  if (!annonce) return null;
  const fermer = () => setAnnonce(null);
  return (
    <div className="maj-terminee-fond" role="presentation" onClick={fermer}>
      <div
        className="maj-terminee"
        role="dialog"
        aria-modal="true"
        aria-labelledby="maj-terminee-titre"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="maj-terminee-coche" aria-hidden="true">
          ✓
        </span>
        <h2 id="maj-terminee-titre">Mise à jour terminée</h2>
        <p className="maj-terminee-version">
          Vous êtes maintenant à la version <strong>{VERSION}</strong>.
        </p>
        {annonce.nouveautes.length > 0 ? (
          <>
            <p className="maj-terminee-sous">Ce qui change pour vous :</p>
            {annonce.nouveautes.map((v) => (
              <section key={v.version}>
                {v.titre && <h3>{v.titre}</h3>}
                <ul>
                  {v.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <p className="maj-terminee-sous">
            Améliorations de fiabilité et corrections : rien ne change dans votre façon de travailler.
          </p>
        )}
        <button type="button" className="maj-terminee-bouton" onClick={fermer}>
          J’ai compris
        </button>
      </div>
    </div>
  );
}
