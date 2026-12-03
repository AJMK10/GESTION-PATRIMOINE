import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationDecomposition, PieceDecomposition } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { MasqueCodeService } from '../../referentiel/parametres/masque-code.service.js';
import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { NumerotationService } from '../../socle/numerotation/numerotation.service.js';

interface PieceDb {
  id: string;
  entite_id: string;
  type_piece: string;
  numero: string | null;
  bien_id: string;
  motif: string;
  donnees: Record<string, unknown>;
  statut: string;
  instance_circuit_id: string | null;
  initie_par: string;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface LigneDb {
  id: string;
  rang: number;
  categorie_id: string | null;
  libelle: string | null;
  valeur_origine: string;
  duree_mois: number | null;
  bien_cree_id: string | null;
}

interface BienParentDb {
  id: string;
  code_bien: string;
  libelle: string;
  categorie_id: string;
  nature: string;
  statut: string;
  mode_entree: string;
  date_acquisition: string;
  date_mise_en_service: string | null;
  valeur_origine: string;
  valeur_acquisition_ht: string;
  frais_accessoires: string;
  localisation_id: string | null;
  site_id: string | null;
  structure_id: string | null;
  detenteur_agent_id: string | null;
  detenteur_structure_id: string | null;
  type_affectation: string | null;
  bien_parent_id: string | null;
  verrou_comptable: boolean;
  engagement_piece_id: string | null;
  fournisseur_id: string | null;
  devise_tenue: string;
  version: number;
}

const STATUTS_ENFANT = new Set(['RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE']);

function statutApi(statutDb: string): PieceDecomposition['statut'] {
  switch (statutDb) {
    case 'SOUMIS':
      return 'SOUMISE';
    case 'VALIDE':
      return 'VALIDEE';
    case 'REJETE':
      return 'REJETEE';
    case 'ANNULE':
      return 'ANNULEE';
    case 'EN_VALIDATION':
      return 'EN_VALIDATION';
    default:
      return 'BROUILLON';
  }
}

/** Décomposition valorisée — US-025 T2 (pièce DCP-). */
@Injectable()
export class DecompositionsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(MasqueCodeService) private readonly masques: MasqueCodeService,
  ) {}

  async listerParBien(entiteId: string, bienId: string): Promise<PieceDecomposition[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerBienExiste(client, entiteId, bienId);
      const rows = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.piece_patrimoine
         WHERE entite_id = $1 AND bien_id = $2 AND type_piece = 'PIECE_DECOMPOSITION'
         ORDER BY cree_le DESC`,
        [entiteId, bienId],
      );
      const out: PieceDecomposition[] = [];
      for (const r of rows.rows) out.push(await this.vue(client, entiteId, r.id));
      return out;
    });
  }

  async lire(entiteId: string, id: string): Promise<PieceDecomposition> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    corps: CreationDecomposition,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceDecomposition; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/decompositions`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceDecomposition, rejouee: true };
      try {
        const parent = await this.chargerParent(client, entiteId, bienId);
        this.controlerParentEligible(parent);
        this.controlerComposants(corps.composants, parent.valeur_origine);
        for (const c of corps.composants) {
          await this.assurerCategorie(client, entiteId, c.categorieId);
        }
        const enCours = await client.query(
          `SELECT 1 FROM patrimoine.piece_patrimoine
           WHERE entite_id = $1 AND bien_id = $2 AND type_piece = 'PIECE_DECOMPOSITION'
             AND statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION') LIMIT 1`,
          [entiteId, bienId],
        );
        if (enCours.rows[0]) {
          throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Une décomposition est déjà en cours sur ce bien.');
        }

        const pieceId = randomUUID();
        const devise = parent.devise_tenue;
        const donnees = {
          dateEffet: corps.dateEffet,
          devise,
          dateSoumission: null as string | null,
        };
        await client.query(
          `INSERT INTO patrimoine.piece_patrimoine
             (id, entite_id, type_piece, bien_id, motif, donnees, statut, initie_par, cree_par, version)
           VALUES ($1,$2,'PIECE_DECOMPOSITION',$3,$4,$5::jsonb,'BROUILLON',$6,$6,1)`,
          [pieceId, entiteId, bienId, corps.motif, JSON.stringify(donnees), utilisateurId],
        );
        let rang = 1;
        for (const c of corps.composants) {
          await client.query(
            `INSERT INTO patrimoine.ligne_piece_patrimoine
               (entite_id, piece_id, rang, categorie_id, libelle, valeur_origine, duree_mois, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6::numeric,$7,$8)`,
            [
              entiteId,
              pieceId,
              rang,
              c.categorieId,
              c.libelle,
              c.valeurOrigine,
              c.dureeUtiliteMois ?? null,
              utilisateurId,
            ],
          );
          rang += 1;
        }
        const piece = await this.vue(client, entiteId, pieceId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'piece_patrimoine',
          pieceId,
          piece,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, piece);
        return { piece, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceDecomposition> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'BROUILLON' && avant.statut !== 'REJETE') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seule une pièce brouillon ou rejetée peut être soumise.',
        );
      }
      if (avant.initie_par !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut soumettre cette décomposition.');
      }
      const parent = await this.chargerParent(client, entiteId, avant.bien_id);
      this.controlerParentEligible(parent);
      const lignes = await this.lignes(client, id);
      this.controlerComposants(
        lignes.map((l) => ({
          libelle: l.libelle ?? '',
          categorieId: l.categorie_id ?? '',
          valeurOrigine: l.valeur_origine,
        })),
        parent.valeur_origine,
      );
      const donnees = {
        ...avant.donnees,
        dateSoumission: new Date().toISOString(),
      };
      await client.query(
        `UPDATE patrimoine.piece_patrimoine
         SET statut = 'SOUMIS', donnees = $2::jsonb, motif_rejet = NULL,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, JSON.stringify(donnees), utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_patrimoine',
        id,
        { statut: avant.statut },
        { statut: apres.statut },
        contexte,
        'Soumission décomposition',
      );
      return apres;
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceDecomposition> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Cette décomposition n’est pas en attente de validation.',
        );
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas valider sa propre décomposition.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      const parent = await this.chargerParent(client, entiteId, avant.bien_id);
      this.controlerParentEligible(parent);
      const lignes = await this.lignes(client, id);
      this.controlerComposants(
        lignes.map((l) => ({
          libelle: l.libelle ?? '',
          categorieId: l.categorie_id ?? '',
          valeurOrigine: l.valeur_origine,
        })),
        parent.valeur_origine,
      );

      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const dateEffet =
        typeof avant.donnees['dateEffet'] === 'string'
          ? (avant.donnees['dateEffet'] as string)
          : parent.date_acquisition;
      const annee = dateEffet.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'DCP', annee);
      const numero = `DCP-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

      const somme = lignes.reduce((s, l) => s + Number(l.valeur_origine), 0);
      const residuelle = (Number(parent.valeur_origine) - somme).toFixed(2);

      for (const ligne of lignes) {
        const cat = await client.query<{ code: string; nature_defaut: string }>(
          `SELECT code, nature_defaut FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
          [ligne.categorie_id, entiteId],
        );
        if (!cat.rows[0] || !ligne.categorie_id) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Catégorie de composant introuvable.');
        }
        const codeBien = await this.masques.genererCodeBien(client, entiteId, {
          categorieId: ligne.categorie_id,
          annee,
        });
        const bien = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.bien
             (entite_id, code_bien, libelle, categorie_id, nature, quantite,
              bien_parent_id, type_lien_parent, origine_creation, mode_entree, statut,
              date_acquisition, date_mise_en_service, valeur_acquisition_ht, frais_accessoires, valeur_origine,
              localisation_id, site_id, structure_id, detenteur_agent_id, detenteur_structure_id,
              type_affectation, fournisseur_id, cree_par)
           VALUES ($1,$2,$3,$4,$5,1,$6,'COMPOSANT','DECOMPOSITION',$7,$8,
                   $9::date,$10::date,$11::numeric,0,$11::numeric,
                   $12,$13,$14,$15,$16,$17,$18,$19)
           RETURNING id`,
          [
            entiteId,
            codeBien,
            ligne.libelle,
            ligne.categorie_id,
            cat.rows[0].nature_defaut,
            parent.id,
            parent.mode_entree,
            parent.statut,
            parent.date_acquisition,
            parent.statut === 'EN_SERVICE' || parent.statut === 'EN_PRET'
              ? (parent.date_mise_en_service ?? dateEffet)
              : parent.date_mise_en_service,
            ligne.valeur_origine,
            parent.localisation_id,
            parent.site_id,
            parent.structure_id,
            parent.detenteur_agent_id,
            parent.detenteur_structure_id,
            parent.type_affectation,
            parent.fournisseur_id,
            utilisateurId,
          ],
        );
        await client.query(
          `UPDATE patrimoine.ligne_piece_patrimoine
           SET bien_cree_id = $2, modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [ligne.id, bien.rows[0]!.id, utilisateurId],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'bien',
          bien.rows[0]!.id,
          { codeBien, statut: parent.statut, origine: 'DECOMPOSITION' },
          contexte,
        );
      }

      await client.query(
        `UPDATE patrimoine.bien
         SET valeur_origine = $2::numeric,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [parent.id, residuelle, utilisateurId],
      );

      await client.query(
        `UPDATE patrimoine.piece_patrimoine
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(),
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId],
      );

      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_patrimoine',
        id,
        { statut: avant.statut },
        { statut: apres.statut, numero, valeurResiduelleParent: residuelle },
        contexte,
        'Validation décomposition',
      );
      return apres;
    });
  }

  async rejeter(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifRejet: string,
    contexte: ContexteTrace,
  ): Promise<PieceDecomposition> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette décomposition ne peut pas être rejetée.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas rejeter sa propre décomposition.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      await client.query(
        `UPDATE patrimoine.piece_patrimoine
         SET statut = 'REJETE', motif_rejet = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motifRejet, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_patrimoine',
        id,
        { statut: avant.statut },
        { statut: apres.statut, motifRejet },
        contexte,
        motifRejet,
      );
      return apres;
    });
  }

  private controlerParentEligible(parent: BienParentDb): void {
    if (parent.statut === 'SORTI') {
      throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Le bien est sorti.');
    }
    if (parent.bien_parent_id) {
      throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Un composant ne peut pas être décomposé.', {
        regle: 'RG-BIEN-05',
      });
    }
    if (parent.verrou_comptable) {
      throw new ErreurMetier(
        'CHAMP_COMPTABLE_VERROUILLE',
        'Décomposition après dotation : passer par une opération de valorisation (US-054).',
        { regle: 'RG-BIEN-04' },
      );
    }
    if (parent.engagement_piece_id) {
      throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé par une autre pièce.');
    }
    if (!STATUTS_ENFANT.has(parent.statut)) {
      throw new ErreurMetier(
        'BIEN_TRANSITION_INTERDITE',
        `Statut parent « ${parent.statut} » incompatible avec une décomposition.`,
      );
    }
  }

  private controlerComposants(
    composants: { libelle: string; categorieId: string; valeurOrigine: string }[],
    valeurParent: string,
  ): void {
    if (composants.length < 2) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins deux composants sont obligatoires.');
    }
    const somme = composants.reduce((s, c) => s + Number(c.valeurOrigine), 0);
    if (!(somme > 0)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La somme des valeurs doit être positive.');
    }
    if (somme > Number(valeurParent) + 0.000_001) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'La somme des composants dépasse la valeur d’origine du bien.',
        { regle: 'RG-CPT-07' },
      );
    }
  }

  private async assurerCategorie(client: PoolClient, entiteId: string, categorieId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.categorie WHERE id = $1 AND entite_id = $2 AND niveau = 'CATEGORIE'`,
      [categorieId, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Catégorie introuvable.');
  }

  private async assurerBienExiste(client: PoolClient, entiteId: string, bienId: string): Promise<void> {
    const r = await client.query(`SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      bienId,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
  }

  private async chargerParent(client: PoolClient, entiteId: string, bienId: string): Promise<BienParentDb> {
    const r = await client.query<BienParentDb>(
      `SELECT b.id, b.code_bien, b.libelle, b.categorie_id, b.nature, b.statut, b.mode_entree,
              b.date_acquisition::text, b.date_mise_en_service::text, b.valeur_origine::text,
              b.valeur_acquisition_ht::text, b.frais_accessoires::text,
              b.localisation_id, b.site_id, b.structure_id, b.detenteur_agent_id, b.detenteur_structure_id,
              b.type_affectation, b.bien_parent_id, b.verrou_comptable, b.engagement_piece_id,
              b.fournisseur_id, e.devise_tenue, b.version
       FROM patrimoine.bien b
       JOIN referentiel.entite e ON e.id = b.entite_id
       WHERE b.entite_id = $1 AND b.id = $2
       FOR UPDATE OF b`,
      [entiteId, bienId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    return r.rows[0]!;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<PieceDb> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, numero, bien_id, motif, coalesce(donnees, '{}'::jsonb) AS donnees,
              statut, instance_circuit_id, initie_par, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.piece_patrimoine
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'PIECE_DECOMPOSITION'
       FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Décomposition introuvable.');
    if (r.rows[0]!.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return r.rows[0]!;
  }

  private async lignes(client: PoolClient, pieceId: string): Promise<LigneDb[]> {
    const r = await client.query<LigneDb>(
      `SELECT id, rang, categorie_id, libelle, valeur_origine::text, duree_mois, bien_cree_id
       FROM patrimoine.ligne_piece_patrimoine WHERE piece_id = $1 ORDER BY rang`,
      [pieceId],
    );
    return r.rows;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<PieceDecomposition> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, numero, bien_id, motif, coalesce(donnees, '{}'::jsonb) AS donnees,
              statut, instance_circuit_id, initie_par, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.piece_patrimoine
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'PIECE_DECOMPOSITION'`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Décomposition introuvable.');
    const row = r.rows[0]!;
    const lignes = await this.lignes(client, id);
    const dateEffet =
      typeof row.donnees['dateEffet'] === 'string' ? (row.donnees['dateEffet'] as string) : undefined;
    const devise =
      typeof row.donnees['devise'] === 'string'
        ? (row.donnees['devise'] as PieceDecomposition['devise'])
        : undefined;
    const dateSoumission =
      typeof row.donnees['dateSoumission'] === 'string' ? (row.donnees['dateSoumission'] as string) : null;
    return {
      id: row.id,
      entiteId: row.entite_id,
      numero: row.numero,
      identifiantProvisoire: `PROV-DCP-${row.id.slice(0, 8)}`,
      statut: statutApi(row.statut),
      initiateurId: row.initie_par,
      instanceCircuitId: row.instance_circuit_id,
      etapeCourante: null,
      dateSoumission,
      dateValidation: row.valide_le ? row.valide_le.toISOString() : null,
      motifRejet: row.motif_rejet,
      documentId: null,
      bienId: row.bien_id,
      composants: lignes.map((l) => ({
        libelle: l.libelle ?? '',
        categorieId: l.categorie_id ?? '',
        valeurOrigine: l.valeur_origine,
        ...(l.duree_mois ? { dureeUtiliteMois: l.duree_mois } : {}),
        bienCreeId: l.bien_cree_id,
      })),
      ...(devise ? { devise } : {}),
      ...(dateEffet ? { dateEffet } : {}),
      motif: row.motif,
      version: row.version,
      creeLe: row.cree_le.toISOString(),
      creePar: row.cree_par,
      ...(row.modifie_le ? { modifieLe: row.modifie_le.toISOString() } : {}),
      ...(row.modifie_par ? { modifiePar: row.modifie_par } : {}),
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
