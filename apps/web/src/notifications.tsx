import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Notification,
  type PageNotification,
  type PreferencesNotification,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { couleurNotification, libelleCouleurNotif } from './notif-couleurs.js';
import { useActualisation } from './use-actualisation.js';

interface Proprietes {
  entiteId: string;
  surChange?: () => void;
  /** Clic sur une notification → écran de travail concerné. */
  onOuvrir?: (n: Notification) => void;
}

const TYPES_PREFS = [
  { type: 'TACHE_A_TRAITER', libelle: 'Tâche à traiter' },
  { type: 'PIECE_VALIDEE', libelle: 'Pièce validée' },
  { type: 'PIECE_REJETEE', libelle: 'Pièce rejetée' },
  { type: 'SIGNATURE_ATTENDUE', libelle: 'Signature attendue' },
  { type: 'TRAITEMENT_TERMINE', libelle: 'Traitement terminé' },
] as const;

function libelleType(type: string): string {
  switch (type) {
    case 'TACHE_A_TRAITER':
      return 'À traiter';
    case 'PIECE_VALIDEE':
      return 'Pièce validée';
    case 'PIECE_REJETEE':
      return 'Pièce rejetée';
    case 'TRAITEMENT_TERMINE':
      return 'Terminé';
    case 'SIGNATURE_ATTENDUE':
      return 'Signature';
    default:
      return type;
  }
}

/** Centre de notifications in-app (US-095). */
export function Notifications({ entiteId, surChange, onOuvrir }: Proprietes) {
  const [page, setPage] = useState<PageNotification | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<'toutes' | 'non_lues' | 'lues'>('toutes');
  const [prefs, setPrefs] = useState<PreferencesNotification | null>(null);
  const [prefsOuvertes, setPrefsOuvertes] = useState(false);
  const [enCoursPrefs, setEnCoursPrefs] = useState(false);

  const charger = useCallback(async () => {
    setMessage(null);
    try {
      const data = await appeler<PageNotification>('/api/v1/notifications?page=1&taille=50', { entiteId });
      setPage(data);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  const chargerPrefs = useCallback(async () => {
    try {
      const p = await appeler<PreferencesNotification>('/api/v1/moi/preferences-notification', {
        entiteId,
      });
      setPrefs(p);
    } catch {
      setPrefs({
        recapitulatifQuotidien: false,
        parType: TYPES_PREFS.map((t) => ({ type: t.type, canaux: ['IN_APP'] })),
      });
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  useEffect(() => {
    void chargerPrefs();
  }, [chargerPrefs]);

  useActualisation(charger);

  async function marquerLue(id: string) {
    setMessage(null);
    try {
      await appeler(`/api/v1/notifications/${id}/lecture`, { entiteId, method: 'POST', corps: {} });
      await charger();
      surChange?.();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Action refusée.');
    }
  }

  async function toutMarquerLu() {
    setMessage(null);
    try {
      await appeler('/api/v1/notifications/lecture-globale', { entiteId, method: 'POST', corps: {} });
      await charger();
      surChange?.();
      setMessage('Toutes les notifications sont marquées comme lues.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Action refusée.');
    }
  }

  async function enregistrerPrefs() {
    if (!prefs) return;
    setEnCoursPrefs(true);
    setMessage(null);
    try {
      const sauvees = await appeler<PreferencesNotification>('/api/v1/moi/preferences-notification', {
        entiteId,
        method: 'PUT',
        corps: prefs,
      });
      setPrefs(sauvees);
      setMessage('Préférences enregistrées.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Enregistrement refusé.');
    } finally {
      setEnCoursPrefs(false);
    }
  }

  function canauxPour(type: string): string[] {
    return prefs?.parType.find((p) => p.type === type)?.canaux ?? ['IN_APP'];
  }

  function basculerCanal(type: string, canal: 'IN_APP' | 'EMAIL') {
    if (!prefs) return;
    type CanalPref = PreferencesNotification['parType'][number]['canaux'][number];
    const existants = canauxPour(type) as CanalPref[];
    const canaux: CanalPref[] = existants.includes(canal)
      ? existants.filter((c) => c !== canal)
      : [...existants, canal];
    const parType = [
      ...prefs.parType.filter((p) => p.type !== type),
      { type, canaux: canaux.length ? canaux : (['IN_APP'] satisfies CanalPref[]) },
    ];
    setPrefs({ ...prefs, parType });
  }

  const elements = ((page?.donnees ?? []) as Notification[]).filter((n) => {
    if (filtre === 'non_lues') return !n.lue;
    if (filtre === 'lues') return n.lue;
    return true;
  });

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Notifications</h1>
            <p>Centre d’alertes in-app et préférences de canaux (US-095).</p>
          </div>
          <div className="actions-groupe">
            <BoutonIcone
              action="modifier"
              avecLibelle
              libelle={prefsOuvertes ? 'Masquer préférences' : 'Préférences'}
              onClick={() => setPrefsOuvertes((v) => !v)}
            />
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Tout marquer lu"
              onClick={() => void toutMarquerLu()}
            />
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {prefsOuvertes && prefs && (
            <div className="ak-card" style={{ marginBottom: '1.25rem', boxShadow: 'none' }}>
              <div className="ak-card-body">
                <h2 style={{ marginTop: 0 }}>Préférences</h2>
                <label className="filtre-ligne" style={{ alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs.recapitulatifQuotidien)}
                    onChange={(e) => setPrefs({ ...prefs, recapitulatifQuotidien: e.target.checked })}
                  />
                  Récapitulatif quotidien par e-mail
                </label>
                <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                  <table className="tableau tableau-hover org-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>In-app</th>
                        <th>E-mail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TYPES_PREFS.map((t) => {
                        const canaux = canauxPour(t.type);
                        return (
                          <tr key={t.type}>
                            <td>{t.libelle}</td>
                            <td>
                              <input
                                type="checkbox"
                                checked={canaux.includes('IN_APP')}
                                onChange={() => basculerCanal(t.type, 'IN_APP')}
                              />
                            </td>
                            <td>
                              <input
                                type="checkbox"
                                checked={canaux.includes('EMAIL')}
                                onChange={() => basculerCanal(t.type, 'EMAIL')}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="org-actions" style={{ marginTop: '0.75rem' }}>
                  <BoutonIcone
                    action="modifier"
                    avecLibelle
                    libelle={enCoursPrefs ? 'Enregistrement…' : 'Enregistrer'}
                    disabled={enCoursPrefs}
                    onClick={() => void enregistrerPrefs()}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="filtre-ligne" style={{ marginBottom: '0.85rem' }}>
            <label>
              Affichage
              <select
                value={filtre}
                onChange={(e) => setFiltre(e.target.value as 'toutes' | 'non_lues' | 'lues')}
              >
                <option value="toutes">Toutes</option>
                <option value="non_lues">Non lues</option>
                <option value="lues">Lues</option>
              </select>
            </label>
          </div>

          {!page ? (
            <p className="etat">Chargement…</p>
          ) : elements.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune notification</strong>
              <span>
                {filtre === 'non_lues'
                  ? 'Aucune notification non lue.'
                  : 'Les alertes de tâches, validations et signatures apparaîtront ici.'}
              </span>
            </div>
          ) : (
            <ul className="liste-notifs">
              {elements.map((n) => {
                const couleur = couleurNotification(n);
                return (
                  <li
                    key={n.id}
                    className={`notif-carte notif-${couleur} ${n.lue ? 'notif-lue' : 'notif-non-lue'}${onOuvrir ? ' notif-cliquable' : ''}`}
                    role={onOuvrir ? 'button' : undefined}
                    tabIndex={onOuvrir ? 0 : undefined}
                    onClick={() => onOuvrir?.(n)}
                    onKeyDown={(e) => {
                      if (!onOuvrir) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOuvrir(n);
                      }
                    }}
                  >
                    <div>
                      <div className="notif-carte-tete">
                        <span className={`notif-puce notif-puce-${couleur}`}>
                          {libelleCouleurNotif(couleur)}
                        </span>
                        <strong>{n.titre}</strong>
                      </div>
                      {n.message && <p className="etat">{n.message}</p>}
                      <p className="etat">
                        {libelleType(n.type)} · {new Date(n.creeLe).toLocaleString('fr-FR')}
                        {n.objetType === 'piece_entree'
                          ? ' · Réceptions'
                          : n.objetType === 'piece_mouvement'
                            ? ' · Mouvement'
                            : n.objetType === 'dossier_sortie' || n.objetType === 'execution_sortie'
                              ? ' · Sortie'
                              : n.objetType === 'declaration_perte_vol'
                                ? ' · Perte / vol'
                                : ''}
                      </p>
                    </div>
                    {!n.lue && (
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={(e) => {
                          e.stopPropagation();
                          void marquerLue(n.id);
                        }}
                      >
                        Marquer lue
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
