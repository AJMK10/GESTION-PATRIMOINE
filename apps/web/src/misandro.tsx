import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AvatarMisandro, type Geste } from './avatar-misandro.js';
import './misandro.css';

/**
 * Misandro, le guide SIGP (une vraie personne de l'équipe Burinfort, qui a donné son accord).
 * Il est le visage de l'aide : en photo dans le bouton, en personnage dessiné qui parle et fait
 * des gestes dans le panneau d'aide. La voix est celle du navigateur ; rien n'est envoyé ailleurs.
 */
export const MISANDRO = {
  prenom: 'Misandro',
  role: 'Votre guide SIGP',
  photo: '/equipe/conseiller.webp',
};

export type { Geste };

/** Une phrase du discours guidé, avec le geste qui l'accompagne. */
export interface PhraseDiscours {
  texte: string;
  geste: Geste;
}

/** Présentation de l'application en une trentaine de secondes. */
export const DISCOURS_APPLICATION: PhraseDiscours[] = [
  {
    geste: 'coucou',
    texte: 'Bonjour, moi c’est Misandro, votre guide SIGP. En trente secondes, je vous montre l’essentiel.',
  },
  {
    geste: 'montre',
    texte: 'À gauche, le menu : vos biens, vos inventaires, votre comptabilité et vos réglages.',
  },
  {
    geste: 'explique',
    texte: 'Commencez par enregistrer vos biens, un par un ou depuis votre fichier Excel.',
  },
  { geste: 'explique', texte: 'Imprimez ensuite les étiquettes QR, et collez-les sur chaque bien.' },
  {
    geste: 'montre',
    texte: 'Pour l’inventaire, vos agents scannent les étiquettes avec leur téléphone, même sans réseau.',
  },
  {
    geste: 'explique',
    texte: 'SIGP calcule les amortissements et prépare vos écritures selon le SYSCOHADA.',
  },
  {
    geste: 'pouce',
    texte: 'Une question ? Cliquez sur ma photo, en bas à droite. Je suis là pour vous guider !',
  },
];

const CLE_SON = 'sigp.misandro.son';

export const voixDisponible = typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Une voix française, masculine si le navigateur en propose une. */
function choisirVoix(): SpeechSynthesisVoice | undefined {
  const fr = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('fr'));
  return (
    fr.find((v) => /paul|henri|claude|thomas|daniel|antoine|mathieu|male|homme/i.test(v.name)) ??
    fr.find((v) => v.lang === 'fr-FR') ??
    fr[0]
  );
}

/** Texte d'une réponse, débarrassé de la mise en forme, pour être lu à voix haute. */
export function texteALire(texte: string): string {
  return texte
    .replace(/\[\[[a-z0-9-]+\]\]/g, '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * La voix de Misandro : son activé ou non (mémorisé), paroles en cours, et discours guidé
 * (phrases lues l'une après l'autre, avec geste et sous-titre).
 */
export function useVoixMisandro() {
  const [son, setSon] = useState(() => {
    if (!voixDisponible) return false;
    try {
      return localStorage.getItem(CLE_SON) === '1';
    } catch {
      return false;
    }
  });
  const [parle, setParle] = useState(false);
  const [discours, setDiscours] = useState<{ phrases: PhraseDiscours[]; index: number } | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);

  const taire = useCallback(() => {
    generation.current += 1;
    clearTimeout(minuteur.current);
    if (voixDisponible) window.speechSynthesis.cancel();
    setParle(false);
    setDiscours(null);
  }, []);

  /** Lit un texte ; « fin » est appelé quand il est terminé (même sans voix disponible). */
  const lire = useCallback((texte: string, fin?: () => void, avecVoix = true) => {
    const gen = generation.current;
    const terminer = () => {
      if (gen !== generation.current) return;
      setParle(false);
      fin?.();
    };
    clearTimeout(minuteur.current);
    if (!avecVoix || !voixDisponible) {
      // Sans voix : il « parle » le temps de lire le sous-titre.
      setParle(true);
      minuteur.current = setTimeout(terminer, Math.max(1800, texte.length * 62));
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const phrase = new SpeechSynthesisUtterance(texte);
    phrase.lang = 'fr-FR';
    phrase.pitch = 0.95;
    const voix = choisirVoix();
    if (voix) phrase.voice = voix;
    phrase.onstart = () => setParle(true);
    phrase.onend = terminer;
    phrase.onerror = terminer;
    synth.speak(phrase);
  }, []);

  const dire = useCallback(
    (texte: string) => {
      if (!texte) return;
      generation.current += 1;
      setDiscours(null);
      lire(texte);
    },
    [lire],
  );

  /** Discours guidé : toujours avec la voix si le navigateur en a une (le visiteur l'a demandé). */
  const presenter = useCallback(
    (phrases: PhraseDiscours[]) => {
      const gen = ++generation.current;
      const suivante = (index: number) => {
        if (gen !== generation.current) return;
        if (index >= phrases.length) {
          setDiscours(null);
          return;
        }
        setDiscours({ phrases, index });
        lire(phrases[index]!.texte, () => setTimeout(() => suivante(index + 1), 250));
      };
      suivante(0);
    },
    [lire],
  );

  const basculerSon = useCallback(() => {
    setSon((avant) => {
      const nouveau = !avant;
      try {
        if (nouveau) localStorage.setItem(CLE_SON, '1');
        else localStorage.removeItem(CLE_SON);
      } catch {
        /* rien */
      }
      if (!nouveau && voixDisponible) window.speechSynthesis.cancel();
      return nouveau;
    });
  }, []);

  useEffect(() => () => taire(), [taire]);

  const phrase = discours ? discours.phrases[discours.index]! : null;
  return {
    son,
    basculerSon,
    parle,
    dire,
    taire,
    presenter,
    enPresentation: discours !== null,
    sousTitre: phrase?.texte ?? null,
    gesteDiscours: phrase?.geste ?? null,
    progression: discours ? (discours.index + 1) / discours.phrases.length : 0,
  };
}

/** Petite photo ronde (bouton d'aide, bulles des visites guidées). */
export function PortraitMisandro({ taille = 'petit' }: { taille?: 'petit' | 'mini' }) {
  const [sansPhoto, setSansPhoto] = useState(false);
  return (
    <span className={`mis-portrait mis-portrait-${taille}`} aria-hidden="true">
      {sansPhoto ? (
        <span className="mis-initiale">M</span>
      ) : (
        <img src={MISANDRO.photo} alt="" width={64} height={64} onError={() => setSansPhoto(true)} />
      )}
      {taille === 'petit' && <span className="mis-en-ligne" />}
    </span>
  );
}

/**
 * Le cadre où Misandro, dessiné, salue à l'ouverture, accompagne ses paroles de gestes
 * et affiche les sous-titres du discours guidé.
 */
export function SceneMisandro({
  parle,
  geste,
  sousTitre,
  progression = 0,
  children,
}: {
  parle: boolean;
  geste?: Geste | null;
  sousTitre?: string | null;
  progression?: number;
  children?: ReactNode;
}) {
  const [salue, setSalue] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setSalue(false), 2800);
    return () => clearTimeout(t);
  }, []);
  const gesteVu: Geste = geste ?? (salue ? 'coucou' : parle ? 'explique' : 'repos');

  return (
    <div className={`mis-scene${parle ? ' parle' : ''}${sousTitre ? ' avec-sous-titre' : ''}`}>
      <span className="mis-halo" aria-hidden="true" />
      <span className="mis-personnage">
        <AvatarMisandro parle={parle} geste={gesteVu} />
      </span>
      <span className="mis-salut" aria-hidden="true">
        Bonjour !
      </span>
      <span className="mis-direct">
        <i aria-hidden="true" /> En ligne
      </span>
      {sousTitre && (
        <p className="mis-sous-titre" aria-live="polite">
          {sousTitre}
        </p>
      )}
      {progression > 0 && (
        <span className="mis-progression" aria-hidden="true">
          <i style={{ width: `${Math.round(progression * 100)}%` }} />
        </span>
      )}
      {children}
    </div>
  );
}

export function IconeSon({ actif }: { actif: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      {actif ? (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M19 5a10 10 0 0 1 0 14" />
        </>
      ) : (
        <path d="m22 9-6 6M16 9l6 6" />
      )}
    </svg>
  );
}
