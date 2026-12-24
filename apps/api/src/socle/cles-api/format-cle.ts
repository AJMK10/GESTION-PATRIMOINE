import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { crc32 } from 'node:zlib';

/**
 * Format des clés d'accès à l'API (matrice n° 48) :
 *
 *     sigp_<identifiant : 12 car. a-z0-9>_<secret : 40 car. base62><contrôle : 6 car. base62>
 *
 * - le préfixe « sigp_ » permet aux outils de détection de secrets (GitHub, GitLab…) de
 *   reconnaître une clé SIGP oubliée dans un dépôt de code ;
 * - l'identifiant est public : il retrouve la clé en base sans rien révéler du secret ;
 * - le secret porte environ 238 bits d'aléa tirés par le générateur cryptographique du système ;
 * - les 6 derniers caractères (CRC32 du reste) écartent une clé tronquée ou mal recopiée sans
 *   interroger la base.
 *
 * Seule l'empreinte SHA-256 de la clé complète est conservée. Avec autant d'aléa, un hachage
 * lent (bcrypt, argon2) n'apporte rien et coûterait à chaque appel.
 */
export const PREFIXE_CLE = 'sigp_';

const ALPHABET_IDENTIFIANT = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ALPHABET_SECRET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const LONGUEUR_IDENTIFIANT = 12;
const LONGUEUR_SECRET = 40;
const LONGUEUR_CONTROLE = 6;

function forme(prefixeType: string): RegExp {
  return new RegExp(
    `^${prefixeType}([a-z0-9]{${LONGUEUR_IDENTIFIANT}})_([0-9A-Za-z]{${LONGUEUR_SECRET}})([0-9A-Za-z]{${LONGUEUR_CONTROLE}})$`,
  );
}
const FORME_CLE = forme(PREFIXE_CLE);

function tirer(alphabet: string, longueur: number): string {
  let texte = '';
  for (let i = 0; i < longueur; i += 1) texte += alphabet[randomInt(alphabet.length)];
  return texte;
}

function controle(corps: string): string {
  let reste = crc32(corps);
  let texte = '';
  for (let i = 0; i < LONGUEUR_CONTROLE; i += 1) {
    texte = ALPHABET_SECRET[reste % 62] + texte;
    reste = Math.floor(reste / 62);
  }
  return texte;
}

/** Ajoute les caractères de contrôle à un corps « sigp_<identifiant>_<secret> ». */
export function completerCle(corps: string): string {
  return corps + controle(corps);
}

export interface CleGeneree {
  /** La clé complète : montrée une seule fois à sa création, jamais enregistrée. */
  cle: string;
  prefixe: string;
  empreinte: Buffer;
}

export function genererCle(): CleGeneree {
  return genererSecret(PREFIXE_CLE);
}

/** Identifiant public de la clé si elle est bien formée, sinon null (aucune requête en base). */
export function analyserCle(texte: string): { prefixe: string } | null {
  return analyserAvec(FORME_CLE, texte);
}

function analyserAvec(regle: RegExp, texte: string): { prefixe: string } | null {
  const trouve = regle.exec(texte);
  if (!trouve) return null;
  const corps = texte.slice(0, texte.length - LONGUEUR_CONTROLE);
  if (controle(corps) !== texte.slice(-LONGUEUR_CONTROLE)) return null;
  return { prefixe: trouve[1]! };
}

/**
 * Même format pour d'autres secrets SIGP, distingués par leur préfixe de type (ex. « sigpa_ »
 * pour la clé d'une machine suivie par l'agent) : ils ne sont jamais pris pour une clé d'API.
 */
export function genererSecret(prefixeType: string): CleGeneree {
  const prefixe = tirer(ALPHABET_IDENTIFIANT, LONGUEUR_IDENTIFIANT);
  const corps = `${prefixeType}${prefixe}_${tirer(ALPHABET_SECRET, LONGUEUR_SECRET)}`;
  const cle = completerCle(corps);
  return { cle, prefixe, empreinte: empreinteCle(cle) };
}

export function analyserSecret(prefixeType: string, texte: string): { prefixe: string } | null {
  return analyserAvec(forme(prefixeType), texte);
}

/** Une valeur d'en-tête Authorization qui présente une clé SIGP (et non un jeton de connexion). */
export function estPresentationDeCle(entete: string | undefined): entete is string {
  return typeof entete === 'string' && entete.startsWith(`Bearer ${PREFIXE_CLE}`);
}

export function empreinteCle(cle: string): Buffer {
  return createHash('sha256').update(cle, 'utf8').digest();
}

/** Comparaison en temps constant : la durée ne trahit pas le nombre d'octets justes. */
export function memeEmpreinte(attendue: Buffer, recue: Buffer): boolean {
  return attendue.length === recue.length && timingSafeEqual(attendue, recue);
}

/**
 * Adresse ou plage autorisée, ramenée à la notation CIDR (« 41.207.12.5 » → « 41.207.12.5/32 »).
 * null si le texte n'est pas une adresse IPv4 ou IPv6 valable.
 */
export function normaliserPlage(texte: string): string | null {
  const [adresse, masque, ...reste] = texte.trim().split('/');
  if (!adresse || reste.length > 0) return null;
  const famille = isIP(adresse);
  if (famille === 0) return null;
  const maximum = famille === 4 ? 32 : 128;
  if (masque === undefined) return `${adresse}/${maximum}`;
  if (!/^\d{1,3}$/.test(masque)) return null;
  const longueur = Number(masque);
  return longueur >= 0 && longueur <= maximum ? `${adresse}/${longueur}` : null;
}

/** L'adresse appartient-elle à l'une des plages ? Une liste vide n'impose aucune restriction. */
export function adresseAutorisee(adresse: string | null, plages: readonly string[]): boolean {
  if (plages.length === 0) return true;
  if (!adresse) return false;
  const familleAdresse = isIP(adresse);
  if (familleAdresse === 0) return false;
  const liste = new BlockList();
  for (const plage of plages) {
    const [reseau, masque] = plage.split('/');
    const famille = isIP(reseau ?? '');
    if (famille === 0 || masque === undefined) continue;
    liste.addSubnet(reseau!, Number(masque), famille === 4 ? 'ipv4' : 'ipv6');
  }
  return liste.check(adresse, familleAdresse === 4 ? 'ipv4' : 'ipv6');
}
