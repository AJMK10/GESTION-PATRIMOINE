import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { lireFichier } from '../socle/stockage/stockage-fichiers.js';
import {
  type Donnees,
  echapperHtml,
  empreinteContenu,
  envelopper,
  rendreGabarit,
} from '../socle/documents/gabarits.js';
import { lireLogoEntite, logoEnDataUrl } from '../socle/documents/logo-organisation.js';
import { ModelesDocumentsService } from '../socle/documents/modeles-documents.service.js';
import { LIBELLES_TYPES, type TypeDocument } from '../socle/documents/types-documents.js';

export interface DocumentPiece {
  typeDocument: TypeDocument;
  titre: string;
  /** Modèle utilisé : « CODE vN » ou « CODE standard ». */
  modele: string;
  /** Empreinte SHA-256 du contenu à signer (sans bloc de signatures ni horodatage). */
  empreinte: string;
  signe: boolean;
  html: string;
}

/** Contenu figé au moment de la signature (preuve), pour réimprimer à l'identique. */
export interface ContenuSigne {
  gabarit: string;
  modele: string;
  donnees: Donnees;
}

interface PieceDocDb {
  type_piece: string;
  numero: string | null;
  date_effet: Date;
  type_affectation: string | null;
  type_transfert: string | null;
  motif: string | null;
  observations: string | null;
  date_retour_prevue: Date | null;
  date_expedition_prevue: Date | null;
  transporteur: string | null;
  reference_transport: string | null;
  valide_le: Date | null;
  signe_le: Date | null;
  mode_signature: string | null;
  e_code: string;
  e_raison_sociale: string;
  e_mentions: string | null;
  dest_entite: string | null;
  det_nom: string | null;
  det_matricule: string | null;
  det_fonction: string | null;
  res_nom: string | null;
  res_matricule: string | null;
  res_fonction: string | null;
  sig_nom: string | null;
  structure: string | null;
  localisation: string | null;
  site: string | null;
  initie_par_nom: string | null;
  valide_par_nom: string | null;
}

const LIBELLES_AFFECTATION: Record<string, string> = {
  INDIVIDUELLE: 'individuelle',
  COLLECTIVE: 'collective',
  POOL: 'en pool',
};
const LIBELLES_TRANSFERT: Record<string, string> = {
  CHANGEMENT_LOCAL: 'de changement de local',
  INTER_SERVICES: 'inter-services',
  INTER_SITES: 'inter-sites',
  INTER_ENTITES: 'inter-entités',
};
const LIBELLES_MODE: Record<string, string> = {
  SIMPLE_PORTAIL: 'signature électronique simple (portail)',
  PORTAIL: 'signature électronique simple (portail)',
  TABLETTE: 'signature à l’écran, sur place',
  PAPIER_SCANNE: 'signature manuscrite (papier numérisé)',
  AVANCEE: 'signature électronique avancée',
};
const LIBELLES_QUALITE: Record<string, string> = {
  DETENTEUR: 'détenteur',
  RESTITUANT: 'restituant',
  RECEPTIONNAIRE: 'réceptionnaire',
};

function jour(d: Date | null): string | null {
  if (!d) return null;
  return d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Abidjan' });
}
/** Colonne `date` (minuit local, analysée par node-pg) : jj/mm/aaaa sans décalage de fuseau. */
function dateSimple(d: Date | null): string | null {
  if (!d) return null;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}
function horodatage(d: Date): string {
  return d.toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan', dateStyle: 'short', timeStyle: 'short' });
}

function typeDocument(typePiece: string): TypeDocument {
  if (
    typePiece === 'PV_PRISE_EN_CHARGE' ||
    typePiece === 'PV_DECHARGE' ||
    typePiece === 'BORDEREAU_TRANSFERT'
  ) {
    return typePiece;
  }
  throw new ErreurMetier('TRANSITION_INTERDITE', 'Aucun document n’est produit pour ce type de pièce.');
}

/**
 * Documents des pièces de mouvement (WKF-04, WKF-03, MVT-01) : PV de prise en charge, PV de
 * décharge, bordereau de transfert, rendus avec le modèle en vigueur de l'organisation.
 */
@Injectable()
export class DocumentsMouvementService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(ModelesDocumentsService) private readonly modeles: ModelesDocumentsService,
  ) {}

  async document(entiteId: string, pieceId: string): Promise<DocumentPiece> {
    return this.base.avecEntites([entiteId], (client) => this.produire(client, entiteId, pieceId));
  }

  /** Contenu à signer (modèle en vigueur, données actuelles) et son empreinte. */
  async contenuASigner(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
  ): Promise<ContenuSigne & { empreinte: string }> {
    const { type, donnees } = await this.donnees(client, entiteId, pieceId);
    const { gabarit, reference } = await this.modeles.gabaritEnVigueur(client, entiteId, type);
    const empreinte = empreinteContenu(rendreGabarit(gabarit, { ...donnees, signatures: [] }));
    return { gabarit, modele: reference, donnees, empreinte };
  }

  async produire(client: PoolClient, entiteId: string, pieceId: string): Promise<DocumentPiece> {
    const { type, donnees, legacy } = await this.donnees(client, entiteId, pieceId);
    const signatures = await client.query<{
      qualite: string;
      mode_signature: string;
      signe_le: Date;
      empreinte_signee: string;
      preuve: { contenu?: ContenuSigne; signatureManuscrite?: string; photosRemise?: string[] } | null;
      nom: string | null;
    }>(
      `SELECT s.qualite, s.mode_signature, s.signe_le, s.empreinte_signee, s.preuve,
              nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), '') AS nom
       FROM document.signature s
       LEFT JOIN identite.utilisateur u ON u.id = s.signataire_utilisateur_id
       LEFT JOIN referentiel.agent a ON a.id = coalesce(s.signataire_agent_id, u.agent_id)
       WHERE s.entite_id = $1 AND s.objet_type = 'piece_mouvement' AND s.objet_id = $2
       ORDER BY s.signe_le`,
      [entiteId, pieceId],
    );
    const liste: Donnees[] = signatures.rows.map((s) => ({
      qualite: LIBELLES_QUALITE[s.qualite] ?? s.qualite.toLowerCase(),
      nom: s.nom ?? '—',
      date: horodatage(s.signe_le),
      mode: LIBELLES_MODE[s.mode_signature] ?? s.mode_signature,
    }));
    if (liste.length === 0 && legacy) liste.push(legacy);

    // Pièce signée : contenu figé à la signature (réimpression identique à ce qui a été signé).
    const fige = signatures.rows.find((s) => s.preuve?.contenu)?.preuve?.contenu;
    const source = fige ?? (await this.modeles.gabaritEnVigueur(client, entiteId, type));
    const gabarit = source.gabarit;
    const reference = 'modele' in source ? source.modele : source.reference;
    const base = fige ? fige.donnees : donnees;
    const contenu = rendreGabarit(gabarit, { ...base, signatures: [] });
    const empreinte = fige ? signatures.rows[0]!.empreinte_signee : empreinteContenu(contenu);
    const corps =
      (liste.length > 0 ? rendreGabarit(gabarit, { ...base, signatures: liste }) : contenu) +
      (await this.annexeRemise(client, entiteId, signatures.rows));
    const numero =
      typeof donnees['piece'] === 'object' ? String((donnees['piece'] as Donnees)['numero'] ?? '') : '';
    const titre = `${LIBELLES_TYPES[type]}${numero ? ` ${numero}` : ''}`;
    return {
      typeDocument: type,
      titre,
      modele: reference,
      empreinte,
      signe: liste.length > 0,
      html: envelopper({
        titre,
        corps,
        empreinte,
        modele: reference,
        genereLe: new Date(),
        logo: logoEnDataUrl(await lireLogoEntite(client, entiteId)),
      }),
    };
  }

  /**
   * Remise signée à l'écran : signature dessinée et photos du bien, ajoutées après le modèle (elles ne
   * font pas partie du contenu signé, dont l'empreinte reste celle du texte relu).
   */
  private async annexeRemise(
    client: PoolClient,
    entiteId: string,
    signatures: {
      preuve: { signatureManuscrite?: string; photosRemise?: string[] } | null;
      nom: string | null;
    }[],
  ): Promise<string> {
    const s = signatures.find((x) => x.preuve?.signatureManuscrite);
    if (!s?.preuve?.signatureManuscrite) return '';
    const image = s.preuve.signatureManuscrite;
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) return '';
    const photos: string[] = [];
    const ids = (s.preuve.photosRemise ?? []).slice(0, 3);
    if (ids.length > 0) {
      const v = await client.query<{ cle_stockage: string; type_mime: string }>(
        `SELECT DISTINCT ON (v.document_id) v.cle_stockage, v.type_mime
         FROM document.version_document v JOIN document.document d ON d.id = v.document_id
         WHERE d.entite_id = $1 AND d.id = ANY($2::uuid[]) AND d.supprime_le IS NULL
         ORDER BY v.document_id, v.numero_version DESC`,
        [entiteId, ids],
      );
      for (const r of v.rows) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(r.type_mime)) continue;
        try {
          const contenu = await lireFichier(r.cle_stockage);
          photos.push(`data:${r.type_mime};base64,${contenu.toString('base64')}`);
        } catch {
          // Fichier absent du stockage : le PV reste valable sans la photo.
        }
      }
    }
    const nom = echapperHtml(s.nom ?? 'le détenteur');
    return `<section class="remise-signee" style="margin-top:18px;page-break-inside:avoid">
<h3>Signature de ${nom}, recueillie à l’écran</h3>
<img src="${image}" alt="Signature" style="max-width:260px;max-height:110px;border-bottom:1px solid #999">
${
  photos.length > 0
    ? `<h3>État du bien à la remise</h3><div>${photos
        .map(
          (src) =>
            `<img src="${src}" alt="Photo du bien" style="width:31%;max-height:170px;object-fit:cover;margin:0 1% 6px 0;border:1px solid #ccc">`,
        )
        .join('')}</div>`
    : ''
}
</section>`;
  }

  private async donnees(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
  ): Promise<{ type: TypeDocument; donnees: Donnees; legacy: Donnees | null }> {
    const r = await client.query<PieceDocDb>(
      `SELECT p.type_piece, p.numero, p.date_effet, p.type_affectation, p.type_transfert,
              coalesce(p.motif, vm.libelle) AS motif, p.observations, p.date_retour_prevue,
              p.date_expedition_prevue, p.transporteur, p.reference_transport, p.valide_le,
              p.signe_le, p.mode_signature,
              e.code AS e_code, e.raison_sociale AS e_raison_sociale, e.mentions_legales AS e_mentions,
              ed.raison_sociale AS dest_entite,
              nullif(trim(coalesce(ad.prenoms, '') || ' ' || coalesce(ad.nom, '')), '') AS det_nom,
              ad.matricule AS det_matricule, ad.fonction AS det_fonction,
              nullif(trim(coalesce(ar.prenoms, '') || ' ' || coalesce(ar.nom, '')), '') AS res_nom,
              ar.matricule AS res_matricule, ar.fonction AS res_fonction,
              nullif(trim(coalesce(asg.prenoms, '') || ' ' || coalesce(asg.nom, '')), '') AS sig_nom,
              st.libelle AS structure, lo.libelle AS localisation, si.libelle AS site,
              nullif(trim(coalesce(ai.prenoms, '') || ' ' || coalesce(ai.nom, '')), '') AS initie_par_nom,
              nullif(trim(coalesce(av.prenoms, '') || ' ' || coalesce(av.nom, '')), '') AS valide_par_nom
       FROM mouvement.piece_mouvement p
       JOIN referentiel.entite e ON e.id = p.entite_id
       LEFT JOIN referentiel.entite ed ON ed.id = p.entite_destination_id
       LEFT JOIN referentiel.valeur_referentiel vm ON vm.id = p.motif_id
       LEFT JOIN referentiel.agent ad ON ad.id = p.detenteur_agent_id
       LEFT JOIN referentiel.agent ar ON ar.id = p.restituant_agent_id
       LEFT JOIN referentiel.agent asg ON asg.id = p.signataire_agent_id
       LEFT JOIN referentiel.structure st
         ON st.id = coalesce(p.structure_destination_id, p.detenteur_structure_id, p.restituant_structure_id)
       LEFT JOIN referentiel.localisation lo ON lo.id = p.localisation_destination_id
       LEFT JOIN referentiel.localisation si ON si.id = coalesce(p.site_destination_id, lo.site_id)
       LEFT JOIN identite.utilisateur ui ON ui.id = p.initie_par
       LEFT JOIN referentiel.agent ai ON ai.id = ui.agent_id
       LEFT JOIN identite.utilisateur uv ON uv.id = p.valide_par
       LEFT JOIN referentiel.agent av ON av.id = uv.agent_id
       WHERE p.entite_id = $1 AND p.id = $2`,
      [entiteId, pieceId],
    );
    const p = r.rows[0];
    if (!p) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Pièce de mouvement introuvable.');
    const type = typeDocument(p.type_piece);
    const lignes = await client.query<{
      rang: number;
      code_bien: string;
      libelle: string;
      categorie: string | null;
      numero_serie: string | null;
      etat: string | null;
      origine: string | null;
      constat: string | null;
    }>(
      `SELECT l.rang, b.code_bien, b.libelle, c.libelle AS categorie, b.numero_serie,
              coalesce(vl.libelle, vb.libelle) AS etat, lo.libelle AS origine,
              coalesce(l.constat_restitution, l.constat_reception, l.description_constat) AS constat
       FROM mouvement.ligne_mouvement l
       JOIN patrimoine.bien b ON b.id = l.bien_id
       LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
       LEFT JOIN referentiel.valeur_referentiel vl ON vl.id = l.etat_depart_id
       LEFT JOIN referentiel.valeur_referentiel vb ON vb.id = b.etat_physique_id
       LEFT JOIN referentiel.localisation lo ON lo.id = l.origine_localisation_id
       WHERE l.entite_id = $1 AND l.piece_id = $2
       ORDER BY l.rang, b.code_bien`,
      [entiteId, pieceId],
    );
    const biens: Donnees[] = lignes.rows.map((l, i) => ({
      rang: l.rang ?? i + 1,
      code: l.code_bien,
      libelle: l.libelle,
      categorie: l.categorie,
      numeroSerie: l.numero_serie,
      etat: l.etat,
      origine: l.origine,
      constat: l.constat,
    }));
    const donnees: Donnees = {
      entite: { code: p.e_code, raisonSociale: p.e_raison_sociale, mentionsLegales: p.e_mentions },
      piece: {
        numero: p.numero,
        type: LIBELLES_TYPES[type],
        dateEffet: dateSimple(p.date_effet),
        typeAffectation: p.type_affectation
          ? (LIBELLES_AFFECTATION[p.type_affectation] ?? p.type_affectation)
          : null,
        typeTransfert: p.type_transfert ? (LIBELLES_TRANSFERT[p.type_transfert] ?? p.type_transfert) : null,
        motif: p.motif,
        observations: p.observations,
        dateRetourPrevue: dateSimple(p.date_retour_prevue),
        dateExpeditionPrevue: dateSimple(p.date_expedition_prevue),
        transporteur: p.transporteur,
        referenceTransport: p.reference_transport,
        initiePar: p.initie_par_nom,
        validePar: p.valide_par_nom,
        valideLe: jour(p.valide_le),
      },
      detenteur: p.det_nom
        ? { nomComplet: p.det_nom, matricule: p.det_matricule, fonction: p.det_fonction }
        : null,
      restituant: p.res_nom
        ? { nomComplet: p.res_nom, matricule: p.res_matricule, fonction: p.res_fonction }
        : null,
      structure: { libelle: p.structure },
      localisation: { libelle: p.localisation },
      site: { libelle: p.site },
      destination: { entite: p.dest_entite },
      biens,
      nombreBiens: biens.length,
    };
    // Pièces signées avant la traçabilité des signatures (V052) : signature reconstituée depuis la pièce.
    const legacy: Donnees | null = p.signe_le
      ? {
          qualite: type === 'PV_DECHARGE' ? 'restituant' : 'détenteur',
          nom: p.sig_nom ?? '—',
          date: horodatage(p.signe_le),
          mode: LIBELLES_MODE[p.mode_signature ?? ''] ?? 'signature enregistrée',
        }
      : null;
    return { type, donnees, legacy };
  }
}
