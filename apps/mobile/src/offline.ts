const DB = 'sigp-mobile';
const VERSION = 2;

export type BienOffline = {
  bienId: string;
  codeBien: string;
  libelle: string;
  identifiantEtiquette?: string;
  localisationId?: string | null;
  zoneId?: string;
  statut?: string;
};

export type ConstatLocal = {
  id: string;
  zoneId: string;
  localisationId: string;
  bienId?: string;
  identifiantEtiquetteScanne?: string;
  observation?: string;
  /** État physique noté au comptage (code ETAT_PHYSIQUE : NEUF, BON, MOYEN, MAUVAIS, HORS_SERVICE). */
  etatPhysique?: string;
  horodatage: string;
  numeroComptage: number;
  /** Position GPS du téléphone au moment du scan (absente si refusée ou introuvable). */
  latitude?: number;
  longitude?: number;
  precisionMetres?: number;
  /** Photo prise pendant le comptage : identifiant choisi ici, annoncé dans le constat. */
  photoId?: string;
  /** Photo à envoyer (JPEG 1600 px) ; effacée une fois envoyée, pour garder de la place. */
  photoDataUrl?: string;
  /** Petite image gardée pour l'aperçu. */
  photoMiniature?: string;
  /** ENVOYEE : reçue par le serveur ; REFUSEE : le serveur ne la prendra jamais (ex. constat refusé). */
  photoEtat?: 'ENVOYEE' | 'REFUSEE';
  sync: 'pending' | 'sent' | 'failed';
  essaisSync?: number;
  dernierErreur?: string;
};

export type PaquetLocal = {
  zoneId: string;
  campagneId: string;
  versionPaquet: number;
  expireLe: string;
  biens: BienOffline[];
  entiteId: string;
  telechargeLe?: string;
};

function ouvrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('paquet')) db.createObjectStore('paquet');
      if (!db.objectStoreNames.contains('constats')) db.createObjectStore('constats', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function sauverPaquet(paquet: PaquetLocal): Promise<void> {
  const db = await ouvrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('paquet', 'readwrite');
    tx.objectStore('paquet').put({ ...paquet, telechargeLe: new Date().toISOString() }, 'courant');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function lirePaquet(): Promise<PaquetLocal | null> {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('paquet', 'readonly');
    const req = tx.objectStore('paquet').get('courant');
    req.onsuccess = () => resolve((req.result as PaquetLocal | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

/** True si le paquet expire dans moins de `jours` (défaut 5 jours CDC ENF-MOB-01). */
export function paquetExpireBientot(paquet: PaquetLocal, jours = 5): boolean {
  const exp = Date.parse(paquet.expireLe);
  if (Number.isNaN(exp)) return true;
  return exp - Date.now() < jours * 24 * 3600 * 1000;
}

export function paquetExpire(paquet: PaquetLocal): boolean {
  const exp = Date.parse(paquet.expireLe);
  if (Number.isNaN(exp)) return true;
  return exp < Date.now();
}

export async function ajouterConstat(c: ConstatLocal): Promise<void> {
  const db = await ouvrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('constats', 'readwrite');
    tx.objectStore('constats').put({ ...c, essaisSync: c.essaisSync ?? 0 });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listerConstats(filtre?: {
  sync?: ConstatLocal['sync'] | ConstatLocal['sync'][];
}): Promise<ConstatLocal[]> {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('constats', 'readonly');
    const req = tx.objectStore('constats').getAll();
    req.onsuccess = () => {
      let rows = (req.result as ConstatLocal[]) ?? [];
      if (filtre?.sync) {
        const wanted = Array.isArray(filtre.sync) ? filtre.sync : [filtre.sync];
        rows = rows.filter((r) => wanted.includes(r.sync));
      }
      resolve(rows.sort((a, b) => a.horodatage.localeCompare(b.horodatage)));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function compterEnAttente(): Promise<number> {
  const rows = await listerConstats({ sync: ['pending', 'failed'] });
  return rows.length;
}

export async function marquerEnvoyes(ids: string[]): Promise<void> {
  const db = await ouvrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('constats', 'readwrite');
    const store = tx.objectStore('constats');
    for (const id of ids) {
      const get = store.get(id);
      get.onsuccess = () => {
        const row = get.result as ConstatLocal | undefined;
        if (row) store.put({ ...row, sync: 'sent', dernierErreur: undefined });
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function modifierConstat(id: string, changer: (c: ConstatLocal) => ConstatLocal): Promise<void> {
  const db = await ouvrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('constats', 'readwrite');
    const store = tx.objectStore('constats');
    const get = store.get(id);
    get.onsuccess = () => {
      const row = get.result as ConstatLocal | undefined;
      if (row) store.put(changer(row));
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Joint (ou remplace) la photo d'un constat pas encore envoyé. */
export async function joindrePhoto(id: string, photo: { photo: string; miniature: string }): Promise<void> {
  await modifierConstat(id, (c) =>
    c.sync === 'sent'
      ? c
      : {
          ...c,
          photoId: crypto.randomUUID(),
          photoDataUrl: photo.photo,
          photoMiniature: photo.miniature,
          photoEtat: undefined,
        },
  );
}

/** Change l'état noté d'un constat pas encore envoyé. */
export async function noterEtat(id: string, etatPhysique: string): Promise<void> {
  await modifierConstat(id, (c) => (c.sync === 'sent' ? c : { ...c, etatPhysique }));
}

/** Retire la photo d'un constat pas encore envoyé. */
export async function retirerPhoto(id: string): Promise<void> {
  await modifierConstat(id, (c) => {
    if (c.sync === 'sent') return c;
    const { photoId: _i, photoDataUrl: _d, photoMiniature: _m, photoEtat: _e, ...reste } = c;
    return reste;
  });
}

/** Photo reçue par le serveur (ou refusée pour de bon) : on ne garde que la miniature. */
export async function marquerPhoto(id: string, etat: 'ENVOYEE' | 'REFUSEE'): Promise<void> {
  await modifierConstat(id, (c) => {
    const { photoDataUrl: _d, ...reste } = c;
    return { ...reste, photoEtat: etat };
  });
}

/** Constat déjà envoyé dont la photo reste à envoyer. */
export function photoAEnvoyer(c: ConstatLocal): boolean {
  return c.sync === 'sent' && Boolean(c.photoId && c.photoDataUrl) && !c.photoEtat;
}

export async function marquerEchec(ids: string[], erreur: string): Promise<void> {
  const db = await ouvrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('constats', 'readwrite');
    const store = tx.objectStore('constats');
    for (const id of ids) {
      const get = store.get(id);
      get.onsuccess = () => {
        const row = get.result as ConstatLocal | undefined;
        if (row) {
          store.put({
            ...row,
            sync: 'failed',
            essaisSync: (row.essaisSync ?? 0) + 1,
            dernierErreur: erreur.slice(0, 300),
          });
        }
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function chercherBien(biens: BienOffline[], scan: string): BienOffline | undefined {
  const s = scan.trim().toLowerCase();
  return biens.find(
    (b) =>
      b.codeBien.toLowerCase() === s ||
      (b.identifiantEtiquette && b.identifiantEtiquette.toLowerCase() === s) ||
      b.bienId.toLowerCase() === s,
  );
}
