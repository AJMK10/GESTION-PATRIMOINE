import { useCallback, useEffect, useRef, useState } from 'react';

import { CameraScan } from './camera-scan.js';
import { jetonDepuisTexte } from './lien-signalement.js';
import { estModeStandalone, obtenirInviteInstallation, surInstallationDisponible } from './pwa.js';

/**
 * Signalement sans compte : l'agent qui a du matériel étiqueté scanne l'étiquette (ou l'affiche du
 * service) et signale une panne, un problème ou fait une suggestion. Pas de compte, pas d'inventaire.
 */

type Nature = 'PANNE' | 'CASSE' | 'VOL' | 'DANGER' | 'AUTRE' | 'SUGGESTION';

type Cible = {
  jeton: string;
  organisation: string;
  organisationJeton: string;
  actif: boolean;
  bien: { code: string; libelle: string; enService: boolean } | null;
};

type SignalementEnvoye = { suivi: string; numero: string; date: string; bien: string | null };

type Suivi = {
  suivi: string;
  numero: string;
  nature: Nature;
  etat: 'RECU' | 'LU' | 'RETENU' | 'CLASSE' | 'PRIS_EN_CHARGE' | 'TRAITE' | 'REJETE';
  creeLe: string;
  bien: string | null;
  organisation: string;
};

type Ecran =
  | { nom: 'accueil' }
  | { nom: 'scan'; pour: 'probleme' | 'suggestion' }
  | { nom: 'formulaire'; cible: Cible; suggestion: boolean }
  | { nom: 'envoye'; numero: string; photoManquante: boolean }
  | { nom: 'suivi' };

const CLE_ORGANISATION = 'sigp-signalement-organisation';
const CLE_ENVOIS = 'sigp-signalements-envoyes';

const NATURES: Array<{ code: Exclude<Nature, 'SUGGESTION'>; libelle: string; icone: string }> = [
  { code: 'PANNE', libelle: 'Panne', icone: '⚙️' },
  { code: 'CASSE', libelle: 'Casse', icone: '💥' },
  { code: 'VOL', libelle: 'Vol ou disparition', icone: '🔍' },
  { code: 'DANGER', libelle: 'Danger', icone: '⚠️' },
  { code: 'AUTRE', libelle: 'Autre problème', icone: '❓' },
];

const LIBELLES_ETAT: Record<Suivi['etat'], { texte: string; classe: string }> = {
  RECU: { texte: 'Reçu', classe: 'etat-recu' },
  LU: { texte: 'Lu', classe: 'etat-cours' },
  RETENU: { texte: 'Retenu', classe: 'etat-fait' },
  CLASSE: { texte: 'Classé', classe: 'etat-ferme' },
  PRIS_EN_CHARGE: { texte: 'Pris en charge', classe: 'etat-cours' },
  TRAITE: { texte: 'Réparé', classe: 'etat-fait' },
  REJETE: { texte: 'Rejeté', classe: 'etat-ferme' },
};

function lireJson<T>(cle: string, defaut: T): T {
  try {
    return (JSON.parse(localStorage.getItem(cle) ?? 'null') as T | null) ?? defaut;
  } catch {
    return defaut;
  }
}

async function messageErreur(r: Response, defaut: string): Promise<string> {
  try {
    const corps = (await r.json()) as { detail?: string; status?: number };
    if (r.status >= 500) return defaut;
    return corps.detail ?? defaut;
  } catch {
    return defaut;
  }
}

async function chargerCible(jeton: string): Promise<Cible> {
  const r = await fetch(`/api/v1/public/signalements/cibles/${jeton}`);
  if (r.status === 404) throw new Error('Cette étiquette n’est pas reconnue.');
  if (!r.ok) throw new Error(await messageErreur(r, 'Impossible de lire l’étiquette. Réessayez.'));
  const c = (await r.json()) as Omit<Cible, 'jeton'>;
  localStorage.setItem(CLE_ORGANISATION, JSON.stringify({ jeton: c.organisationJeton, nom: c.organisation }));
  return { ...c, jeton };
}

/** Réduit la photo (1600 px, JPEG) : envoi rapide même avec un réseau faible. */
async function reduirePhoto(fichier: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(fichier);
    const echelle = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * echelle);
    canvas.height = Math.round(image.height * echelle);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
    return blob ?? fichier;
  } catch {
    return fichier;
  }
}

/** Clé d'un lien de signalement présent dans l'adresse (/signaler/<clé>). */
export function jetonDeLAdresse(): string | null {
  return window.location.pathname.startsWith('/signaler/')
    ? jetonDepuisTexte(window.location.pathname)
    : null;
}

export function EspaceSignalement({ onConnexion }: { onConnexion: () => void }) {
  const [ecran, setEcran] = useState<Ecran>({ nom: 'accueil' });
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [peutInstaller, setPeutInstaller] = useState(() => obtenirInviteInstallation().disponible);
  const organisation = lireJson<{ jeton: string; nom: string } | null>(CLE_ORGANISATION, null);

  useEffect(
    () => surInstallationDisponible(() => setPeutInstaller(obtenirInviteInstallation().disponible)),
    [],
  );

  const ouvrir = useCallback(async (jeton: string, suggestion: boolean) => {
    setChargement(true);
    setMessage(null);
    try {
      const cible = await chargerCible(jeton);
      if (!cible.actif) {
        setMessage(`${cible.organisation} n’accepte pas les signalements sans compte.`);
        setEcran({ nom: 'accueil' });
      } else if (cible.bien && !cible.bien.enService) {
        setMessage('Ce bien n’est plus en service.');
        setEcran({ nom: 'accueil' });
      } else {
        setEcran({ nom: 'formulaire', cible, suggestion: suggestion || !cible.bien });
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Impossible de lire l’étiquette.');
      setEcran({ nom: 'accueil' });
    } finally {
      setChargement(false);
    }
  }, []);

  // Arrivée par le QR d'une étiquette ou d'une affiche (appareil photo du téléphone).
  useEffect(() => {
    const jeton = jetonDeLAdresse();
    if (jeton) {
      window.history.replaceState(null, '', '/');
      void ouvrir(jeton, false);
    }
  }, [ouvrir]);

  const surScan = (texte: string, pour: 'probleme' | 'suggestion') => {
    const jeton = jetonDepuisTexte(texte);
    if (!jeton) {
      setMessage(
        'Cette étiquette ne permet pas encore de signaler sans compte. Demandez une nouvelle étiquette au service du patrimoine.',
      );
      setEcran({ nom: 'accueil' });
      return;
    }
    void ouvrir(jeton, pour === 'suggestion');
  };

  return (
    <div className="ecran ecran-connexion">
      <header className="hero-connexion hero-signalement">
        <p className="marque">SIGP</p>
        <h1>
          {ecran.nom === 'suivi'
            ? 'Mes signalements'
            : ecran.nom === 'formulaire'
              ? ecran.suggestion
                ? 'Faire une suggestion'
                : 'Signaler un problème'
              : 'Un problème avec un équipement ?'}
        </h1>
        <p className="sous-titre">
          {ecran.nom === 'accueil'
            ? 'Panne, casse, idée : dites-le en une minute, sans compte.'
            : ecran.nom === 'formulaire'
              ? ecran.cible.organisation
              : ''}
        </p>
      </header>

      <main className="feuille carte-connexion signalement">
        {message && (
          <p className="toast alerte" role="status">
            <span className="toast-icone" aria-hidden>
              !
            </span>
            <span>{message}</span>
          </p>
        )}
        {chargement && <p className="aide">Chargement…</p>}

        {ecran.nom === 'accueil' && (
          <div className="signalement-accueil">
            <button
              type="button"
              className="signalement-choix"
              onClick={() => setEcran({ nom: 'scan', pour: 'probleme' })}
            >
              <span aria-hidden>📷</span>
              <span>
                <strong>Scanner une étiquette</strong>
                <small>Signaler une panne ou un problème sur un équipement</small>
              </span>
            </button>
            <button
              type="button"
              className="signalement-choix"
              onClick={() => {
                if (organisation) void ouvrir(organisation.jeton, true);
                else setEcran({ nom: 'scan', pour: 'suggestion' });
              }}
            >
              <span aria-hidden>💡</span>
              <span>
                <strong>Faire une suggestion</strong>
                <small>
                  {organisation ? organisation.nom : 'Scannez d’abord une étiquette ou l’affiche du service'}
                </small>
              </span>
            </button>
            <button type="button" className="signalement-choix" onClick={() => setEcran({ nom: 'suivi' })}>
              <span aria-hidden>📋</span>
              <span>
                <strong>Mes signalements</strong>
                <small>Voir où en sont vos demandes</small>
              </span>
            </button>
            {peutInstaller && !estModeStandalone() && (
              <button
                type="button"
                className="secondaire plein"
                onClick={() => void obtenirInviteInstallation().installer()}
              >
                Installer l’application sur ce téléphone
              </button>
            )}
            <p className="signalement-connexion">
              Vous gérez le patrimoine ?{' '}
              <button type="button" className="lien" onClick={onConnexion}>
                Se connecter
              </button>
            </p>
          </div>
        )}

        {ecran.nom === 'scan' && (
          <div>
            <p className="intro-courte">
              {ecran.pour === 'suggestion'
                ? 'Scannez l’étiquette d’un équipement ou l’affiche « Signaler un problème » de votre service.'
                : 'Visez le QR code de l’étiquette collée sur l’équipement.'}
            </p>
            <CameraScan actif onCode={(code) => surScan(code, ecran.pour)} onErreur={(m) => setMessage(m)} />
            <button type="button" className="secondaire plein" onClick={() => setEcran({ nom: 'accueil' })}>
              Retour
            </button>
          </div>
        )}

        {ecran.nom === 'formulaire' && (
          <Formulaire
            cible={ecran.cible}
            suggestion={ecran.suggestion}
            onAnnuler={() => setEcran({ nom: 'accueil' })}
            onEnvoye={(numero, photoManquante) => {
              setMessage(null);
              setEcran({ nom: 'envoye', numero, photoManquante });
            }}
          />
        )}

        {ecran.nom === 'envoye' && (
          <div className="signalement-envoye">
            <p className="signalement-ok" aria-hidden>
              ✓
            </p>
            <h2>Merci, c’est envoyé !</h2>
            <p>
              Numéro de suivi : <strong>{ecran.numero}</strong>
            </p>
            {ecran.photoManquante && (
              <p className="aide">La photo n’a pas pu être jointe, le reste est bien reçu.</p>
            )}
            <p className="aide">Vous pouvez suivre son avancement dans « Mes signalements ».</p>
            <button type="button" className="plein" onClick={() => setEcran({ nom: 'suivi' })}>
              Voir mes signalements
            </button>
            <button type="button" className="secondaire plein" onClick={() => setEcran({ nom: 'accueil' })}>
              Terminé
            </button>
          </div>
        )}

        {ecran.nom === 'suivi' && <MesSignalements onRetour={() => setEcran({ nom: 'accueil' })} />}
      </main>
    </div>
  );
}

function Formulaire({
  cible,
  suggestion,
  onAnnuler,
  onEnvoye,
}: {
  cible: Cible;
  suggestion: boolean;
  onAnnuler: () => void;
  onEnvoye: (numero: string, photoManquante: boolean) => void;
}) {
  const [nature, setNature] = useState<Nature | null>(suggestion ? 'SUGGESTION' : null);
  const [description, setDescription] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [nom, setNom] = useState(() => localStorage.getItem('sigp-signalement-nom') ?? '');
  const [contact, setContact] = useState(() => localStorage.getItem('sigp-signalement-contact') ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const piege = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!photo) {
      setApercu(null);
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setApercu(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const envoyer = async () => {
    setErreur(null);
    if (!nature) {
      setErreur('Choisissez le type de problème.');
      return;
    }
    if (description.trim().length < 3) {
      setErreur('Décrivez le problème en quelques mots.');
      return;
    }
    if (!navigator.onLine) {
      setErreur('Pas de réseau : réessayez quand le téléphone est connecté.');
      return;
    }
    setEnvoi(true);
    try {
      const donnees = new FormData();
      donnees.set('jeton', cible.jeton);
      donnees.set('nature', nature);
      donnees.set('description', description.trim());
      donnees.set('urgence', urgent ? 'HAUTE' : 'NORMALE');
      if (nom.trim()) donnees.set('nom', nom.trim());
      if (contact.trim()) donnees.set('contact', contact.trim());
      donnees.set('site', piege.current?.value ?? '');
      if (photo) donnees.set('photo', await reduirePhoto(photo), 'photo.jpg');
      const r = await fetch('/api/v1/public/signalements', { method: 'POST', body: donnees });
      if (!r.ok) throw new Error(await messageErreur(r, 'L’envoi a échoué. Réessayez dans un instant.'));
      const res = (await r.json()) as { numero: string; suivi: string; photoEnregistree: boolean };
      localStorage.setItem('sigp-signalement-nom', nom.trim());
      localStorage.setItem('sigp-signalement-contact', contact.trim());
      const envois = lireJson<SignalementEnvoye[]>(CLE_ENVOIS, []);
      envois.unshift({
        suivi: res.suivi,
        numero: res.numero,
        date: new Date().toISOString(),
        bien: cible.bien?.libelle ?? null,
      });
      localStorage.setItem(CLE_ENVOIS, JSON.stringify(envois.slice(0, 100)));
      onEnvoye(res.numero, Boolean(photo) && !res.photoEnregistree);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'L’envoi a échoué.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form
      className="signalement-formulaire"
      onSubmit={(e) => {
        e.preventDefault();
        void envoyer();
      }}
    >
      {cible.bien && (
        <div className="signalement-bien">
          <strong>{cible.bien.libelle}</strong>
          <span>{cible.bien.code}</span>
        </div>
      )}

      {!suggestion && (
        <>
          <p className="signalement-titre">Quel est le problème ?</p>
          <div className="signalement-natures">
            {NATURES.map((n) => (
              <button
                key={n.code}
                type="button"
                className={nature === n.code ? 'choisi' : ''}
                aria-pressed={nature === n.code}
                onClick={() => setNature(n.code)}
              >
                <span aria-hidden>{n.icone}</span> {n.libelle}
              </button>
            ))}
            {cible.bien && (
              <button
                type="button"
                className={nature === 'SUGGESTION' ? 'choisi' : ''}
                aria-pressed={nature === 'SUGGESTION'}
                onClick={() => setNature('SUGGESTION')}
              >
                <span aria-hidden>💡</span> Suggestion
              </button>
            )}
          </div>
        </>
      )}

      <label htmlFor="sig-description">
        {nature === 'SUGGESTION' ? 'Votre suggestion' : 'Que se passe-t-il ?'}
      </label>
      <textarea
        id="sig-description"
        rows={4}
        maxLength={2000}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder={
          nature === 'SUGGESTION'
            ? 'Ex. : il faudrait un deuxième écran à l’accueil'
            : 'Ex. : l’écran reste noir au démarrage'
        }
      />

      <p className="signalement-titre">Photo (facultatif)</p>
      <label htmlFor="sig-photo" className="signalement-photo">
        <span aria-hidden>📷</span> {photo ? 'Changer la photo' : 'Prendre une photo'}
      </label>
      <input
        id="sig-photo"
        className="piege"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
      />
      {apercu && <img className="signalement-apercu" src={apercu} alt="Aperçu de la photo" />}

      {nature !== 'SUGGESTION' && (
        <label className="signalement-urgent">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
          C’est urgent (danger, service bloqué)
        </label>
      )}

      <label htmlFor="sig-nom">Votre nom (facultatif)</label>
      <input
        id="sig-nom"
        value={nom}
        maxLength={120}
        onChange={(e) => setNom(e.target.value)}
        autoComplete="name"
      />
      <label htmlFor="sig-contact">Téléphone ou e-mail pour être recontacté (facultatif)</label>
      <input
        id="sig-contact"
        value={contact}
        maxLength={160}
        onChange={(e) => setContact(e.target.value)}
        autoComplete="tel"
      />
      {/* Champ piège pour les robots : invisible et ignoré par les personnes. */}
      <input ref={piege} name="site" tabIndex={-1} autoComplete="off" className="piege" aria-hidden="true" />

      {erreur && <p className="toast alerte">{erreur}</p>}
      <button type="submit" className="plein" disabled={envoi}>
        {envoi ? 'Envoi…' : 'Envoyer'}
      </button>
      <button type="button" className="secondaire plein" onClick={onAnnuler} disabled={envoi}>
        Annuler
      </button>
    </form>
  );
}

function MesSignalements({ onRetour }: { onRetour: () => void }) {
  const [envois] = useState(() => lireJson<SignalementEnvoye[]>(CLE_ENVOIS, []));
  const [suivis, setSuivis] = useState<Suivi[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (envois.length === 0) {
      setSuivis([]);
      return;
    }
    void fetch('/api/v1/public/signalements/suivi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ codes: envois.map((e) => e.suivi) }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setSuivis((await r.json()) as Suivi[]);
      })
      .catch(() => setErreur('Impossible de charger le suivi (réseau ?).'));
  }, [envois]);

  return (
    <div className="signalement-suivi">
      {erreur && <p className="toast alerte">{erreur}</p>}
      {suivis === null && !erreur && <p className="aide">Chargement…</p>}
      {suivis?.length === 0 && <p className="aide">Vous n’avez encore rien signalé depuis ce téléphone.</p>}
      <ul>
        {(suivis ?? []).map((s) => {
          const etat = LIBELLES_ETAT[s.etat];
          return (
            <li key={s.suivi}>
              <div>
                <strong>{s.nature === 'SUGGESTION' ? 'Suggestion' : (s.bien ?? 'Problème')}</strong>
                <small>
                  {s.numero} · {new Date(s.creeLe).toLocaleDateString('fr-FR')}
                </small>
              </div>
              <span className={`etat-signalement ${etat.classe}`}>{etat.texte}</span>
            </li>
          );
        })}
      </ul>
      <p className="aide">L’historique est gardé sur ce téléphone uniquement.</p>
      <button type="button" className="secondaire plein" onClick={onRetour}>
        Retour
      </button>
    </div>
  );
}
