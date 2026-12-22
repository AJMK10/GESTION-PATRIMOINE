import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';

import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Stockage des fichiers (documents, photos, PV signés).
 *
 * - Stockage externe compatible S3 (Cloudflare R2, Amazon S3, Scaleway…) dès que STOCKAGE_S3_BUCKET
 *   est réglé : les fichiers survivent aux redémarrages et redéploiements du serveur.
 * - Sinon, disque local (développement) : SIGP_STOCKAGE_LOCAL ou « .data/stockage ».
 *
 * En lecture, un fichier absent du stockage externe est cherché sur le disque local : les fichiers
 * déposés avant le passage au stockage externe restent lisibles tant que ce disque existe.
 */

export interface ReglagesS3 {
  bucket: string;
  endpoint?: string;
  region: string;
  cleAcces: string;
  cleSecrete: string;
}

export function reglagesS3(env: NodeJS.ProcessEnv = process.env): ReglagesS3 | null {
  const bucket = env['STOCKAGE_S3_BUCKET']?.trim();
  if (!bucket) return null;
  const cleAcces = env['STOCKAGE_S3_CLE_ACCES']?.trim();
  const cleSecrete = env['STOCKAGE_S3_CLE_SECRETE']?.trim();
  if (!cleAcces || !cleSecrete) {
    throw new Error('Stockage externe : STOCKAGE_S3_CLE_ACCES et STOCKAGE_S3_CLE_SECRETE sont obligatoires.');
  }
  const endpoint = env['STOCKAGE_S3_ENDPOINT']?.trim();
  return {
    bucket,
    ...(endpoint ? { endpoint } : {}),
    // Cloudflare R2 attend la région « auto ».
    region: env['STOCKAGE_S3_REGION']?.trim() || 'auto',
    cleAcces,
    cleSecrete,
  };
}

export function repertoireLocal(): string {
  return process.env['SIGP_STOCKAGE_LOCAL'] ?? join(process.cwd(), '.data', 'stockage');
}

/** Une clé de stockage est un chemin relatif simple : jamais « .. », jamais absolu. */
export function cleValide(cle: string): boolean {
  if (!cle || cle.length > 512 || cle.startsWith('/') || cle.includes('\\')) return false;
  return cle.split('/').every((morceau) => morceau !== '' && morceau !== '.' && morceau !== '..');
}

function cheminLocal(cle: string): string {
  const racine = normalize(repertoireLocal());
  const chemin = normalize(join(racine, cle));
  if (!chemin.startsWith(racine + sep)) throw new Error('Clé de stockage invalide.');
  return chemin;
}

let client: S3Client | null = null;
let reglagesClient: ReglagesS3 | null = null;

function s3(): { client: S3Client; reglages: ReglagesS3 } | null {
  const reglages = reglagesS3();
  if (!reglages) return null;
  if (
    !client ||
    reglagesClient?.bucket !== reglages.bucket ||
    reglagesClient.endpoint !== reglages.endpoint
  ) {
    client = new S3Client({
      region: reglages.region,
      ...(reglages.endpoint ? { endpoint: reglages.endpoint } : {}),
      credentials: { accessKeyId: reglages.cleAcces, secretAccessKey: reglages.cleSecrete },
      // R2 et la plupart des services compatibles n'acceptent que l'adressage par chemin.
      forcePathStyle: Boolean(reglages.endpoint),
    });
    reglagesClient = reglages;
  }
  return { client, reglages };
}

export function stockageExterneActif(): boolean {
  return reglagesS3() !== null;
}

export async function ecrireFichier(cle: string, contenu: Buffer, typeMime?: string): Promise<void> {
  if (!cleValide(cle)) throw new Error('Clé de stockage invalide.');
  const externe = s3();
  if (externe) {
    await externe.client.send(
      new PutObjectCommand({
        Bucket: externe.reglages.bucket,
        Key: cle,
        Body: contenu,
        ...(typeMime ? { ContentType: typeMime } : {}),
      }),
    );
    return;
  }
  const chemin = cheminLocal(cle);
  await mkdir(dirname(chemin), { recursive: true });
  await writeFile(chemin, contenu);
}

/** Contenu du fichier ; lève une erreur s'il n'existe nulle part. */
export async function lireFichier(cle: string): Promise<Buffer> {
  if (!cleValide(cle)) throw new Error('Clé de stockage invalide.');
  const externe = s3();
  if (externe) {
    try {
      const r = await externe.client.send(
        new GetObjectCommand({ Bucket: externe.reglages.bucket, Key: cle }),
      );
      if (r.Body) return Buffer.from(await r.Body.transformToByteArray());
    } catch (erreur) {
      if (!(erreur instanceof NoSuchKey) && (erreur as { name?: string }).name !== 'NoSuchKey') throw erreur;
    }
  }
  return readFile(cheminLocal(cle));
}
