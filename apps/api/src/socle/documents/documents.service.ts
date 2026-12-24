import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Document, LienTelechargement, PageDocument } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { ecrireFichier, lireFichier } from '../stockage/stockage-fichiers.js';

const TTL_TELECHARGEMENT_SEC = 5 * 60;

function secretTelechargement(): string {
  return (
    process.env['SIGP_TELECHARGEMENT_SECRET'] ??
    process.env['OIDC_CLIENT_SECRET'] ??
    'sigp-dev-telechargement'
  );
}

function signerTelechargement(documentId: string, expireUnix: number): string {
  return createHmac('sha256', secretTelechargement())
    .update(`${documentId}.${expireUnix}`)
    .digest('base64url');
}

/** Vérifie exp + sig HMAC d’un lien `/fichier` (TTL réel). */
export function verifierSignatureTelechargement(
  documentId: string,
  exp: string | undefined,
  sig: string | undefined,
): void {
  if (!exp?.trim() || !sig?.trim()) {
    throw new ErreurMetier('ACCES_REFUSE', 'Lien de téléchargement incomplet (exp/sig).');
  }
  const expireUnix = Number(exp);
  if (!Number.isFinite(expireUnix) || expireUnix <= 0) {
    throw new ErreurMetier('ACCES_REFUSE', 'Lien de téléchargement invalide.');
  }
  if (expireUnix * 1000 < Date.now()) {
    throw new ErreurMetier('ACCES_REFUSE', 'Lien de téléchargement expiré.');
  }
  const attendu = signerTelechargement(documentId, expireUnix);
  const a = Buffer.from(attendu);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new ErreurMetier('ACCES_REFUSE', 'Signature de téléchargement invalide.');
  }
}

const MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'image/webp',
  'text/csv',
  'application/xml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MAX_OCTETS = 20 * 1024 * 1024;
const MAX_PHOTOS_BIEN = 10;

/** Contrôle magique minimal (anti spoofing MIME). */
function mimeCoherent(typeMime: string, buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (typeMime === 'application/pdf') return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  if (typeMime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (typeMime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (typeMime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (typeMime === 'image/tiff') {
    return (
      (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
    );
  }
  // CSV / XML / OOXML : pas de signature fiable courte — accepter si MIME déjà allowlisté.
  return (
    typeMime === 'text/csv' ||
    typeMime === 'application/xml' ||
    typeMime.startsWith('application/vnd.openxmlformats')
  );
}

export interface DepotDocumentCorps {
  objetType: string;
  objetId: string;
  typeDocument: string;
  titre?: string;
  fichier: Buffer;
  nomFichier: string;
  typeMime: string;
}

/** GED — dépôt et lecture (US-026). */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async listerParBien(
    entiteId: string,
    bienId: string,
    filtres: { page: number; taille: number; q?: string },
  ): Promise<PageDocument> {
    return this.lister(entiteId, {
      ...filtres,
      objetType: 'BIEN',
      objetId: bienId,
    });
  }

  async lister(
    entiteId: string,
    filtres: {
      page: number;
      taille: number;
      q?: string;
      objetType?: string;
      objetId?: string;
      type?: string;
      statut?: string;
    },
  ): Promise<PageDocument> {
    return this.base.avecEntites([entiteId], async (client) => {
      if (filtres.objetType === 'BIEN' && filtres.objetId) {
        await this.assurerBien(client, entiteId, filtres.objetId);
      }
      const clauses = [`d.entite_id = $1`, `d.supprime_le IS NULL`];
      const valeurs: unknown[] = [entiteId];
      if (filtres.objetType) {
        valeurs.push(filtres.objetType);
        clauses.push(`d.objet_type = $${valeurs.length}`);
      }
      if (filtres.objetId) {
        valeurs.push(filtres.objetId);
        clauses.push(`d.objet_id = $${valeurs.length}`);
      }
      if (filtres.type) {
        valeurs.push(filtres.type);
        clauses.push(
          `EXISTS (SELECT 1 FROM referentiel.valeur_referentiel vr
            WHERE vr.id = d.type_document_id AND vr.code = $${valeurs.length})`,
        );
      }
      if (filtres.statut === 'RETIRE') {
        clauses.push(`d.supprime_le IS NOT NULL`);
      }
      if (filtres.q?.trim()) {
        valeurs.push(filtres.q.trim());
        clauses.push(`d.recherche @@ plainto_tsquery('socle.francais_sans_accent', $${valeurs.length})`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM document.document d WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const ids = await client.query<{ id: string }>(
        `SELECT d.id FROM document.document d WHERE ${where}
         ORDER BY d.cree_le DESC
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: Document[] = [];
      for (const row of ids.rows) donnees.push(await this.vue(client, entiteId, row.id));
      return {
        donnees,
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Document> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async deposer(
    entiteId: string,
    utilisateurId: string,
    depot: DepotDocumentCorps,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ document: Document; rejouee: boolean }> {
    if (!MIMES.has(depot.typeMime)) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Type MIME non autorisé (RG-T11).');
    }
    if (depot.fichier.length === 0 || depot.fichier.length > MAX_OCTETS) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Fichier absent ou trop volumineux (max 20 Mo).');
    }
    if (!mimeCoherent(depot.typeMime, depot.fichier)) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Contenu incohérent avec le type MIME déclaré.');
    }
    if (!/^[A-Z0-9_]{1,60}$/.test(depot.typeDocument)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'typeDocument invalide.');
    }
    const objetsAutorises = new Set([
      'BIEN',
      'CONTRAT',
      'COMMANDE',
      'DOSSIER_SORTIE',
      'UTILISATEUR',
      'AGENT',
      'SIGNALEMENT',
      'PIECE_MOUVEMENT',
    ]);
    if (!objetsAutorises.has(depot.objetType)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Type d’objet document non autorisé.');
    }
    const empreinte = createHash('sha256').update(depot.fichier).digest('hex');
    const empreinteReq = createHash('sha256')
      .update(JSON.stringify({ ...depot, fichier: empreinte }))
      .digest('hex');

    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/documents',
        empreinteReq,
      );
      if (rejouee) return { document: rejouee as Document, rejouee: true };
      try {
        await this.assurerObjet(client, entiteId, depot.objetType, depot.objetId);
        if (depot.objetType === 'BIEN' && depot.typeDocument === 'PHOTO') {
          const nb = await client.query<{ n: string }>(
            `SELECT count(*)::text AS n
             FROM document.document d
             JOIN referentiel.valeur_referentiel vr ON vr.id = d.type_document_id
             WHERE d.entite_id = $1 AND d.objet_type = 'BIEN' AND d.objet_id = $2
               AND d.supprime_le IS NULL AND vr.code = 'PHOTO'`,
            [entiteId, depot.objetId],
          );
          if (Number(nb.rows[0]?.n ?? 0) >= MAX_PHOTOS_BIEN) {
            throw new ErreurMetier('REQUETE_INVALIDE', '10 photos au maximum par bien.');
          }
        }
        const doublon = await client.query(
          `SELECT d.id FROM document.document d
           JOIN document.version_document v ON v.document_id = d.id
           WHERE d.entite_id = $1 AND d.objet_type = $2 AND d.objet_id = $3
             AND d.supprime_le IS NULL AND v.empreinte_sha256 = $4
           LIMIT 1`,
          [entiteId, depot.objetType, depot.objetId, empreinte],
        );
        if (doublon.rows[0]) {
          throw new ErreurMetier('DOUBLON', 'Un fichier identique est déjà rattaché à cet objet.');
        }

        const typeId = await this.resoudreTypeDocument(client, depot.typeDocument, utilisateurId);
        const documentId = randomUUID();
        const cle = `documents/${entiteId}/${documentId}/v1`;
        await ecrireFichier(cle, depot.fichier, depot.typeMime);

        const titre = (depot.titre?.trim() || depot.nomFichier).slice(0, 200);
        await client.query(
          `INSERT INTO document.document
             (id, entite_id, titre, type_document_id, origine, objet_type, objet_id, confidentialite, cree_par, version)
           VALUES ($1,$2,$3,$4,'TELEVERSE',$5,$6,'INTERNE',$7,1)`,
          [documentId, entiteId, titre, typeId, depot.objetType, depot.objetId, utilisateurId],
        );
        // Dev / sans scanner : bypass interdit en production (NODE_ENV=production). version_document
        // est en insertion seule (RG-DATA-01) : le statut « SAIN » est posé dès l'insertion, jamais par UPDATE.
        const bypassAntivirus =
          process.env['SIGP_ANTIVIRUS_BYPASS'] === '1' && process.env['NODE_ENV'] !== 'production';
        await client.query(
          `INSERT INTO document.version_document
             (entite_id, document_id, numero_version, cle_stockage, nom_fichier, type_mime,
              taille_octets, empreinte_sha256, analyse_antivirus, cree_par)
           VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9)`,
          [
            entiteId,
            documentId,
            cle,
            depot.nomFichier.slice(0, 200) || 'fichier.bin',
            depot.typeMime,
            depot.fichier.length,
            empreinte,
            bypassAntivirus ? 'SAIN' : 'EN_ATTENTE',
            utilisateurId,
          ],
        );
        const document = await this.vue(client, entiteId, documentId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'document',
          documentId,
          document,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, document);
        return { document, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  /**
   * Photo prise sur le terrain (comptage d'inventaire). Son identifiant est choisi par le téléphone :
   * un nouvel envoi de la même photo rend le document déjà enregistré, sans doublon. Elle ne compte
   * pas dans la limite des 10 photos d'un bien : c'est une preuve datée, le terrain ne peut pas la
   * reprendre plus tard.
   */
  async enregistrerPhotoTerrain(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    photo: {
      id: string;
      objetType: string;
      objetId: string;
      titre: string;
      fichier: Buffer;
      typeMime: string;
    },
    contexte: ContexteTrace,
  ): Promise<{ document: Document; deja: boolean }> {
    const existant = await client.query(`SELECT 1 FROM document.document WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      photo.id,
    ]);
    if (existant.rows[0]) return { document: await this.vue(client, entiteId, photo.id), deja: true };
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.typeMime)) {
      throw new ErreurMetier('FICHIER_REFUSE', 'La photo doit être une image JPEG, PNG ou WebP.');
    }
    if (photo.fichier.length === 0 || photo.fichier.length > MAX_OCTETS) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Photo absente ou trop volumineuse (max 20 Mo).');
    }
    if (!mimeCoherent(photo.typeMime, photo.fichier)) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Le fichier envoyé n’est pas une image.');
    }
    const typeId = await this.resoudreTypeDocument(client, 'PHOTO', utilisateurId);
    const extension =
      photo.typeMime === 'image/png' ? 'png' : photo.typeMime === 'image/webp' ? 'webp' : 'jpg';
    const cle = `documents/${entiteId}/${photo.id}/v1`;
    await ecrireFichier(cle, photo.fichier, photo.typeMime);
    await client.query(
      `INSERT INTO document.document
         (id, entite_id, titre, type_document_id, origine, objet_type, objet_id, confidentialite,
          date_document, cree_par, version)
       VALUES ($1,$2,$3,$4,'PHOTO_TERRAIN',$5,$6,'INTERNE',current_date,$7,1)`,
      [photo.id, entiteId, photo.titre.slice(0, 200), typeId, photo.objetType, photo.objetId, utilisateurId],
    );
    const bypassAntivirus =
      process.env['SIGP_ANTIVIRUS_BYPASS'] === '1' && process.env['NODE_ENV'] !== 'production';
    await client.query(
      `INSERT INTO document.version_document
         (entite_id, document_id, numero_version, cle_stockage, nom_fichier, type_mime,
          taille_octets, empreinte_sha256, analyse_antivirus, cree_par)
       VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9)`,
      [
        entiteId,
        photo.id,
        cle,
        `photo-inventaire.${extension}`,
        photo.typeMime,
        photo.fichier.length,
        createHash('sha256').update(photo.fichier).digest('hex'),
        bypassAntivirus ? 'SAIN' : 'EN_ATTENTE',
        utilisateurId,
      ],
    );
    const document = await this.vue(client, entiteId, photo.id);
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'document',
      photo.id,
      document,
      contexte,
    );
    return { document, deja: false };
  }

  async lienTelechargement(entiteId: string, id: string): Promise<LienTelechargement> {
    await this.lire(entiteId, id);
    const expireUnix = Math.floor(Date.now() / 1000) + TTL_TELECHARGEMENT_SEC;
    const sig = signerTelechargement(id, expireUnix);
    return {
      url: `/api/v1/documents/${id}/fichier?exp=${expireUnix}&sig=${sig}`,
      expireLe: new Date(expireUnix * 1000).toISOString(),
    };
  }

  async lireFichier(
    entiteId: string,
    id: string,
  ): Promise<{ buffer: Buffer; typeMime: string; nomFichier: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.vue(client, entiteId, id);
      const v = await client.query<{
        cle_stockage: string;
        type_mime: string;
        nom_fichier: string;
        analyse_antivirus: string;
      }>(
        `SELECT cle_stockage, type_mime, nom_fichier, analyse_antivirus FROM document.version_document
         WHERE document_id = $1 ORDER BY numero_version DESC LIMIT 1`,
        [id],
      );
      if (!v.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Contenu introuvable.');
      const analyse = v.rows[0]!.analyse_antivirus;
      // Sans scanner déployé (SIGP_ANTIVIRUS_ACTIF absent), personne ne fera passer un fichier
      // « EN_ATTENTE » à « SAIN » : on ne le bloque donc pas (le dépôt a déjà filtré type et
      // signature du fichier). Un fichier déclaré infecté ou en erreur reste toujours bloqué.
      const scannerActif = process.env['SIGP_ANTIVIRUS_ACTIF'] === '1';
      if (analyse === 'INFECTE' || analyse === 'ERREUR' || (scannerActif && analyse !== 'SAIN')) {
        throw new ErreurMetier('ACCES_REFUSE', 'Téléchargement bloqué : analyse antivirus non validée.');
      }
      try {
        const buffer = await lireFichier(v.rows[0]!.cle_stockage);
        return {
          buffer,
          typeMime: v.rows[0]!.type_mime,
          nomFichier: v.rows[0]!.nom_fichier,
        };
      } catch {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fichier absent du stockage.');
      }
    });
  }

  private async resoudreTypeDocument(
    client: PoolClient,
    code: string,
    _utilisateurId: string,
  ): Promise<string> {
    const existant = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'TYPE_DOCUMENT' AND code = $1 AND actif
       ORDER BY entite_id NULLS FIRST LIMIT 1`,
      [code],
    );
    if (existant.rows[0]) return existant.rows[0]!.id;
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      `Type de document inconnu : ${code}. Créez-le via le référentiel admin.`,
    );
  }

  private async assurerObjet(
    client: PoolClient,
    entiteId: string,
    objetType: string,
    objetId: string,
  ): Promise<void> {
    const sqlParType: Record<string, string> = {
      BIEN: `SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
      CONTRAT: `SELECT 1 FROM referentiel.contrat WHERE entite_id = $1 AND id = $2`,
      COMMANDE: `SELECT 1 FROM acquisition.commande WHERE entite_id = $1 AND id = $2`,
      DOSSIER_SORTIE: `SELECT 1 FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2`,
      UTILISATEUR: `SELECT 1 FROM identite.utilisateur WHERE entite_rattachement_id = $1 AND id = $2`,
      AGENT: `SELECT 1 FROM referentiel.agent WHERE entite_id = $1 AND id = $2`,
      SIGNALEMENT: `SELECT 1 FROM maintenance.signalement_agent WHERE entite_id = $1 AND id = $2`,
      PIECE_MOUVEMENT: `SELECT 1 FROM mouvement.piece_mouvement WHERE entite_id = $1 AND id = $2`,
    };
    const sql = sqlParType[objetType];
    if (!sql) throw new ErreurMetier('REQUETE_INVALIDE', 'Type d’objet document non autorisé.');
    const r = await client.query(sql, [entiteId, objetId]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Objet cible introuvable.');
  }

  private async assurerBien(client: PoolClient, entiteId: string, bienId: string): Promise<void> {
    await this.assurerObjet(client, entiteId, 'BIEN', bienId);
  }

  /**
   * Retire un document (ex. une photo de bien) : il disparaît des listes, le fichier n'est pas effacé
   * et le journal garde la trace. Une pièce justificative verrouillée ne se retire jamais (RG-T04).
   */
  async retirer(entiteId: string, id: string, utilisateurId: string, contexte: ContexteTrace): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ verrouille: boolean; supprime_le: Date | null }>(
        `SELECT verrouille, supprime_le FROM document.document WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const ligne = r.rows[0];
      if (!ligne || ligne.supprime_le)
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Document introuvable.');
      if (ligne.verrouille) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Ce document justifie une opération validée : il ne peut pas être supprimé.',
          { regle: 'RG-T04' },
        );
      }
      const avant = await this.vue(client, entiteId, id);
      await client.query(
        `UPDATE document.document
            SET supprime_le = now(), modifie_par = $3, modifie_le = now(), version = version + 1
          WHERE entite_id = $1 AND id = $2`,
        [entiteId, id, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'document',
        id,
        avant,
        { ...avant, statut: 'RETIRE' },
        contexte,
        'Document supprimé',
      );
    });
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<Document> {
    const r = await client.query<{
      id: string;
      entite_id: string;
      titre: string;
      objet_type: string | null;
      objet_id: string | null;
      type_code: string | null;
      verrouille: boolean;
      supprime_le: Date | null;
      version: number;
      cree_le: Date;
      cree_par: string;
      nom_fichier: string | null;
      type_mime: string | null;
      taille_octets: string | null;
      empreinte_sha256: string | null;
      numero_version: number | null;
    }>(
      `SELECT d.id, d.entite_id, d.titre, d.objet_type, d.objet_id, vr.code AS type_code,
              d.verrouille, d.supprime_le, d.version, d.cree_le, d.cree_par,
              v.nom_fichier, v.type_mime, v.taille_octets::text, v.empreinte_sha256, v.numero_version
       FROM document.document d
       LEFT JOIN referentiel.valeur_referentiel vr ON vr.id = d.type_document_id
       LEFT JOIN LATERAL (
         SELECT * FROM document.version_document vv
         WHERE vv.document_id = d.id ORDER BY vv.numero_version DESC LIMIT 1
       ) v ON true
       WHERE d.entite_id = $1 AND d.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Document introuvable.');
    const row = r.rows[0]!;
    if (!row.objet_type || !row.objet_id) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Document sans objet de rattachement.');
    }
    return {
      id: row.id,
      entiteId: row.entite_id,
      objetType: row.objet_type,
      objetId: row.objet_id,
      typeDocument: row.type_code ?? 'AUTRE',
      titre: row.titre,
      nomFichier: row.nom_fichier ?? 'fichier',
      typeMime: row.type_mime ?? 'application/octet-stream',
      taille: Number(row.taille_octets ?? 0),
      empreinteSha256: row.empreinte_sha256 ?? '',
      numeroVersion: row.numero_version ?? 1,
      verrouille: row.verrouille,
      statut: row.supprime_le ? 'RETIRE' : 'ACTIF',
      deposeParId: row.cree_par,
      deposeLe: row.cree_le.toISOString(),
      motifRetrait: null,
      version: row.version,
    };
  }

  private async debutIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    entiteId: string,
    route: string,
    empreinte: string,
  ): Promise<unknown | null> {
    const existante = await client.query<{
      empreinte_requete: string;
      statut: string;
      reponse: unknown;
    }>(
      `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle],
    );
    if (existante.rows[0]) {
      const ligne = existante.rows[0]!;
      if (ligne.empreinte_requete !== empreinte) {
        throw new ErreurMetier(
          'CLE_IDEMPOTENCE_REUTILISEE',
          'Cette clé d’idempotence a déjà servi pour une autre requête.',
        );
      }
      if (ligne.statut === 'EN_COURS') {
        throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'La requête idempotente est encore en cours.');
      }
      return ligne.reponse;
    }
    await client.query(
      `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
       VALUES ($1,$2,$3,'POST',$4,$5)`,
      [cle, utilisateurId, entiteId, route, empreinte],
    );
    return null;
  }

  private async terminerIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    codeHttp: number,
    reponse: unknown,
  ): Promise<void> {
    await client.query(
      `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }
}
