import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { cleValide, ecrireFichier, lireFichier, reglagesS3 } from './stockage-fichiers.js';

describe('stockage des fichiers', () => {
  it('refuse les clés qui sortent du dossier', () => {
    expect(cleValide('documents/e1/d1/v1')).toBe(true);
    for (const cle of ['', '/etc/passwd', '../x', 'a/../../b', 'a//b', 'a\\b', './a']) {
      expect(cleValide(cle)).toBe(false);
    }
  });

  it('active le stockage externe seulement quand il est réglé', () => {
    expect(reglagesS3({})).toBeNull();
    expect(
      reglagesS3({
        STOCKAGE_S3_BUCKET: 'sigp',
        STOCKAGE_S3_ENDPOINT: 'https://compte.r2.cloudflarestorage.com',
        STOCKAGE_S3_CLE_ACCES: 'a',
        STOCKAGE_S3_CLE_SECRETE: 'b',
      }),
    ).toEqual({
      bucket: 'sigp',
      endpoint: 'https://compte.r2.cloudflarestorage.com',
      region: 'auto',
      cleAcces: 'a',
      cleSecrete: 'b',
    });
    expect(() => reglagesS3({ STOCKAGE_S3_BUCKET: 'sigp' })).toThrow(/obligatoires/);
  });

  describe('sur le disque local', () => {
    let dossier: string;
    const avant = { ...process.env };
    beforeEach(async () => {
      dossier = await mkdtemp(join(tmpdir(), 'sigp-stockage-'));
      process.env['SIGP_STOCKAGE_LOCAL'] = dossier;
      delete process.env['STOCKAGE_S3_BUCKET'];
    });
    afterEach(async () => {
      process.env = { ...avant };
      await rm(dossier, { recursive: true, force: true });
    });

    it('écrit puis relit un fichier', async () => {
      await ecrireFichier('documents/e1/d1/v1', Buffer.from('bonjour'));
      expect((await lireFichier('documents/e1/d1/v1')).toString()).toBe('bonjour');
      await expect(lireFichier('documents/e1/absent')).rejects.toThrow();
      await expect(ecrireFichier('../hors', Buffer.from('x'))).rejects.toThrow(/invalide/);
    });
  });
});
