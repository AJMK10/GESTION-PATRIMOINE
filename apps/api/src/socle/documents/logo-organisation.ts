/**
 * Logo de l'organisation (Paramètres) : déposé par un administrateur, imprimé en tête des
 * documents (liste des biens, procès-verbaux, bons, attestations, états PDF, étiquettes).
 * Stocké comme un document (referentiel.entite.logo_document_id), jamais rattaché à un bien.
 */
import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { ecrireFichier, lireFichier } from '../stockage/stockage-fichiers.js';

/** 600 Ko : un logo net à l'impression, sans alourdir chaque document. */
export const TAILLE_MAX_LOGO = 600 * 1024;

export interface LogoOrganisation {
  octets: Buffer;
  typeMime: 'image/png' | 'image/jpeg';
}

/** Type réel de l'image d'après ses premiers octets (jamais d'après ce que dit le navigateur). */
export function typeImageLogo(octets: Buffer): LogoOrganisation['typeMime'] | null {
  if (octets.length > 8 && octets[0] === 0x89 && octets.subarray(1, 4).toString('ascii') === 'PNG') {
    return 'image/png';
  }
  if (octets.length > 3 && octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

/** Image « data: » prête à placer dans un document HTML imprimable. */
export function logoEnDataUrl(logo: LogoOrganisation | null): string | null {
  return logo ? `data:${logo.typeMime};base64,${logo.octets.toString('base64')}` : null;
}

/**
 * Logo de l'entité, lu dans la transaction de l'appelant ; null s'il n'y en a pas, si le fichier
 * manque ou si l'antivirus ne l'a pas validé. Ne bloque jamais l'impression d'un document.
 */
export async function lireLogoEntite(client: PoolClient, entiteId: string): Promise<LogoOrganisation | null> {
  const r = await client.query<{ cle_stockage: string; analyse_antivirus: string }>(
    `SELECT v.cle_stockage, v.analyse_antivirus
     FROM referentiel.entite e
     JOIN document.document d ON d.id = e.logo_document_id AND d.supprime_le IS NULL
     JOIN LATERAL (SELECT cle_stockage, analyse_antivirus FROM document.version_document
                   WHERE document_id = d.id ORDER BY numero_version DESC LIMIT 1) v ON true
     WHERE e.id = $1`,
    [entiteId],
  );
  const ligne = r.rows[0];
  if (!ligne) return null;
  const scannerActif = process.env['SIGP_ANTIVIRUS_ACTIF'] === '1';
  const analyse = ligne.analyse_antivirus;
  if (analyse === 'INFECTE' || analyse === 'ERREUR' || (scannerActif && analyse !== 'SAIN')) return null;
  try {
    const octets = await lireFichier(ligne.cle_stockage);
    const typeMime = typeImageLogo(octets);
    return typeMime ? { octets, typeMime } : null;
  } catch {
    return null;
  }
}

@Injectable()
export class LogoOrganisationService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lire(entiteId: string): Promise<{ image: string | null }> {
    return this.base.avecEntites([entiteId], async (client) => ({
      image: logoEnDataUrl(await lireLogoEntite(client, entiteId)),
    }));
  }

  /** Enregistre le logo envoyé sous forme « data:image/png;base64,… » (PNG ou JPEG). */
  async enregistrer(
    entiteId: string,
    utilisateurId: string,
    image: string,
    contexte: ContexteTrace,
  ): Promise<{ image: string | null }> {
    const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(image.trim());
    if (!m) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Choisissez une image PNG ou JPEG pour le logo.');
    }
    const octets = Buffer.from(m[2]!.replace(/\s+/g, ''), 'base64');
    if (octets.length === 0 || octets.length > TAILLE_MAX_LOGO) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Logo trop lourd : 600 Ko au maximum.');
    }
    const typeMime = typeImageLogo(octets);
    if (!typeMime) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Le fichier n’est pas une image PNG ou JPEG valide.');
    }

    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ logo_document_id: string | null }>(
        `SELECT logo_document_id FROM referentiel.entite WHERE id = $1 FOR UPDATE`,
        [entiteId],
      );
      if (!avant.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Organisation introuvable.');
      const typeId = (
        await client.query<{ id: string }>(
          `SELECT id FROM referentiel.valeur_referentiel
           WHERE type_referentiel = 'TYPE_DOCUMENT' AND code = 'AUTRE' AND actif
           ORDER BY entite_id NULLS FIRST LIMIT 1`,
        )
      ).rows[0]?.id;

      const documentId = randomUUID();
      const cle = `documents/${entiteId}/${documentId}/v1`;
      await ecrireFichier(cle, octets, typeMime);
      await client.query(
        `INSERT INTO document.document
           (id, entite_id, titre, type_document_id, origine, objet_type, objet_id, confidentialite, cree_par, version)
         VALUES ($1, $2, 'Logo de l’organisation', $3, 'TELEVERSE', NULL, NULL, 'INTERNE', $4, 1)`,
        [documentId, entiteId, typeId ?? null, utilisateurId],
      );
      // Même règle que les autres dépôts : « SAIN » d'office seulement en développement sans scanner.
      const bypassAntivirus =
        process.env['SIGP_ANTIVIRUS_BYPASS'] === '1' && process.env['NODE_ENV'] !== 'production';
      await client.query(
        `INSERT INTO document.version_document
           (entite_id, document_id, numero_version, cle_stockage, nom_fichier, type_mime,
            taille_octets, empreinte_sha256, analyse_antivirus, cree_par)
         VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9)`,
        [
          entiteId,
          documentId,
          cle,
          typeMime === 'image/png' ? 'logo.png' : 'logo.jpg',
          typeMime,
          octets.length,
          createHash('sha256').update(octets).digest('hex'),
          bypassAntivirus ? 'SAIN' : 'EN_ATTENTE',
          utilisateurId,
        ],
      );
      await this.remplacer(
        client,
        entiteId,
        utilisateurId,
        avant.rows[0].logo_document_id,
        documentId,
        contexte,
      );
      return { image: logoEnDataUrl({ octets, typeMime }) };
    });
  }

  async retirer(entiteId: string, utilisateurId: string, contexte: ContexteTrace): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ logo_document_id: string | null }>(
        `SELECT logo_document_id FROM referentiel.entite WHERE id = $1 FOR UPDATE`,
        [entiteId],
      );
      const ancien = avant.rows[0]?.logo_document_id ?? null;
      if (!ancien) return;
      await this.remplacer(client, entiteId, utilisateurId, ancien, null, contexte);
    });
  }

  /** Pose le nouveau logo (ou aucun), met l'ancien à la corbeille et le trace au journal. */
  private async remplacer(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    ancien: string | null,
    nouveau: string | null,
    contexte: ContexteTrace,
  ): Promise<void> {
    await client.query(
      `UPDATE referentiel.entite
       SET logo_document_id = $2, modifie_le = now(), modifie_par = $3, version = version + 1
       WHERE id = $1`,
      [entiteId, nouveau, utilisateurId],
    );
    if (ancien) {
      await client.query(
        `UPDATE document.document
            SET supprime_le = now(), modifie_par = $3, modifie_le = now(), version = version + 1
          WHERE id = $1 AND entite_id = $2 AND supprime_le IS NULL`,
        [ancien, entiteId, utilisateurId],
      );
    }
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'entite',
      entiteId,
      { logoDocumentId: ancien },
      { logoDocumentId: nouveau },
      contexte,
      nouveau ? 'Logo de l’organisation changé' : 'Logo de l’organisation retiré',
    );
  }
}
