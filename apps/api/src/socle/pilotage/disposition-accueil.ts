import { ErreurMetier } from '@sigp/shared-kernel';

/** Taille d'un bloc de l'accueil : une, deux ou trois colonnes sur grand écran. */
export type TailleBloc = 'petit' | 'moyen' | 'large';

export interface BlocAccueil {
  id: string;
  taille: TailleBloc;
  masque: boolean;
}

/** Disposition choisie par une personne : ordre, taille et visibilité des blocs, chiffres du haut. */
export interface DispositionAccueil {
  blocs: BlocAccueil[];
  /** Codes des chiffres affichés en haut, dans l'ordre ; null = choix par défaut selon le profil. */
  chiffres: string[] | null;
}

const ID_BLOC = /^[a-z][a-z-]{0,39}$/;
const CODE_CHIFFRE = /^[A-Z][A-Z0-9_]{0,59}$/;
const TAILLES: readonly TailleBloc[] = ['petit', 'moyen', 'large'];

function estObjet(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Vérifie et nettoie une disposition reçue (forme stricte, sans doublons, tailles bornées). */
export function lireDisposition(corps: unknown): DispositionAccueil {
  const invalide = (detail: string) =>
    new ErreurMetier('REQUETE_INVALIDE', `Disposition de l’accueil invalide : ${detail}.`);
  if (!estObjet(corps) || !Array.isArray(corps['blocs'])) throw invalide('blocs attendus');
  if (corps['blocs'].length > 40) throw invalide('trop de blocs');
  const vus = new Set<string>();
  const blocs = corps['blocs'].map((b): BlocAccueil => {
    if (!estObjet(b) || typeof b['id'] !== 'string' || !ID_BLOC.test(b['id'])) throw invalide('bloc');
    if (vus.has(b['id'])) throw invalide('bloc en double');
    vus.add(b['id']);
    const taille = TAILLES.includes(b['taille'] as TailleBloc) ? (b['taille'] as TailleBloc) : 'moyen';
    return { id: b['id'], taille, masque: b['masque'] === true };
  });
  let chiffres: string[] | null = null;
  if (corps['chiffres'] != null) {
    if (!Array.isArray(corps['chiffres']) || corps['chiffres'].length > 12) throw invalide('chiffres');
    chiffres = [];
    for (const c of corps['chiffres']) {
      if (typeof c !== 'string' || !CODE_CHIFFRE.test(c)) throw invalide('chiffre');
      if (!chiffres.includes(c)) chiffres.push(c);
    }
  }
  return { blocs, chiffres };
}
