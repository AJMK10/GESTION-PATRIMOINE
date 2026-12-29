import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { Trait } from './trait.js';
import { MISANDRO, PortraitMisandro } from './misandro.js';

/**
 * Bulles d'aide sur les écrans (visites guidées) : la zone utile reste éclairée, le reste s'assombrit,
 * une bulle explique. Deux modes : « visite » (on lit, on clique sur Suivant) et « faire » (la personne
 * fait le geste pour de vrai ; la bulle avance d'elle-même quand l'écran attendu apparaît).
 */

export interface EtapeVisite {
  /** Élément à éclairer (sélecteur CSS). Sans cible : bulle au centre de l'écran. */
  cible?: string;
  titre: string;
  texte: string;
  /** Page à ouvrir pour cette étape (si on n'y est pas déjà). */
  vue?: string;
  /** Avance d'elle-même quand cet élément apparaît… */
  suivantQuandApparait?: string;
  /** … ou quand celui-ci disparaît (une fenêtre qui se ferme après l'enregistrement). */
  suivantQuandDisparait?: string;
  /** Mise en garde affichée dans la bulle (geste réel, irréversible…). */
  avertissement?: string;
  /** Sautée sans bruit si l'élément n'existe pas pour ce compte (droits, petit écran). */
  facultative?: boolean;
}

export interface Visite {
  id: string;
  titre: string;
  resume: string;
  mode: 'visite' | 'faire';
  /** Droits nécessaires : tous doivent être présents. */
  permissions: string[];
  /** Pages qu'il faut pouvoir ouvrir. */
  vues: string[];
  etapes: EtapeVisite[];
}

export const VISITES: readonly Visite[] = [
  {
    id: 'decouvrir',
    titre: 'Découvrir SIGP',
    resume: 'Le menu, la recherche, vos tâches et l’aide, en une minute.',
    mode: 'visite',
    permissions: [],
    vues: [],
    etapes: [
      {
        vue: 'tableau',
        titre: 'Bienvenue dans SIGP',
        texte:
          'En une minute, voici l’essentiel pour bien démarrer. Vous pouvez arrêter à tout moment et reprendre plus tard depuis le Guide pas à pas.',
      },
      {
        cible: '[data-visite="menu"]',
        titre: 'Le menu',
        texte:
          'Toutes les rubriques sont ici : vos biens, l’inventaire, la comptabilité. « Plus de fonctions » regroupe le reste.',
        facultative: true,
      },
      {
        cible: '[data-visite="recherche"]',
        titre: 'Chercher une page ou un bien',
        texte: 'Tapez quelques lettres : le nom d’une page, d’un bien ou son code. Raccourci : Ctrl + K.',
        facultative: true,
      },
      {
        cible: '.accueil-actions',
        titre: 'Les gestes du quotidien',
        texte: 'Les actions les plus courantes, en un clic depuis l’accueil.',
        facultative: true,
      },
      {
        cible: '[data-visite="taches"]',
        titre: 'Vos tâches',
        texte: 'Ce qui attend votre validation ou votre signature. Le chiffre rouge indique combien.',
        facultative: true,
      },
      {
        cible: '[data-visite="notifications"]',
        titre: 'Les notifications',
        texte: 'Les nouvelles qui vous concernent : une demande validée, un inventaire terminé…',
        facultative: true,
      },
      {
        cible: '[data-visite="personnaliser"]',
        titre: 'Un accueil à votre façon',
        texte: 'Choisissez les blocs et les chiffres affichés sur votre accueil, et leur ordre.',
        facultative: true,
      },
      {
        cible: '.assistant-bouton',
        titre: 'Besoin d’aide ? C’est moi.',
        texte:
          'Cliquez sur ma photo, en bas à droite, pour poser une question ou pour que je vous montre un geste à l’écran. Le Guide pas à pas, dans le menu de votre compte, propose d’autres visites comme celle-ci.',
        facultative: true,
      },
    ],
  },
  {
    id: 'ajouter-bien',
    titre: 'Ajouter un bien',
    resume: 'Enregistrer un bien que vous avez déjà, avec sa photo.',
    mode: 'faire',
    permissions: ['piece-entree:creer', 'categorie:lire', 'localisation:lire'],
    vues: ['ajouter-bien'],
    etapes: [
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-nom"]',
        titre: 'Le nom du bien',
        texte: 'Écrivez un nom clair, par exemple « Ordinateur portable HP ». Puis cliquez sur Suivant.',
      },
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-categorie"]',
        titre: 'Sa catégorie',
        texte: 'Choisissez-la dans la liste : elle fixe la durée d’amortissement du bien.',
      },
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-lieu"]',
        titre: 'Le lieu',
        texte: 'Où se trouve le bien. S’il manque, « + Nouveau lieu… » en bas de la liste le crée.',
      },
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-achat"]',
        titre: 'Valeur et date d’achat',
        texte: 'Laissez la valeur vide si vous ne la connaissez pas. Une date approximative suffit.',
      },
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-photo"]',
        titre: 'La photo',
        texte: 'Une photo du bien est obligatoire : elle sert à le reconnaître, avant son étiquette.',
        facultative: true,
      },
      {
        vue: 'ajouter-bien',
        cible: '[data-visite="bien-enregistrer"]',
        titre: 'Enregistrez',
        texte: 'Quand tout est rempli, cliquez sur « Enregistrer le bien ».',
        avertissement: 'Le bien est alors enregistré pour de vrai dans votre registre.',
        suivantQuandApparait: '.simple-succes',
      },
      {
        cible: '.simple-succes .simple-suite',
        titre: 'C’est fait !',
        texte:
          'Le bien a son code. Étape suivante : imprimer son étiquette, la coller, puis la confirmer. Vous pourrez ensuite l’affecter.',
        facultative: true,
      },
    ],
  },
  {
    id: 'affecter-bien',
    titre: 'Affecter un bien',
    resume: 'Confier un bien à une personne ou à un service.',
    mode: 'faire',
    permissions: ['piece-mouvement:creer', 'agent:lire', 'bien:lire'],
    vues: ['affecter-bien'],
    etapes: [
      {
        vue: 'affecter-bien',
        cible: '[data-visite="affecter-bien"]',
        titre: 'Quel bien ?',
        texte: 'Cherchez le bien par son nom ou son code, puis choisissez-le dans la liste.',
      },
      {
        vue: 'affecter-bien',
        cible: '[data-visite="affecter-cible"]',
        titre: 'À qui ?',
        texte: 'À une personne, à un service, ou simplement à un lieu. Choisissez puis complétez.',
      },
      {
        vue: 'affecter-bien',
        cible: '[data-visite="affecter-lieu"]',
        titre: 'Où sera-t-il ?',
        texte: 'Le lieu où le bien sera utilisé, et la date à partir de laquelle il y est.',
      },
      {
        vue: 'affecter-bien',
        cible: '[data-visite="affecter-valider"]',
        titre: 'Validez',
        texte:
          'Cliquez sur le bouton pour confirmer. Un bien doit être étiqueté avant de pouvoir être affecté.',
        avertissement: 'L’affectation est enregistrée pour de vrai (ou envoyée pour validation).',
        suivantQuandApparait: '.simple-succes',
      },
      {
        cible: '.simple-succes',
        titre: 'C’est fait !',
        texte:
          'Si la personne n’a pas signé sur l’écran, ouvrez la fiche du bien pour lui faire signer la remise.',
        facultative: true,
      },
    ],
  },
  {
    id: 'inventaire',
    titre: 'Faire un inventaire',
    resume: 'Créer un inventaire et le confier à la personne qui compte.',
    mode: 'faire',
    permissions: ['campagne:lire', 'campagne:creer'],
    vues: ['campagnes'],
    etapes: [
      {
        vue: 'campagnes',
        cible: '[data-visite="inventaire-nouveau"]',
        titre: 'Créez l’inventaire',
        texte: 'Cliquez sur « Nouvel inventaire ».',
        suivantQuandApparait: '[data-visite="inventaire-nom"]',
      },
      {
        cible: '[data-visite="inventaire-nom"]',
        titre: 'Son nom',
        texte: 'Par exemple « Inventaire 2026 ». Puis cliquez sur Suivant.',
      },
      {
        cible: '[data-visite="inventaire-ou"]',
        titre: 'Où compter ?',
        texte: 'Tous les sites, ou un seul : seuls les biens de ce site seront comptés.',
      },
      {
        cible: '[data-visite="inventaire-qui"]',
        titre: 'Qui compte ?',
        texte: 'La personne qui scannera les biens avec l’application mobile SIGP.',
      },
      {
        cible: '[data-visite="inventaire-creer"]',
        titre: 'Démarrez',
        texte: 'Cliquez sur « Créer et démarrer l’inventaire » : SIGP prépare tout seul la liste des biens.',
        avertissement: 'L’inventaire est créé pour de vrai et confié à la personne choisie.',
        suivantQuandDisparait: '[data-visite="inventaire-nom"]',
      },
      {
        vue: 'campagnes',
        cible: '[data-visite="inventaire-liste"]',
        titre: 'L’inventaire est lancé',
        texte:
          'La personne choisie scanne les biens avec son téléphone. Suivez l’avancement ici, avec « Où en est le comptage ? ».',
        facultative: true,
      },
    ],
  },
];

/* ------------------------------------------------------------------ Mémoire des visites faites */
function cleMemoire(utilisateurId: string) {
  return `sigp.visites.${utilisateurId}`;
}

function lireFaites(utilisateurId: string): string[] {
  try {
    const brut = localStorage.getItem(cleMemoire(utilisateurId));
    const liste: unknown = brut ? JSON.parse(brut) : [];
    return Array.isArray(liste) ? liste.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ Contexte */
interface ContexteVisite {
  disponibles: Visite[];
  faites: ReadonlySet<string>;
  lancer: (id: string) => void;
}

const Contexte = createContext<ContexteVisite>({
  disponibles: [],
  faites: new Set(),
  lancer: () => undefined,
});

export function useVisites(): ContexteVisite {
  return useContext(Contexte);
}

interface ProprietesFournisseur {
  utilisateurId: string;
  permissions: readonly string[];
  peutOuvrir: (vue: string) => boolean;
  vue: string;
  naviguer: (vue: string) => void;
  children: ReactNode;
}

export function FournisseurVisites({
  utilisateurId,
  permissions,
  peutOuvrir,
  vue,
  naviguer,
  children,
}: ProprietesFournisseur) {
  const [faites, setFaites] = useState<string[]>(() => lireFaites(utilisateurId));
  const [active, setActive] = useState<{ visite: Visite; index: number } | null>(null);

  const disponibles = useMemo(
    () =>
      VISITES.filter(
        (v) => v.permissions.every((p) => permissions.includes(p)) && v.vues.every((x) => peutOuvrir(x)),
      ),
    // peutOuvrir change à chaque rendu : les droits suffisent à recalculer.

    [permissions],
  );

  const marquerFaite = useCallback(
    (id: string) => {
      setFaites((avant) => {
        if (avant.includes(id)) return avant;
        const suivante = [...avant, id];
        try {
          localStorage.setItem(cleMemoire(utilisateurId), JSON.stringify(suivante));
        } catch {
          // Stockage indisponible : la visite pourra être reproposée.
        }
        return suivante;
      });
    },
    [utilisateurId],
  );

  const lancer = useCallback((id: string) => {
    const visite = VISITES.find((v) => v.id === id);
    if (visite) setActive({ visite, index: 0 });
  }, []);

  // Première connexion : la visite de découverte se lance seule, une fois, sur l'accueil.
  // Jamais sous un navigateur piloté (essais automatiques).
  useEffect(() => {
    if (active || vue !== 'tableau' || faites.includes('decouvrir') || navigator.webdriver) return undefined;
    const t = window.setTimeout(() => lancer('decouvrir'), 1200);
    return () => window.clearTimeout(t);
  }, [active, vue, faites, lancer]);

  const valeur = useMemo(
    () => ({ disponibles, faites: new Set(faites), lancer }),
    [disponibles, faites, lancer],
  );

  return (
    <Contexte.Provider value={valeur}>
      {children}
      {active && (
        <Bulle
          key={`${active.visite.id}-${active.index}`}
          visite={active.visite}
          index={active.index}
          vue={vue}
          naviguer={naviguer}
          onAller={(index) => setActive({ visite: active.visite, index })}
          onFin={(terminee) => {
            // La découverte ne revient pas, même passée ; les autres seulement si elles sont finies.
            if (terminee || active.visite.id === 'decouvrir') marquerFaite(active.visite.id);
            setActive(null);
          }}
        />
      )}
    </Contexte.Provider>
  );
}

/* ------------------------------------------------------------------ Bulle et zone éclairée */
const MARGE = 8;
const LARGEUR_BULLE = 340;

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function trouver(selecteur: string | undefined): HTMLElement | null {
  if (!selecteur) return null;
  const el = document.querySelector<HTMLElement>(selecteur);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

function memeRect(a: Rect | null, b: Rect | null) {
  if (!a || !b) return a === b;
  return (
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

interface ProprietesBulle {
  visite: Visite;
  index: number;
  vue: string;
  naviguer: (vue: string) => void;
  onAller: (index: number) => void;
  onFin: (terminee: boolean) => void;
}

function Bulle({ visite, index, vue, naviguer, onAller, onFin }: ProprietesBulle) {
  const etape = visite.etapes[index]!;
  const derniere = index === visite.etapes.length - 1;
  const attend = Boolean(etape.suivantQuandApparait || etape.suivantQuandDisparait);
  // Revenir sur une étape qui attend un geste déjà fait la sauterait aussitôt : pas de retour.
  const precedente = visite.etapes[index - 1];
  const peutRevenir = index > 0 && !precedente?.suivantQuandApparait && !precedente?.suivantQuandDisparait;
  const [rect, setRect] = useState<Rect | null>(null);
  const [introuvable, setIntrouvable] = useState(false);
  const [taille, setTaille] = useState({ largeur: LARGEUR_BULLE, hauteur: 200 });
  const bulle = useRef<HTMLDivElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const defile = useRef(false);
  const vueRef = useRef(vue);
  vueRef.current = vue;

  const suivant = useCallback(() => {
    if (derniere) onFin(true);
    else onAller(index + 1);
  }, [derniere, index, onAller, onFin]);

  // Ouvre la bonne page, puis suit l'élément (il peut bouger, apparaître ou disparaître).
  useEffect(() => {
    if (etape.vue && vueRef.current !== etape.vue) naviguer(etape.vue);
    const debut = Date.now();
    let avance = false;
    const minuterie = window.setInterval(() => {
      if (avance) return;
      if (etape.suivantQuandApparait && trouver(etape.suivantQuandApparait)) {
        avance = true;
        suivant();
        return;
      }
      if (
        etape.suivantQuandDisparait &&
        Date.now() - debut > 400 &&
        !document.querySelector(etape.suivantQuandDisparait)
      ) {
        avance = true;
        suivant();
        return;
      }
      const el = trouver(etape.cible);
      if (el) {
        if (!defile.current) {
          defile.current = true;
          const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduit ? 'auto' : 'smooth' });
          // Un champ à remplir reçoit le curseur ; sinon la bulle le garde.
          if (el.matches('input, select, textarea')) el.focus({ preventScroll: true });
          else
            el.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea')?.focus({
              preventScroll: true,
            });
        }
        const r = el.getBoundingClientRect();
        const suivante = { top: r.top, left: r.left, width: r.width, height: r.height };
        setRect((avant) => (memeRect(avant, suivante) ? avant : suivante));
        setIntrouvable(false);
      } else if (etape.cible) {
        setRect(null);
        if (Date.now() - debut > 1500) {
          if (etape.facultative) {
            avance = true;
            suivant();
          } else setIntrouvable(true);
        }
      }
    }, 120);
    return () => window.clearInterval(minuterie);
    // Une étape = un seul suivi : la clé du composant change à chaque étape.
  }, []);

  // La bulle se mesure pour se placer à côté de l'élément sans sortir de l'écran.
  useLayoutEffect(() => {
    const b = bulle.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    if (Math.abs(r.width - taille.largeur) > 1 || Math.abs(r.height - taille.hauteur) > 1) {
      setTaille({ largeur: r.width, hauteur: r.height });
    }
  });

  useEffect(() => {
    if (!etape.cible || etape.cible.length === 0) titre.current?.focus({ preventScroll: true });
  }, [etape.cible]);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      const dansChamp = (e.target as HTMLElement | null)?.matches?.('input, select, textarea');
      if (e.key === 'Escape') onFin(false);
      else if (!dansChamp && e.key === 'ArrowRight' && !attend) suivant();
      else if (!dansChamp && e.key === 'ArrowLeft' && peutRevenir) onAller(index - 1);
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [attend, index, peutRevenir, onAller, onFin, suivant]);

  const l = window.innerWidth;
  const h = window.innerHeight;
  const trou = rect
    ? {
        top: Math.max(0, rect.top - MARGE),
        left: Math.max(0, rect.left - MARGE),
        width: Math.min(l, rect.width + MARGE * 2),
        height: Math.min(h, rect.height + MARGE * 2),
      }
    : null;

  // Placement : à droite de l'élément s'il y a la place (la bulle ne cache pas la suite du
  // formulaire), sinon dessous, dessus, à gauche ; au centre sans élément.
  let position: { top: number; left: number };
  let fleche: { cote: 'haut' | 'bas' | 'gauche' | 'droite'; x?: number; y?: number } | null = null;
  const etroit = l < 640;
  if (!trou) {
    position = { top: Math.max(16, (h - taille.hauteur) / 2), left: Math.max(16, (l - taille.largeur) / 2) };
  } else {
    const centreX = trou.left + trou.width / 2;
    const centreY = trou.top + Math.min(trou.height, h - trou.top) / 2;
    const left = Math.min(Math.max(16, centreX - taille.largeur / 2), l - taille.largeur - 16);
    const topCote = Math.min(Math.max(12, centreY - taille.hauteur / 2), h - taille.hauteur - 12);
    const aDroite = trou.left + trou.width + 16;
    const aGauche = trou.left - 16 - taille.largeur;
    const dessous = trou.top + trou.height + 14;
    const dessus = trou.top - 14 - taille.hauteur;
    if (aDroite + taille.largeur <= l - 12) {
      position = { top: topCote, left: aDroite };
      fleche = { cote: 'gauche', y: centreY - topCote };
    } else if (dessous + taille.hauteur <= h - 12) {
      position = { top: dessous, left };
      fleche = { cote: 'haut', x: centreX - left };
    } else if (dessus >= 12) {
      position = { top: dessus, left };
      fleche = { cote: 'bas', x: centreX - left };
    } else if (aGauche >= 12) {
      position = { top: topCote, left: aGauche };
      fleche = { cote: 'droite', y: centreY - topCote };
    } else {
      position = { top: h - taille.hauteur - 12, left };
    }
    if (fleche?.x !== undefined) fleche.x = Math.min(Math.max(18, fleche.x), taille.largeur - 18);
    if (fleche?.y !== undefined) fleche.y = Math.min(Math.max(18, fleche.y), taille.hauteur - 18);
  }

  const voile = (style: Rect, cle: string) => (
    <div key={cle} className="visite-voile" style={style} onClick={(e) => e.stopPropagation()} />
  );

  return createPortal(
    <div className="visite" data-mode={visite.mode}>
      {trou ? (
        <>
          {voile({ top: 0, left: 0, width: l, height: trou.top }, 'haut')}
          {voile(
            {
              top: trou.top + trou.height,
              left: 0,
              width: l,
              height: Math.max(0, h - trou.top - trou.height),
            },
            'bas',
          )}
          {voile({ top: trou.top, left: 0, width: trou.left, height: trou.height }, 'gauche')}
          {voile(
            {
              top: trou.top,
              left: trou.left + trou.width,
              width: Math.max(0, l - trou.left - trou.width),
              height: trou.height,
            },
            'droite',
          )}
          <div
            className={`visite-anneau${attend ? ' attend' : ''}`}
            style={{ top: trou.top, left: trou.left, width: trou.width, height: trou.height }}
            aria-hidden
          />
        </>
      ) : (
        voile({ top: 0, left: 0, width: l, height: h }, 'plein')
      )}

      <div
        ref={bulle}
        className={`visite-bulle${etroit ? ' etroite' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="visite-titre"
        aria-describedby="visite-texte"
        style={etroit ? undefined : { top: position.top, left: position.left, width: LARGEUR_BULLE }}
      >
        {fleche && !etroit && (
          <span
            className={`visite-fleche ${fleche.cote}`}
            style={fleche.x !== undefined ? { left: fleche.x } : { top: fleche.y }}
            aria-hidden
          />
        )}
        <div className="visite-tete">
          <PortraitMisandro taille="mini" />
          <span className="visite-nom">
            {MISANDRO.prenom} · {visite.titre}
          </span>
          <span className="visite-compteur">
            {index + 1} sur {visite.etapes.length}
          </span>
          <button
            type="button"
            className="visite-fermer"
            aria-label="Arrêter le guide"
            title="Arrêter le guide"
            onClick={() => onFin(false)}
          >
            <Trait nom="x" />
          </button>
        </div>
        <div className="visite-points" aria-hidden>
          {visite.etapes.map((e, i) => (
            <span
              key={`${e.titre}-${i}`}
              className={i < index ? 'fait' : i === index ? 'actuel' : undefined}
            />
          ))}
        </div>
        <h2 id="visite-titre" ref={titre} tabIndex={-1}>
          {etape.titre}
        </h2>
        <p id="visite-texte" aria-live="polite">
          {introuvable
            ? 'Cet élément n’est pas affiché pour le moment. Revenez à l’étape précédente, ou arrêtez le guide et reprenez-le plus tard.'
            : etape.texte}
        </p>
        {etape.avertissement && !introuvable && (
          <p className="visite-avertissement">
            <Trait nom="triangle-alert" /> {etape.avertissement}
          </p>
        )}
        {attend && !introuvable && (
          <p className="visite-attente">
            <span className="visite-pulsation" aria-hidden /> Faites-le sur l’écran : le guide continue tout
            seul.
          </p>
        )}
        <div className="visite-pied">
          <button type="button" className="visite-passer" onClick={() => onFin(false)}>
            {visite.mode === 'visite' && index === 0 ? 'Plus tard' : 'Arrêter'}
          </button>
          <span className="visite-boutons">
            {peutRevenir && (
              <button type="button" className="bouton bouton-secondaire" onClick={() => onAller(index - 1)}>
                Précédent
              </button>
            )}
            {attend && !introuvable ? (
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={suivant}
                title="Passer cette étape sans la faire"
              >
                Passer
              </button>
            ) : (
              <button type="button" className="bouton" onClick={suivant} autoFocus={!etape.cible}>
                {derniere ? 'Terminer' : index === 0 && visite.mode === 'visite' ? 'Commencer' : 'Suivant'}
              </button>
            )}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
