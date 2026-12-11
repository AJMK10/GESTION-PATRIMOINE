import { useEffect, useState } from 'react';

import {
  appeler,
  deposerFichier,
  ErreurApi,
  type Moi,
  type PreferencesNotification,
  type Utilisateur,
} from './api.js';
import { Avatar } from './avatar.js';
import { BadgesProfils, profilPrincipal } from './profil-badges.js';
import { AlerteFlash } from './flash.js';
import { MesDonneesPersonnelles } from './mes-donnees-personnelles.js';

interface Proprietes {
  entiteId: string;
  moi: Moi;
  onPhotoChange?: (photoProfilUrl: string) => void;
}

/** Mon profil — photo, identité et préférences (AdminKit). */
export function Profil({ entiteId, moi, onPhotoChange }: Proprietes) {
  const [prefs, setPrefs] = useState<PreferencesNotification | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState(moi.photoProfilUrl ?? null);
  const [envoiPhoto, setEnvoiPhoto] = useState(false);
  const [recap, setRecap] = useState(false);
  const [inApp, setInApp] = useState(true);
  const [email, setEmail] = useState(true);

  useEffect(() => {
    setPhotoUrl(moi.photoProfilUrl ?? null);
  }, [moi.photoProfilUrl]);

  useEffect(() => {
    setMessage(null);
    void appeler<PreferencesNotification>('/api/v1/moi/preferences-notification', { entiteId })
      .then((p) => {
        setPrefs(p);
        setRecap(p.recapitulatifQuotidien === true);
        const tache = p.parType?.find((t) => t.type === 'TACHE_A_TRAITER');
        setInApp(tache?.canaux.includes('IN_APP') ?? true);
        setEmail(tache?.canaux.includes('EMAIL') ?? false);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les préférences.');
      });
  }, [entiteId]);

  async function enregistrer() {
    setMessage(null);
    const canaux: ('IN_APP' | 'EMAIL')[] = [];
    if (inApp) canaux.push('IN_APP');
    if (email) canaux.push('EMAIL');
    try {
      const sauve = await appeler<PreferencesNotification>('/api/v1/moi/preferences-notification', {
        entiteId,
        method: 'PUT',
        corps: {
          recapitulatifQuotidien: recap,
          parType: [
            { type: 'TACHE_A_TRAITER', canaux },
            { type: 'PIECE_VALIDEE', canaux: inApp ? ['IN_APP'] : [] },
          ],
        },
      });
      setPrefs(sauve);
      setMessage('Préférences enregistrées.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Enregistrement refusé.');
    }
  }

  async function changerPhoto(fichier: File | null) {
    if (!fichier) return;
    if (fichier.size > 2 * 1024 * 1024) {
      setMessage('La photo ne doit pas dépasser 2 Mo.');
      return;
    }
    setEnvoiPhoto(true);
    setMessage(null);
    try {
      const user = await deposerFichier<Utilisateur>(
        `/api/v1/utilisateurs/${moi.utilisateurId}/photo-profil`,
        {
          entiteId,
          fichier,
        },
      );
      const url = `${user.photoProfilUrl ?? `/api/v1/utilisateurs/${moi.utilisateurId}/photo-profil`}?t=${Date.now()}`;
      setPhotoUrl(url);
      onPhotoChange?.(url);
      setMessage('Photo de profil mise à jour.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Envoi de la photo refusé.');
    } finally {
      setEnvoiPhoto(false);
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Mon profil</h1>
            <p>Identité, photo et préférences de notification</p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="profil-hero">
            <div className="photo-upload-stack">
              <Avatar
                url={photoUrl}
                nom={moi.nomComplet ?? moi.email ?? '?'}
                taille={96}
                className="avatar-circle avatar-lg"
              />
              <label className={`bouton bouton-secondaire${envoiPhoto ? ' is-disabled' : ''}`}>
                {envoiPhoto ? 'Envoi…' : photoUrl ? 'Changer la photo' : 'Ajouter une photo'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  disabled={envoiPhoto}
                  onChange={(ev) => {
                    void changerPhoto(ev.target.files?.[0] ?? null);
                    ev.target.value = '';
                  }}
                />
              </label>
              <span className="etat">JPG, PNG ou WebP · 2 Mo max.</span>
            </div>
            <div>
              <h2>{moi.nomComplet ?? moi.identifiant}</h2>
              <p className="etat">{moi.email}</p>
              <p>
                Identifiant : <code>{moi.identifiant}</code>
              </p>
              <p className="etat" style={{ marginBottom: '0.75rem' }}>
                Badge{(moi.profils ?? []).length > 1 ? 's' : ''} de certification
                {profilPrincipal(moi.profils) ? ` — ${profilPrincipal(moi.profils)!.libelle}` : ''}
              </p>
              <BadgesProfils profils={moi.profils} />
              <p className="etat" style={{ marginTop: '0.75rem' }}>
                Entités : {moi.entites.map((e) => e.code).join(', ')}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h2>Notifications</h2>
            <p>Canaux in-app et courriel</p>
          </div>
        </div>
        <form
          className="formulaire"
          style={{ boxShadow: 'none', border: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            void enregistrer();
          }}
        >
          <label>
            <input type="checkbox" checked={inApp} onChange={(e) => setInApp(e.target.checked)} /> In-app
          </label>
          <label>
            <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Courriel
          </label>
          <label>
            <input type="checkbox" checked={recap} onChange={(e) => setRecap(e.target.checked)} />{' '}
            Récapitulatif quotidien
          </label>
          <button type="submit" className="bouton" disabled={!prefs}>
            Enregistrer
          </button>
        </form>
      </div>

      <MesDonneesPersonnelles entiteId={entiteId} />
    </div>
  );
}
