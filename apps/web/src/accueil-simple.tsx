import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';

import { appeler, ErreurApi, type EtatDemarrage, type Localisation } from './api.js';
import { AlerteFlash } from './flash.js';

type Naviguer = (vue: string, filtres?: Record<string, string>) => void;

/* ------------------------------------------------------------------ Gros boutons de l'accueil */
const TRACES = {
  ajouter: 'M12 5v14M5 12h14',
  affecter: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-2a5 5 0 0 1 5-5h4M15 18h7M19 15l3 3-3 3',
  inventaire: 'M9 5h6M9 3h6v4H9zM6 5H5v16h14V5h-1M9 13l2 2 4-4',
  declarer: 'M12 4 2.5 20h19L12 4zM12 10v4M12 17h.01',
  portail: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  etiquettes: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8h.01',
} as const;

/** Droits exigés par chaque action ; un module absent de l'offre a déjà retiré les siens. */
export function actionsAccueil(
  permissions: readonly string[],
): { vue: string; titre: string; trace: keyof typeof TRACES }[] {
  const a = (p: string) => permissions.includes(p);
  // Le gestionnaire a déjà ses cinq actions ; pour un simple utilisateur, signer est le geste principal.
  const simpleUtilisateur = !a('piece-entree:creer') && !a('piece-mouvement:creer');
  return [
    ...(simpleUtilisateur && a('portail:consulter')
      ? [{ vue: 'portail', titre: 'Mes biens et signatures', trace: 'portail' as const }]
      : []),
    ...(a('piece-entree:creer') && a('categorie:lire') && a('localisation:lire')
      ? [{ vue: 'ajouter-bien', titre: 'Ajouter un bien', trace: 'ajouter' as const }]
      : []),
    ...(a('piece-mouvement:creer') && a('agent:lire') && a('bien:lire')
      ? [{ vue: 'affecter-bien', titre: 'Affecter un bien', trace: 'affecter' as const }]
      : []),
    ...(a('campagne:lire') && (a('campagne:creer') || a('constat:saisir'))
      ? [{ vue: 'campagnes', titre: 'Faire un inventaire', trace: 'inventaire' as const }]
      : []),
    ...(a('bien:lire') && (a('incident:declarer') || a('perte-vol:declarer'))
      ? [{ vue: 'declarer', titre: 'Signaler une panne ou une perte', trace: 'declarer' as const }]
      : []),
    ...(a('bien:lire') && a('etiquette:imprimer')
      ? [{ vue: 'etiquetage', titre: 'Imprimer des étiquettes', trace: 'etiquettes' as const }]
      : []),
  ];
}

export function ActionsAccueil({
  permissions,
  onNaviguer,
}: {
  permissions: readonly string[];
  onNaviguer: Naviguer;
}) {
  // Trois gestes au plus ; les autres se font depuis la fiche d'un bien.
  const actions = actionsAccueil(permissions).slice(0, 3);
  if (actions.length === 0) return null;
  return (
    <nav className="accueil-actions" aria-label="Que voulez-vous faire ?">
      {actions.map((a) => (
        <button key={a.vue} type="button" onClick={() => onNaviguer(a.vue)}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d={TRACES[a.trace]} />
          </svg>
          <span>{a.titre}</span>
        </button>
      ))}
    </nav>
  );
}

/* ------------------------------------------------------------------ Guide de démarrage */
interface ProprietesGuide {
  entiteId: string;
  permissions: readonly string[];
  onNaviguer: Naviguer;
}

/** Les quatre premières étapes d'un nouvel espace ; disparaît une fois terminé ou masqué. */
export function GuideDemarrage({ entiteId, permissions, onNaviguer }: ProprietesGuide) {
  const cle = `sigp.demarrage.masque.${entiteId}`;
  const [masque, setMasque] = useState(() => {
    try {
      return localStorage.getItem(cle) === '1';
    } catch {
      return false;
    }
  });
  const [etat, setEtat] = useState<EtatDemarrage | null>(null);
  const [lieu, setLieu] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const a = (p: string) => permissions.includes(p);
  const concerne = a('localisation:gerer') && a('piece-entree:creer');

  const charger = useCallback(async () => {
    try {
      setEtat(await appeler<EtatDemarrage>('/api/v1/demarrage', { entiteId }));
    } catch {
      // Le guide est une aide : sans réponse, l'accueil s'affiche sans lui.
    }
  }, [entiteId]);

  useEffect(() => {
    if (concerne && !masque) void charger();
  }, [concerne, masque, charger]);

  async function ajouterLieu(e: FormEvent) {
    e.preventDefault();
    const libelle = lieu.trim();
    if (!libelle) return;
    setEnCours(true);
    setMessage(null);
    try {
      await appeler<Localisation>('/api/v1/demarrage/lieux', {
        entiteId,
        method: 'POST',
        corps: { libelle },
      });
      setLieu('');
      setMessage(`Lieu « ${libelle} » ajouté.`);
      await charger();
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'Le lieu n’a pas pu être ajouté.');
    } finally {
      setEnCours(false);
    }
  }

  function masquer() {
    try {
      localStorage.setItem(cle, '1');
    } catch {
      // Stockage indisponible : le guide reviendra à la prochaine visite.
    }
    setMasque(true);
  }

  if (!concerne || masque || !etat) return null;

  const etapes: { titre: string; aide: string; fait: boolean; contenu: ReactNode }[] = [
    {
      titre: 'Vos lieux',
      aide:
        etat.nbLieux > 0 ? compte(etat.nbLieux, 'lieu créé', 'lieux créés') : 'Bureaux, magasins, agences…',
      fait: etat.nbLieux > 0,
      contenu: (
        <form onSubmit={(e) => void ajouterLieu(e)}>
          <input
            value={lieu}
            onChange={(e) => setLieu(e.target.value)}
            maxLength={150}
            placeholder="Ex. Bureau direction"
            aria-label="Nom du lieu"
          />
          <button type="submit" className="bouton" disabled={enCours || !lieu.trim()}>
            Ajouter
          </button>
        </form>
      ),
    },
    {
      titre: 'Vos biens',
      aide:
        etat.nbBiens > 0
          ? compte(etat.nbBiens, 'bien enregistré', 'biens enregistrés')
          : 'Un par un, ou tous ensemble depuis Excel.',
      fait: etat.nbBiens > 0,
      contenu: (
        <>
          <button type="button" className="bouton" onClick={() => onNaviguer('ajouter-bien')}>
            Saisir un bien
          </button>
          {a('reprise:executer') && a('reprise:lire') && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => onNaviguer('reprises')}>
              Importer depuis Excel (CSV)
            </button>
          )}
        </>
      ),
    },
    {
      titre: 'Vos collègues',
      aide:
        etat.nbUtilisateurs > 1
          ? compte(etat.nbUtilisateurs, 'compte actif', 'comptes actifs')
          : etat.validationSimple
            ? 'Pour partager le travail ou leur confier des biens.'
            : 'Il faut au moins deux personnes : l’une prépare, l’autre valide.',
      fait: etat.nbUtilisateurs > 1,
      contenu: a('utilisateur:creer') && (
        <button type="button" className="bouton" onClick={() => onNaviguer('utilisateurs')}>
          Inviter un collègue
        </button>
      ),
    },
    {
      titre: 'Vos étiquettes',
      aide:
        etat.nbEtiquettes > 0
          ? compte(etat.nbEtiquettes, 'étiquette imprimée', 'étiquettes imprimées')
          : 'À coller sur chaque bien pour le scanner avec un téléphone.',
      fait: etat.nbEtiquettes > 0,
      contenu: a('etiquette:imprimer') && (
        <button
          type="button"
          className="bouton"
          disabled={etat.nbBiens === 0}
          onClick={() => onNaviguer('etiquetage')}
        >
          Imprimer les étiquettes
        </button>
      ),
    },
  ];
  const faites = etapes.filter((e) => e.fait).length;
  if (faites === etapes.length) return null;
  const courante = etapes.findIndex((e) => !e.fait);

  return (
    <article className="guide-demarrage">
      <AlerteFlash message={message} />
      <header>
        <div>
          <h2>Bien démarrer</h2>
          <p>
            {faites} étape{faites > 1 ? 's' : ''} sur {etapes.length} terminée{faites > 1 ? 's' : ''}
          </p>
        </div>
        <button type="button" className="lien" onClick={masquer}>
          Masquer ce guide
        </button>
      </header>
      <ol>
        {etapes.map((e, i) => (
          <li key={e.titre} className={e.fait ? 'fait' : i === courante ? 'courante' : undefined}>
            <span className="guide-numero" aria-hidden>
              {e.fait ? '✓' : i + 1}
            </span>
            <div>
              <strong>
                {e.titre}
                {e.fait && <span className="sr-only"> (terminé)</span>}
              </strong>
              <p>{e.aide}</p>
              <div className="guide-boutons">{e.contenu}</div>
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

function compte(n: number, singulier: string, pluriel: string): string {
  return `${n} ${n > 1 ? pluriel : singulier}`;
}

/* ------------------------------------------------------------------ Pages de regroupement */
export interface CarteRubrique {
  vue: string;
  titre: string;
  sous: string;
  /** Faux : la personne n'a pas le droit d'ouvrir cette page. */
  visible: boolean;
}

/** Page « Réglages » ou « Autres opérations » du menu simple ; un groupe vide ne s'affiche pas. */
export function PageRubrique({
  titre,
  groupes,
  pied,
  onNaviguer,
}: {
  titre: string;
  groupes: { titre?: string; cartes: CarteRubrique[] }[];
  pied?: ReactNode;
  onNaviguer: Naviguer;
}) {
  return (
    <section className="rubrique">
      <h1>{titre}</h1>
      {groupes.map((g, i) => {
        const visibles = g.cartes.filter((c) => c.visible);
        if (visibles.length === 0) return null;
        return (
          <section key={g.titre ?? i} className="rubrique-groupe">
            {g.titre && <h2>{g.titre}</h2>}
            <div className="rubrique-cartes">
              {visibles.map((c) => (
                <button key={c.vue} type="button" onClick={() => onNaviguer(c.vue)}>
                  <strong>{c.titre}</strong>
                  <small>{c.sous}</small>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {pied}
    </section>
  );
}
