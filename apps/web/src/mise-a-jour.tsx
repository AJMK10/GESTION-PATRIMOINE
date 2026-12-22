import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

import {
  compteARebours,
  DELAI_OBLIGATOIRE_MS,
  type JournalVersions,
  miseAJourObligatoire,
  nouveautesDepuis,
  type VersionPubliee,
} from './mise-a-jour-logique.js';
import { Modal } from './modal.js';

const VERSION = __SIGP_VERSION__;
const CLE_VERSION_VUE = 'sigp-version-vue';
const CLE_ECHEANCE = 'sigp-maj-obligatoire';
/** Fréquence à laquelle on demande au serveur s'il existe une nouvelle version. */
const INTERVALLE_VERIFICATION_MS = 15 * 60 * 1000;

async function lireJournal(): Promise<JournalVersions | null> {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as JournalVersions;
  } catch {
    return null;
  }
}

/**
 * Mise à jour au choix du client : le navigateur garde une copie de la version utilisée ; quand
 * une nouvelle version est prête, un bandeau le signale et rien ne change tant que la personne
 * n'a pas cliqué « Mettre à jour ». Seul un correctif déclaré obligatoire s'installe de lui-même,
 * dix minutes après avoir été annoncé.
 */
export function MiseAJour() {
  const [disponible, setDisponible] = useState(false);
  const [echeance, setEcheance] = useState<number | null>(null);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [enCours, setEnCours] = useState(false);
  const appliquer = useRef<(() => void) | null>(null);

  // Service worker : détection d'une version en attente, vérifications régulières.
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    const avaitControleur = Boolean(navigator.serviceWorker.controller);
    let rechargement = false;
    // Un autre onglet a mis à jour : celui-ci recharge aussi, sinon il garderait des fichiers
    // supprimés de la copie locale.
    const surChangement = () => {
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
    // Activer la version en attente puis recharger (le rechargement suit le changement de
    // service worker ; filet de sécurité au bout de 4 s si l'événement n'arrive pas).
    appliquer.current = () => {
      void navigator.serviceWorker.getRegistration().then((reg) => {
        reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(() => {
          rechargement = true;
          window.location.reload();
        }, 4000);
      });
    };
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', surChangement);
      if (minuterie) window.clearInterval(minuterie);
    };
  }, []);

  // Correctif obligatoire : compte à rebours de dix minutes, puis mise à jour d'office.
  useEffect(() => {
    if (!disponible) return;
    let annule = false;
    void lireJournal().then((journal) => {
      if (annule || !journal || !miseAJourObligatoire(journal, VERSION)) return;
      // L'échéance est gardée : fermer et rouvrir la page ne relance pas les dix minutes.
      const cible = journal.versions[0]?.version ?? '';
      let fin = Date.now() + DELAI_OBLIGATOIRE_MS;
      try {
        const garde = JSON.parse(window.localStorage.getItem(CLE_ECHEANCE) ?? 'null') as {
          version: string;
          echeance: number;
        } | null;
        if (garde?.version === cible) fin = garde.echeance;
        else window.localStorage.setItem(CLE_ECHEANCE, JSON.stringify({ version: cible, echeance: fin }));
      } catch {
        // stockage indisponible : échéance de cette page seulement
      }
      setEcheance((e) => e ?? fin);
    });
    return () => {
      annule = true;
    };
  }, [disponible]);

  useEffect(() => {
    if (echeance === null) return;
    const t = window.setInterval(() => setMaintenant(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [echeance]);

  const lancer = () => {
    if (enCours) return;
    setEnCours(true);
    if (appliquer.current) appliquer.current();
    else window.location.reload();
  };

  useEffect(() => {
    if (echeance !== null && maintenant >= echeance) lancer();
  }, [echeance, maintenant]);

  return (
    <>
      {disponible && (
        <div className={`bandeau-mise-a-jour${echeance !== null ? ' obligatoire' : ''}`} role="status">
          <span className="bandeau-mise-a-jour-icone" aria-hidden="true">
            ⟳
          </span>
          <span>
            <strong>Une mise à jour de SIGP est disponible.</strong>{' '}
            {echeance !== null
              ? `Correctif important : la mise à jour se fera automatiquement dans ${compteARebours(echeance - maintenant)}.`
              : 'Vous gardez votre version actuelle tant que vous ne cliquez pas.'}
          </span>
          <button type="button" className="bouton" onClick={lancer} disabled={enCours}>
            {enCours ? 'Mise à jour…' : 'Mettre à jour maintenant'}
          </button>
        </div>
      )}
      <NouveautesVersion />
    </>
  );
}

/** Après une mise à jour, résume une seule fois ce qui a changé. */
function NouveautesVersion() {
  const [versions, setVersions] = useState<VersionPubliee[]>([]);

  useEffect(() => {
    let vue: string | null = null;
    try {
      vue = window.localStorage.getItem(CLE_VERSION_VUE);
      window.localStorage.setItem(CLE_VERSION_VUE, VERSION);
    } catch {
      return;
    }
    // Première visite sur ce navigateur : rien à annoncer.
    if (!vue || vue === VERSION) return;
    const derniere = vue;
    void lireJournal().then((journal) => {
      if (journal) setVersions(nouveautesDepuis(journal, derniere, VERSION));
    });
  }, []);

  return (
    <Modal
      titre="SIGP a été mis à jour"
      sousTitre="Voici ce qui change."
      ouvert={versions.length > 0}
      onFermer={() => setVersions([])}
    >
      <div className="nouveautes-version">
        {versions.map((v) => (
          <section key={v.version}>
            {v.titre && <h3>{v.titre}</h3>}
            <ul>
              {(v.points ?? []).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
        <div className="org-actions org-actions-modal">
          <button type="button" className="bouton" onClick={() => setVersions([])}>
            J'ai compris
          </button>
        </div>
      </div>
    </Modal>
  );
}
