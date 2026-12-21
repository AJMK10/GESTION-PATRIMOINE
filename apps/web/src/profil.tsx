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
import { BadgeProfessionnel } from './badge-professionnel.js';
import { MesAcces, type GroupeAcces } from './mes-acces.js';
import { Picto } from './picto.js';
import { profilPrincipal } from './profil-badges.js';
import { AlerteFlash } from './flash.js';
import { MesDonneesPersonnelles } from './mes-donnees-personnelles.js';

/** Ce que la page « Mon profil » montre de l'abonnement. */
interface MonOffre {
  etat: string;
  offre: { libelle: string; plafondBiens: number | null };
  periodicite: string;
  finEssai: string | null;
  prochaineEcheance: string | null;
  utilisation: { biens: number };
  paquets: number;
  biensAchetes: number;
}

const LIBELLES_ETAT_OFFRE: Record<string, string> = {
  ESSAI: 'Essai gratuit',
  ESSAI_EXPIRE: 'Essai terminé',
  ACTIF: 'Abonné',
  A_RENOUVELER: 'À renouveler',
  IMPAYE: 'Impayé',
  SUSPENDU: 'Suspendu',
  RESILIE: 'Résilié',
};

interface Proprietes {
  entiteId: string;
  moi: Moi;
  /** Espace d'un particulier : pas de badge professionnel. */
  particulier: boolean;
  acces: GroupeAcces[];
  onNaviguer: (vue: string) => void;
  onPhotoChange?: (photoProfilUrl: string) => void;
}

/** Mon profil — photo, identité et préférences (AdminKit). */
export function Profil({ entiteId, moi, particulier, acces, onNaviguer, onPhotoChange }: Proprietes) {
  const [prefs, setPrefs] = useState<PreferencesNotification | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState(moi.photoProfilUrl ?? null);
  const [envoiPhoto, setEnvoiPhoto] = useState(false);
  const [recap, setRecap] = useState(false);
  const [inApp, setInApp] = useState(true);
  const [email, setEmail] = useState(true);
  const [offre, setOffre] = useState<MonOffre | null>(null);

  useEffect(() => {
    // Réservé aux comptes qui voient l'abonnement ; sans droit (ou instance dédiée), la carte ne s'affiche pas.
    void appeler<MonOffre>('/api/v1/abonnement', { entiteId })
      .then(setOffre)
      .catch(() => setOffre(null));
  }, [entiteId]);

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

  const organisation =
    (moi.entites.find((e) => e.id === entiteId) ?? moi.entites[0])?.raisonSociale ?? 'SIGP';

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Mon profil</h1>
            <p>
              {particulier
                ? 'Vos informations, vos accès et vos notifications'
                : 'Votre badge, vos accès et vos notifications'}
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="profil-hero">
            {particulier ? (
              <Avatar
                url={photoUrl}
                nom={moi.nomComplet ?? moi.identifiant}
                taille={96}
                className="avatar-circle avatar-lg"
              />
            ) : (
              <BadgeProfessionnel moi={moi} photoUrl={photoUrl} organisation={organisation} />
            )}
            <div className="profil-infos">
              <h2>Mes informations</h2>
              <dl>
                <dt>Nom</dt>
                <dd>{moi.nomComplet ?? moi.identifiant}</dd>
                <dt>Rôle</dt>
                <dd>{profilPrincipal(moi.profils)?.libelle ?? 'Utilisateur'}</dd>
                {moi.email && (
                  <>
                    <dt>E-mail</dt>
                    <dd>{moi.email}</dd>
                  </>
                )}
                {moi.identifiant !== moi.email && (
                  <>
                    <dt>Identifiant</dt>
                    <dd>{moi.identifiant}</dd>
                  </>
                )}
                {!particulier && (
                  <>
                    <dt>{moi.entites.length > 1 ? 'Organisations' : 'Organisation'}</dt>
                    <dd>{moi.entites.map((e) => e.raisonSociale).join(', ')}</dd>
                  </>
                )}
              </dl>
              <label className={`bouton bouton-secondaire${envoiPhoto ? ' is-disabled' : ''}`}>
                <Picto vue="photos" />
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
              <p className="etat">
                Photo JPG, PNG ou WebP, 2 Mo au plus.{!particulier && ' Elle apparaît sur le badge.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {offre && (
        <div className="ak-card profil-offre">
          <div className="ak-card-header">
            <div>
              <h2>Mon offre</h2>
              <p>Votre abonnement SIGP</p>
            </div>
            <span className="badge">{LIBELLES_ETAT_OFFRE[offre.etat] ?? offre.etat}</span>
          </div>
          <div className="ak-card-body">
            <dl className="profil-offre-infos">
              <div>
                <dt>Offre</dt>
                <dd>
                  <strong>{offre.offre.libelle}</strong>{' '}
                  <span className="etat">
                    ({offre.periodicite === 'ANNUELLE' ? 'annuelle' : 'mensuelle'})
                  </span>
                </dd>
              </div>
              <div>
                <dt>Biens</dt>
                <dd>
                  {new Intl.NumberFormat('fr-FR').format(offre.utilisation.biens)} sur{' '}
                  {offre.offre.plafondBiens === null
                    ? 'illimité'
                    : new Intl.NumberFormat('fr-FR').format(offre.offre.plafondBiens)}
                  {offre.biensAchetes > 0 && (
                    <span className="etat">
                      {' '}
                      (dont {new Intl.NumberFormat('fr-FR').format(offre.biensAchetes)} achetés)
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>{offre.etat.startsWith('ESSAI') ? 'Fin de l’essai' : 'Prochaine échéance'}</dt>
                <dd>
                  {(() => {
                    const d = offre.etat.startsWith('ESSAI') ? offre.finEssai : offre.prochaineEcheance;
                    return d ? new Date(d).toLocaleDateString('fr-FR') : '—';
                  })()}
                </dd>
              </div>
            </dl>
            <div className="org-actions">
              <button
                type="button"
                className="bouton bouton-primaire"
                onClick={() => onNaviguer('abonnement')}
              >
                Changer d’offre
              </button>
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('abonnement')}
              >
                Ajouter des biens
              </button>
            </div>
          </div>
        </div>
      )}

      <MesAcces
        particulier={particulier}
        profils={moi.profils ?? []}
        groupes={acces}
        onNaviguer={onNaviguer}
      />

      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h2>Notifications</h2>
            <p>Comment voulez-vous être prévenu ?</p>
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
            <input type="checkbox" checked={inApp} onChange={(e) => setInApp(e.target.checked)} /> Dans
            l’application
          </label>
          <label>
            <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Par e-mail
          </label>
          <label>
            <input type="checkbox" checked={recap} onChange={(e) => setRecap(e.target.checked)} /> Un résumé
            chaque jour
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
