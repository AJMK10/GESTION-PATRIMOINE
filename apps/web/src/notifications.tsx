import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Notification,
  type PageNotification,
  type PreferencesNotification,
} from './api.js';
import { AlerteFlash } from './flash.js';
import { couleurNotification, type CouleurNotif } from './notif-couleurs.js';
import { useActualisation } from './use-actualisation.js';

interface Proprietes {
  entiteId: string;
  surChange?: () => void;
  /** Clic sur une notification → écran de travail concerné. */
  onOuvrir?: (n: Notification) => void;
}

const TAILLE_PAGE = 50;

const TYPES_PREFS = [
  {
    type: 'TACHE_A_TRAITER',
    libelle: 'Tâches à traiter',
    description: 'Une pièce attend votre validation ou votre décision.',
  },
  {
    type: 'SIGNATURE_ATTENDUE',
    libelle: 'Signatures attendues',
    description: 'Un procès-verbal ou un document attend votre signature.',
  },
  {
    type: 'PIECE_VALIDEE',
    libelle: 'Pièces validées',
    description: 'Une pièce que vous avez soumise a été validée.',
  },
  {
    type: 'PIECE_REJETEE',
    libelle: 'Pièces rejetées',
    description: 'Une pièce que vous avez soumise a été rejetée, avec le motif.',
  },
  {
    type: 'TRAITEMENT_TERMINE',
    libelle: 'Traitements terminés',
    description: 'Un import, un calcul ou un export lancé par vous est terminé.',
  },
] as const;

const MODULES: Record<string, string> = {
  piece_entree: 'Réceptions',
  piece_mouvement: 'Mouvements',
  dossier_sortie: 'Sorties',
  execution_sortie: 'Sorties',
  declaration_perte_vol: 'Perte / vol',
  immobilisation_en_cours: 'Achats en cours',
  operation_valorisation: 'Valorisation',
  abonnement: 'Abonnement',
  passation_service: 'Passation de service',
  poste_supervise: 'Agent SIGP',
};

const CATEGORIES: { cle: CouleurNotif | 'toutes'; libelle: string }[] = [
  { cle: 'toutes', libelle: 'Toutes catégories' },
  { cle: 'action', libelle: 'À traiter' },
  { cle: 'alerte', libelle: 'Alertes' },
  { cle: 'succes', libelle: 'Terminées' },
  { cle: 'info', libelle: 'Informations' },
];

type FiltreLecture = 'toutes' | 'non_lues' | 'lues';

/** Pictogramme selon la nature de la notification. */
function Pictogramme({ n, couleur }: { n: Notification; couleur: CouleurNotif }) {
  const trace =
    n.type === 'SIGNATURE_ATTENDUE'
      ? 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4'
      : couleur === 'alerte'
        ? 'M12 4 2.5 20h19L12 4zM12 10v4M12 17h.01'
        : couleur === 'succes'
          ? 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8 12.5l2.5 2.5L16 9.5'
          : couleur === 'action'
            ? 'M4 13h4l2 3h4l2-3h4M4 13l2.5-7h11L20 13v6H4v-6z'
            : couleur === 'info'
              ? 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5M12 8h.01'
              : 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0';
  return (
    <span className={`nc-picto nc-picto-${couleur}`} aria-hidden>
      <svg viewBox="0 0 24 24">
        <path d={trace} />
      </svg>
    </span>
  );
}

function debutJour(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Regroupement chronologique façon boîte de réception. */
function groupeDate(iso: string, maintenant: Date): string {
  const ecartJours = Math.round((debutJour(maintenant) - debutJour(new Date(iso))) / 86_400_000);
  if (ecartJours <= 0) return 'Aujourd’hui';
  if (ecartJours === 1) return 'Hier';
  if (ecartJours < 7) return 'Cette semaine';
  if (ecartJours < 31) return 'Ce mois-ci';
  return 'Plus anciennes';
}

function heureRelative(iso: string, maintenant: Date): string {
  const date = new Date(iso);
  const minutes = Math.round((maintenant.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'À l’instant';
  if (minutes < 60) return `Il y a ${minutes} min`;
  const heures = Math.round(minutes / 60);
  if (heures < 24 && debutJour(date) === debutJour(maintenant)) return `Il y a ${heures} h`;
  const ecartJours = Math.round((debutJour(maintenant) - debutJour(date)) / 86_400_000);
  const heure = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (ecartJours === 1) return `Hier, ${heure}`;
  if (ecartJours < 7) return `${date.toLocaleDateString('fr-FR', { weekday: 'long' })}, ${heure}`;
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Interrupteur accessible (case à cocher stylée). */
function Interrupteur({
  actif,
  onChange,
  libelle,
}: {
  actif: boolean;
  onChange: () => void;
  libelle: string;
}) {
  return (
    <label className="nc-interrupteur" title={libelle}>
      <input type="checkbox" role="switch" checked={actif} onChange={onChange} aria-label={libelle} />
      <span aria-hidden />
    </label>
  );
}

/** Centre de notifications in-app. */
export function Notifications({ entiteId, surChange, onOuvrir }: Proprietes) {
  const [page, setPage] = useState<PageNotification | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [lecture, setLecture] = useState<FiltreLecture>('toutes');
  const [categorie, setCategorie] = useState<CouleurNotif | 'toutes'>('toutes');
  const [prefs, setPrefs] = useState<PreferencesNotification | null>(null);
  const [prefsOuvertes, setPrefsOuvertes] = useState(false);
  const [enCoursPrefs, setEnCoursPrefs] = useState(false);

  const charger = useCallback(async () => {
    try {
      const data = await appeler<PageNotification>(`/api/v1/notifications?page=1&taille=${TAILLE_PAGE}`, {
        entiteId,
      });
      setPage(data);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  const chargerPrefs = useCallback(async () => {
    try {
      setPrefs(await appeler<PreferencesNotification>('/api/v1/moi/preferences-notification', { entiteId }));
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
      setPrefsOuvertes(false);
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

  function basculerCanal(type: string, canal: 'IN_APP' | 'EMAIL' | 'SMS') {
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

  const toutes = useMemo(() => (page?.donnees ?? []) as Notification[], [page]);
  const nonLues = toutes.filter((n) => !n.lue).length;
  const parCategorie = useMemo(() => {
    const compte: Partial<Record<CouleurNotif, number>> = {};
    for (const n of toutes) {
      if (lecture === 'non_lues' && n.lue) continue;
      if (lecture === 'lues' && !n.lue) continue;
      const c = couleurNotification(n);
      compte[c] = (compte[c] ?? 0) + 1;
    }
    return compte;
  }, [toutes, lecture]);

  const maintenant = new Date();
  const visibles = toutes.filter((n) => {
    if (lecture === 'non_lues' && n.lue) return false;
    if (lecture === 'lues' && !n.lue) return false;
    return categorie === 'toutes' || couleurNotification(n) === categorie;
  });
  const groupes: { titre: string; elements: Notification[] }[] = [];
  for (const n of visibles) {
    const titre = groupeDate(n.creeLe, maintenant);
    const dernier = groupes[groupes.length - 1];
    if (dernier?.titre === titre) dernier.elements.push(n);
    else groupes.push({ titre, elements: [n] });
  }

  // L'ouverture (application.tsx) marque déjà la notification comme lue.
  const ouvrir = (n: Notification) => {
    if (onOuvrir) onOuvrir(n);
    else if (!n.lue) void marquerLue(n.id);
  };

  return (
    <div className="contenu centre-notifs">
      <header className="nc-entete">
        <div>
          <h1>Notifications</h1>
          <p>
            {nonLues > 0
              ? `${nonLues} notification${nonLues > 1 ? 's' : ''} non lue${nonLues > 1 ? 's' : ''}`
              : 'Vous êtes à jour'}{' '}
            · validations, signatures et suivi de vos dossiers
          </p>
        </div>
        <div className="nc-actions">
          <button
            type="button"
            className="bouton bouton-secondaire nc-bouton"
            disabled={nonLues === 0}
            onClick={() => void toutMarquerLu()}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M2 12.5l4 4L14 8.5M10 16.5l1 1L21 7.5" />
            </svg>
            Tout marquer comme lu
          </button>
          <button
            type="button"
            className={`bouton bouton-secondaire nc-bouton${prefsOuvertes ? ' actif' : ''}`}
            aria-expanded={prefsOuvertes}
            onClick={() => setPrefsOuvertes((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
              <circle cx="16" cy="6" r="2" />
              <circle cx="10" cy="12" r="2" />
              <circle cx="18" cy="18" r="2" />
            </svg>
            Préférences
          </button>
        </div>
      </header>

      <AlerteFlash message={message} />

      <div className={`nc-grille${prefsOuvertes ? ' avec-prefs' : ''}`}>
        <section className="nc-boite" aria-label="Liste des notifications">
          <div className="nc-barre">
            <div className="nc-onglets" role="tablist" aria-label="Filtrer par lecture">
              {(
                [
                  ['toutes', 'Toutes', toutes.length],
                  ['non_lues', 'Non lues', nonLues],
                  ['lues', 'Lues', toutes.length - nonLues],
                ] as const
              ).map(([cle, libelle, nb]) => (
                <button
                  key={cle}
                  type="button"
                  role="tab"
                  aria-selected={lecture === cle}
                  className={lecture === cle ? 'actif' : undefined}
                  onClick={() => setLecture(cle)}
                >
                  {libelle}
                  <span className="nc-compte">{nb}</span>
                </button>
              ))}
            </div>
            <div className="nc-puces" aria-label="Filtrer par catégorie">
              {CATEGORIES.map((c) => {
                const nb = c.cle === 'toutes' ? null : (parCategorie[c.cle] ?? 0);
                if (nb === 0 && categorie !== c.cle) return null;
                return (
                  <button
                    key={c.cle}
                    type="button"
                    aria-pressed={categorie === c.cle}
                    className={`nc-puce nc-puce-${c.cle}${categorie === c.cle ? ' actif' : ''}`}
                    onClick={() => setCategorie(c.cle)}
                  >
                    {c.cle !== 'toutes' && <i aria-hidden />}
                    {c.libelle}
                    {nb !== null && <span>{nb}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {!page ? (
            <div className="nc-squelette" aria-busy="true" aria-label="Chargement">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} />
              ))}
            </div>
          ) : visibles.length === 0 ? (
            <div className="nc-vide">
              <span aria-hidden>
                <svg viewBox="0 0 24 24">
                  <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0" />
                </svg>
              </span>
              <strong>
                {lecture === 'non_lues' ? 'Aucune notification non lue' : 'Aucune notification'}
              </strong>
              <p>
                {lecture === 'non_lues'
                  ? 'Vous avez traité toutes vos alertes. Beau travail.'
                  : 'Les demandes de validation, signatures et fins de traitement apparaîtront ici.'}
              </p>
            </div>
          ) : (
            groupes.map((g) => (
              <div key={g.titre} className="nc-groupe">
                <h2>
                  {g.titre}
                  <span>{g.elements.length}</span>
                </h2>
                <ul>
                  {g.elements.map((n) => {
                    const couleur = couleurNotification(n);
                    const module = n.objetType ? MODULES[n.objetType] : undefined;
                    return (
                      <li key={n.id} className={`nc-ligne${n.lue ? '' : ' non-lue'}`}>
                        <button
                          type="button"
                          className="nc-ligne-corps"
                          onClick={() => ouvrir(n)}
                          disabled={!onOuvrir && n.lue}
                        >
                          <Pictogramme n={n} couleur={couleur} />
                          <span className="nc-texte">
                            <span className="nc-titre">
                              <strong>{n.titre}</strong>
                              {module && <span className="nc-module">{module}</span>}
                            </span>
                            {n.message && <span className="nc-message">{n.message}</span>}
                          </span>
                          <time
                            className="nc-heure"
                            dateTime={n.creeLe}
                            title={new Date(n.creeLe).toLocaleString('fr-FR')}
                          >
                            {heureRelative(n.creeLe, maintenant)}
                          </time>
                        </button>
                        {n.lue ? (
                          <span className="nc-etat-lu" aria-label="Lue" title="Lue" />
                        ) : (
                          <button
                            type="button"
                            className="nc-marquer"
                            aria-label={`Marquer « ${n.titre} » comme lue`}
                            title="Marquer comme lue"
                            onClick={() => void marquerLue(n.id)}
                          >
                            <i aria-hidden />
                            <svg viewBox="0 0 24 24" aria-hidden>
                              <path d="M5 12.5l4.5 4.5L19 7.5" />
                            </svg>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}

          {page && page.total > toutes.length && (
            <p className="nc-pied">
              Affichage des {toutes.length} notifications les plus récentes sur {page.total}.
            </p>
          )}
        </section>

        {prefsOuvertes && prefs && (
          <aside className="nc-prefs" aria-label="Préférences de notification">
            <div className="nc-prefs-tete">
              <h2>Préférences</h2>
              <p>Choisissez comment être prévenu pour chaque type d’événement.</p>
            </div>
            <div className="nc-prefs-colonnes" aria-hidden>
              <span />
              <span>Application</span>
              <span>E-mail</span>
              <span>SMS</span>
            </div>
            <ul className="nc-prefs-liste">
              {TYPES_PREFS.map((t) => {
                const canaux = canauxPour(t.type);
                return (
                  <li key={t.type}>
                    <div>
                      <strong>{t.libelle}</strong>
                      <small>{t.description}</small>
                    </div>
                    <Interrupteur
                      actif={canaux.includes('IN_APP')}
                      libelle={`${t.libelle} dans l’application`}
                      onChange={() => basculerCanal(t.type, 'IN_APP')}
                    />
                    <Interrupteur
                      actif={canaux.includes('EMAIL')}
                      libelle={`${t.libelle} par e-mail`}
                      onChange={() => basculerCanal(t.type, 'EMAIL')}
                    />
                    <Interrupteur
                      actif={canaux.includes('SMS')}
                      libelle={`${t.libelle} par SMS`}
                      onChange={() => basculerCanal(t.type, 'SMS')}
                    />
                  </li>
                );
              })}
            </ul>
            <div className="nc-prefs-recap">
              <div>
                <strong>Récapitulatif quotidien</strong>
                <small>Un e-mail chaque matin avec ce qui reste à traiter.</small>
              </div>
              <Interrupteur
                actif={Boolean(prefs.recapitulatifQuotidien)}
                libelle="Récapitulatif quotidien par e-mail"
                onChange={() => setPrefs({ ...prefs, recapitulatifQuotidien: !prefs.recapitulatifQuotidien })}
              />
            </div>
            <div className="nc-prefs-actions">
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => {
                  setPrefsOuvertes(false);
                  void chargerPrefs();
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                className="bouton"
                disabled={enCoursPrefs}
                onClick={() => void enregistrerPrefs()}
              >
                {enCoursPrefs ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
