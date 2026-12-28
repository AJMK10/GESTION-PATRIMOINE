import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';

import { appeler, ErreurApi, type EtatDemarrage, type Localisation } from './api.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';
import { Trait } from './trait.js';

type Naviguer = (vue: string, filtres?: Record<string, string>) => void;

/* ------------------------------------------------------------------ Gros boutons de l'accueil */
/** Droits exigés par chaque action ; un module absent de l'offre a déjà retiré les siens. */
export function actionsAccueil(
  permissions: readonly string[],
): { vue: string; titre: string; aide: string }[] {
  const a = (p: string) => permissions.includes(p);
  // Le gestionnaire a déjà ses cinq actions ; pour un simple utilisateur, signer est le geste principal.
  const simpleUtilisateur = !a('piece-entree:creer') && !a('piece-mouvement:creer');
  return [
    ...(simpleUtilisateur && a('portail:consulter')
      ? [{ vue: 'portail', titre: 'Mes biens et signatures', aide: 'Voir et signer vos remises' }]
      : []),
    ...(a('piece-entree:creer') && a('categorie:lire') && a('localisation:lire')
      ? [{ vue: 'ajouter-bien', titre: 'Ajouter un bien', aide: 'Enregistrer un nouveau bien' }]
      : []),
    ...(a('piece-mouvement:creer') && a('agent:lire') && a('bien:lire')
      ? [{ vue: 'affecter-bien', titre: 'Affecter un bien', aide: 'Remettre un bien à une personne' }]
      : []),
    ...(a('campagne:lire') && (a('campagne:creer') || a('constat:saisir'))
      ? [{ vue: 'campagnes', titre: 'Faire un inventaire', aide: 'Lancer ou suivre un comptage' }]
      : []),
    ...(a('bien:lire') && (a('incident:declarer') || a('perte-vol:declarer'))
      ? [{ vue: 'declarer', titre: 'Signaler une panne ou une perte', aide: 'Prévenir le gestionnaire' }]
      : []),
    ...(a('bien:lire') && a('etiquette:imprimer')
      ? [{ vue: 'etiquetage', titre: 'Imprimer des étiquettes', aide: 'Codes QR à coller sur les biens' }]
      : []),
  ];
}

export function ActionsAccueil({
  permissions,
  particulier = false,
  onNaviguer,
}: {
  permissions: readonly string[];
  /** À la maison, on signale une panne plus souvent qu'on n'affecte un bien. */
  particulier?: boolean;
  onNaviguer: Naviguer;
}) {
  // Trois gestes au plus ; les autres se font depuis la fiche d'un bien.
  const actions = actionsAccueil(permissions)
    .filter((a) => !particulier || a.vue !== 'affecter-bien')
    .slice(0, 3);
  if (actions.length === 0) return null;
  return (
    <nav className="accueil-actions" aria-label="Que voulez-vous faire ?">
      {actions.map((a) => (
        <button key={a.vue} type="button" onClick={() => onNaviguer(a.vue)}>
          <Picto vue={a.vue} />
          <span className="accueil-action-texte">
            <strong>{a.titre}</strong>
            <small>{a.aide}</small>
          </span>
          <span className="accueil-action-fleche" aria-hidden="true">
            <Trait nom="arrow-right" />
          </span>
        </button>
      ))}
    </nav>
  );
}

/* ------------------------------------------------------------------ Guide de démarrage */
interface ProprietesGuide {
  particulier?: boolean;
  entiteId: string;
  permissions: readonly string[];
  onNaviguer: Naviguer;
}

/** Les quatre premières étapes d'un nouvel espace ; disparaît une fois terminé ou masqué. */
export function GuideDemarrage({ entiteId, permissions, particulier = false, onNaviguer }: ProprietesGuide) {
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

  const etapes: { picto: string; titre: string; aide: string; fait: boolean; contenu: ReactNode }[] = [
    {
      picto: 'localisations',
      titre: 'Vos lieux',
      aide:
        etat.nbLieux > 0
          ? compte(etat.nbLieux, 'lieu créé', 'lieux créés')
          : particulier
            ? 'Salon, chambre, garage…'
            : 'Bureaux, magasins, agences…',
      fait: etat.nbLieux > 0,
      contenu: (
        <form onSubmit={(e) => void ajouterLieu(e)}>
          <input
            value={lieu}
            onChange={(e) => setLieu(e.target.value)}
            maxLength={150}
            placeholder={particulier ? 'Ex. Salon' : 'Ex. Bureau direction'}
            aria-label="Nom du lieu"
          />
          <button type="submit" className="bouton" disabled={enCours || !lieu.trim()}>
            Ajouter
          </button>
        </form>
      ),
    },
    {
      picto: 'biens',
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
      picto: 'agents',
      titre: particulier ? 'Votre famille' : 'Vos collègues',
      aide:
        etat.nbUtilisateurs > 1
          ? compte(etat.nbUtilisateurs, 'compte actif', 'comptes actifs')
          : etat.validationSimple
            ? 'Pour partager le travail ou leur confier des biens.'
            : 'Il faut au moins deux personnes : l’une prépare, l’autre valide.',
      fait: etat.nbUtilisateurs > 1,
      contenu: a('utilisateur:creer') && (
        <button type="button" className="bouton" onClick={() => onNaviguer('utilisateurs')}>
          {particulier ? 'Inviter un proche' : 'Inviter un collègue'}
        </button>
      ),
    },
    {
      picto: 'etiquetage',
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
                <Picto vue={e.picto} /> {e.titre}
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

/** Page de cartes d'une entrée du menu ; un groupe vide ne s'affiche pas. */
export function PageRubrique({
  titre,
  groupes,
  pied,
  onNaviguer,
}: {
  titre: string;
  groupes: { titre: string; replie?: boolean | undefined; cartes: CarteRubrique[] }[];
  pied?: ReactNode;
  onNaviguer: Naviguer;
}) {
  return (
    <section className="rubrique">
      <h1>{titre}</h1>
      {groupes.map((g) => {
        const visibles = g.cartes.filter((c) => c.visible);
        if (visibles.length === 0) return null;
        const cartes = (
          <div className="rubrique-cartes">
            {visibles.map((c) => (
              <button key={c.vue} type="button" onClick={() => onNaviguer(c.vue)}>
                <Picto vue={c.vue} />
                <span>
                  <strong>{c.titre}</strong>
                  <small>{c.sous}</small>
                </span>
              </button>
            ))}
          </div>
        );
        return g.replie ? (
          <details key={g.titre} className="rubrique-groupe">
            <summary>{g.titre}</summary>
            {cartes}
          </details>
        ) : (
          <section key={g.titre} className="rubrique-groupe">
            <h2>{g.titre}</h2>
            {cartes}
          </section>
        );
      })}
      {pied}
    </section>
  );
}
