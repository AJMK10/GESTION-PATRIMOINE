import { ErreurMetier } from '@sigp/shared-kernel';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function versionLue(ifMatch: string | undefined): number {
  if (!ifMatch)
    throw new ErreurMetier('REQUETE_INVALIDE', 'L’en-tête If-Match (version lue) est obligatoire.');
  const texte = ifMatch.replaceAll('"', '').trim();
  if (!/^\d+$/.test(texte))
    throw new ErreurMetier('REQUETE_INVALIDE', 'If-Match doit contenir le numéro de version.');
  return Number(texte);
}

export function entierQuery(
  valeur: string,
  defaut: number,
  mini: number,
  maxi = Number.MAX_SAFE_INTEGER,
): number {
  const n = Number(valeur);
  if (!Number.isInteger(n) || n < mini || n > maxi) return defaut;
  return n;
}

export function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur);
}

export function texte(valeur: unknown, max: number, obligatoire: boolean): string {
  if (typeof valeur !== 'string' || (obligatoire && !valeur.trim())) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Champ texte obligatoire manquant.');
  }
  const t = valeur.trim();
  if (t.length > max) throw new ErreurMetier('REQUETE_INVALIDE', `Texte trop long (maximum ${max}).`);
  return t;
}

export function uuid(valeur: unknown, champ: string): string {
  if (typeof valeur !== 'string' || !UUID.test(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Identifiant « ${champ} » invalide.`);
  }
  return valeur;
}

export function dateIso(valeur: unknown): string {
  if (typeof valeur !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Date attendue au format AAAA-MM-JJ.');
  }
  return valeur;
}

export function motif(valeur: unknown): string {
  const t = texte(valeur, 500, true);
  if (t.length < 3)
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif doit contenir au moins 3 caractères.');
  return t;
}

export function nombre(valeur: unknown, champ: string, mini?: number, maxi?: number): number {
  if (typeof valeur !== 'number' || !Number.isFinite(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Nombre « ${champ} » invalide.`);
  }
  if (mini !== undefined && valeur < mini) {
    throw new ErreurMetier('REQUETE_INVALIDE', `La valeur de « ${champ} » est trop basse.`);
  }
  if (maxi !== undefined && valeur > maxi) {
    throw new ErreurMetier('REQUETE_INVALIDE', `La valeur de « ${champ} » est trop haute.`);
  }
  return valeur;
}

/** Montant OpenAPI (chaîne décimale). */
export function montant(valeur: unknown, champ = 'montant'): string {
  if (typeof valeur === 'number' && Number.isFinite(valeur)) {
    return montant(String(valeur), champ);
  }
  if (typeof valeur !== 'string' || !/^-?\d{1,16}(\.\d{1,2})?$/.test(valeur.trim())) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » invalide (montant décimal en chaîne).`);
  }
  return valeur.trim();
}

/** Quantité OpenAPI (chaîne décimale ≥ 0). */
export function quantite(valeur: unknown, champ = 'quantite', strictPositive = false): string {
  if (typeof valeur === 'number' && Number.isFinite(valeur)) {
    return quantite(String(valeur), champ, strictPositive);
  }
  if (typeof valeur !== 'string' || !/^\d{1,12}(\.\d{1,4})?$/.test(valeur.trim())) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » invalide (quantité décimale en chaîne).`);
  }
  const t = valeur.trim();
  if (strictPositive && Number(t) <= 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » doit être strictement positif.`);
  }
  return t;
}

/** Valeur parmi une liste fermée (enums métier). */
export function parmi<T extends string>(valeur: unknown, champ: string, autorises: readonly T[]): T {
  if (typeof valeur !== 'string' || !(autorises as readonly string[]).includes(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » invalide (attendu : ${autorises.join('|')}).`);
  }
  return valeur as T;
}

/**
 * Checklist JSON bornée (anti payload abusif) : max 50 items,
 * chaînes ou objets plats (≤ 10 clés, valeurs scalaires).
 */
export function checklistBornee(valeur: unknown, champ = 'checklist'): unknown[] {
  if (!Array.isArray(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » doit être un tableau.`);
  }
  if (valeur.length > 50) {
    throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ} » trop longue (max 50 éléments).`);
  }
  return valeur.map((item, index) => {
    if (typeof item === 'string') return texte(item, 200, true);
    if (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) return item;
    if (item === null) return null;
    if (!estObjet(item)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ}[${index}] » type non supporté.`);
    }
    const cles = Object.keys(item);
    if (cles.length > 10) {
      throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ}[${index}] » trop de clés.`);
    }
    const out: Record<string, unknown> = {};
    for (const cle of cles) {
      if (cle.length > 40) {
        throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ}[${index}] » clé trop longue.`);
      }
      const v = item[cle];
      if (typeof v === 'string') out[cle] = texte(v, 500, false);
      else if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || v === null) {
        out[cle] = v;
      } else {
        throw new ErreurMetier('REQUETE_INVALIDE', `« ${champ}[${index}].${cle} » type non supporté.`);
      }
    }
    return out;
  });
}
