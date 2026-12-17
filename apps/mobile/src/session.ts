/**
 * Session de l'application mobile : jeton d'accès court (10 min) et jeton de renouvellement.
 * Sans renouvellement, l'agent serait déconnecté en plein comptage.
 */
const CLE_JETON = 'sigp-mobile-jeton';
const CLE_RENOUVELLEMENT = 'sigp-mobile-renouvellement';
const URL_JETON = '/realms/sigp/protocol/openid-connect/token';
const CLIENT = 'sigp-test';

type ReponseJeton = {
  access_token?: string;
  refresh_token?: string;
  error_description?: string;
};

export const jetonCourant = (): string | null => localStorage.getItem(CLE_JETON);

export function oublierJetons(): void {
  localStorage.removeItem(CLE_JETON);
  localStorage.removeItem(CLE_RENOUVELLEMENT);
}

function retenir(data: ReponseJeton): void {
  if (data.access_token) localStorage.setItem(CLE_JETON, data.access_token);
  if (data.refresh_token) localStorage.setItem(CLE_RENOUVELLEMENT, data.refresh_token);
}

const demanderJeton = (champs: Record<string, string>) =>
  fetch(URL_JETON, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT, ...champs }),
  });

export class ErreurConnexion extends Error {
  constructor(
    message: string,
    /** Le refus peut venir d'un code à 6 chiffres manquant : le fournisseur ne le précise pas. */
    readonly codePossible: boolean,
  ) {
    super(message);
  }
}

/** Connexion par identifiant et mot de passe, avec le code à 6 chiffres si le compte en exige un. */
export async function ouvrirSession(identifiant: string, motDePasse: string, code: string): Promise<void> {
  const reponse = await demanderJeton({
    grant_type: 'password',
    username: identifiant,
    password: motDePasse,
    ...(code ? { totp: code } : {}),
  });
  const data = (await reponse.json().catch(() => ({}))) as ReponseJeton;
  if (reponse.ok && data.access_token) {
    retenir(data);
    return;
  }
  if (reponse.status >= 500) {
    throw new ErreurConnexion('Le service de connexion démarre. Réessayez dans une minute.', false);
  }
  if (/not fully set up/i.test(data.error_description ?? '')) {
    throw new ErreurConnexion(
      'Compte à finaliser : connectez-vous une première fois sur l’application web (e-mail à vérifier ou code à 6 chiffres à activer), puis revenez ici.',
      false,
    );
  }
  throw new ErreurConnexion(
    code
      ? 'Identifiant, mot de passe ou code incorrect.'
      : 'Identifiant ou mot de passe incorrect. Si votre compte utilise un code à 6 chiffres, saisissez-le aussi.',
    true,
  );
}

let enCours: Promise<boolean> | null = null;

/**
 * Un seul renouvellement à la fois : le jeton de renouvellement ne sert qu'une fois. Réseau coupé ou
 * service en panne : erreur, et non « faux », pour ne pas déconnecter l'agent sur le terrain.
 */
function renouveler(): Promise<boolean> {
  enCours ??= (async () => {
    const jeton = localStorage.getItem(CLE_RENOUVELLEMENT);
    if (!jeton) return false;
    const reponse = await demanderJeton({ grant_type: 'refresh_token', refresh_token: jeton });
    if (reponse.status >= 500) throw new Error('Service de connexion indisponible. Réessayez.');
    if (!reponse.ok) return false;
    retenir((await reponse.json()) as ReponseJeton);
    return true;
  })().finally(() => {
    enCours = null;
  });
  return enCours;
}

/** Appels API : pas de cookie du site web. Un jeton expiré est renouvelé, puis l'appel est rejoué. */
export async function fetchApi(url: string, init: RequestInit = {}): Promise<Response> {
  const reponse = await fetch(url, { ...init, credentials: 'omit' });
  const entetes = new Headers(init.headers);
  if (reponse.status !== 401 || !entetes.has('authorization')) return reponse;
  // Un autre appel a pu renouveler le jeton entre-temps.
  const actuel = `Bearer ${jetonCourant() ?? ''}`;
  if (entetes.get('authorization') === actuel && !(await renouveler())) return reponse;
  entetes.set('authorization', `Bearer ${jetonCourant() ?? ''}`);
  return fetch(url, { ...init, headers: entetes, credentials: 'omit' });
}
