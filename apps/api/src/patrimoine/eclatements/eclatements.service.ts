import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationEclatement, PieceEclatement } from '@sigp/contracts';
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
  quantite: number;
  valeur_origine: string;
  cumuls_par_plan: Record<string, unknown>;
  bien_cree_id: string | null;
}

interface BienLotDb {
  id: string;
  code_bien: string;
  libelle: string;
  categorie_id: string;
  nature: string;
  statut: string;
  mode_entree: string;
  quantite: number;
  date_acquisition: string;
  date_mise_en_service: string | null;
  valeur_origine: string;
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
  categorie_code: string;
}

function statutApi(statutDb: string): PieceEclatement['statut'] {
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

/** Éclatement de lot — US-030 (pièce ECL-). */
@Injectable()
export class EclatementsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(MasqueCodeService) private readonly masques: MasqueCodeService,
  ) {}

  async lire(entiteId: string, id: string): Promise<PieceEclatement> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    corps: CreationEclatement,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceEclatement; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/eclatements`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceEclatement, rejouee: true };
      try {
        const lot = await this.chargerLot(client, entiteId, bienId);
        this.controlerLotEligible(lot);
        const repartition = this.construireRepartition(corps, lot);

        const enCours = await client.query(
          `SELECT 1 FROM patrimoine.piece_patrimoine
           WHERE entite_id = $1 AND bien_id = $2 AND type_piece = 'PIECE_ECLATEMENT'
             AND statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION') LIMIT 1`,
          [entiteId, bienId],
        );
        if (enCours.rows[0]) {
          throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Un éclatement est déjà en cours sur ce bien.');
        }

        const pieceId = randomUUID();
        const donnees = {
          dateEffet: corps.dateEffet,
          devise: lot.devise_tenue,
          dateSoumission: null as string | null,
        };
        await client.query(
          `INSERT INTO patrimoine.piece_patrimoine
             (id, entite_id, type_piece, bien_id, motif, donnees, statut, initie_par, cree_par, version)
           VALUES ($1,$2,'PIECE_ECLATEMENT',$3,$4,$5::jsonb,'BROUILLON',$6,$6,1)`,
          [pieceId, entiteId, bienId, corps.motif, JSON.stringify(donnees), utilisateurId],
        );
        let rang = 1;
        for (const ligne of repartition) {
          await client.query(
            `INSERT INTO patrimoine.ligne_piece_patrimoine
               (entite_id, piece_id, rang, libelle, valeur_origine, cumuls_par_plan, quantite, cree_par)
             VALUES ($1,$2,$3,$4,$5::numeric,$6::jsonb,$7,$8)`,
            [
              entiteId,
              pieceId,
              rang,
              `${lot.libelle} #${rang}`,
              ligne.valeurOrigine,
              JSON.stringify({ COMPTABLE: ligne.cumulAmortissements ?? '0' }),
              ligne.quantite,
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
  ): Promise<PieceEclatement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'BROUILLON' && avant.statut !== 'REJETE') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seule une pièce brouillon ou rejetée peut être soumise.',
        );
      }
      if (avant.initie_par !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut soumettre cet éclatement.');
      }
      const lot = await this.chargerLot(client, entiteId, avant.bien_id);
      this.controlerLotEligible(lot);
      const donnees = { ...avant.donnees, dateSoumission: new Date().toISOString() };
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
        'Soumission éclatement',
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
  ): Promise<PieceEclatement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cet éclatement n’est pas en attente de validation.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas valider son propre éclatement.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      const lot = await this.chargerLot(client, entiteId, avant.bien_id);
      this.controlerLotEligible(lot);
      const lignes = await this.lignes(client, id);
      const dateEffet =
        typeof avant.donnees['dateEffet'] === 'string'
          ? (avant.donnees['dateEffet'] as string)
          : lot.date_acquisition;
      const annee = dateEffet.slice(0, 4);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const seq = await this.numeros.prochain(client, entiteId, 'ECL', annee);
      const numero = `ECL-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

      for (const ligne of lignes) {
        const unites = Math.max(1, ligne.quantite);
        for (let u = 0; u < unites; u++) {
          const codeBien = await this.masques.genererCodeBien(client, entiteId, {
            categorieId: lot.categorie_id,
            annee,
          });
          const valeurUnite =
            unites === 1 ? ligne.valeur_origine : (Number(ligne.valeur_origine) / unites).toFixed(2);
          const bien = await client.query<{ id: string }>(
            `INSERT INTO patrimoine.bien
               (entite_id, code_bien, libelle, categorie_id, nature, quantite,
                bien_origine_id, origine_creation, mode_entree, statut,
                date_acquisition, date_mise_en_service, valeur_acquisition_ht, frais_accessoires, valeur_origine,
                localisation_id, site_id, structure_id, detenteur_agent_id, detenteur_structure_id,
                type_affectation, fournisseur_id, cree_par)
             VALUES ($1,$2,$3,$4,$5,1,$6,'ECLATEMENT',$7,$8,
                     $9::date,$10::date,$11::numeric,0,$11::numeric,
                     $12,$13,$14,$15,$16,$17,$18,$19)
             RETURNING id`,
            [
              entiteId,
              codeBien,
              `${lot.libelle} (unité ${ligne.rang}${unites > 1 ? `.${u + 1}` : ''})`,
              lot.categorie_id,
              lot.nature,
              lot.id,
              lot.mode_entree,
              lot.statut,
              lot.date_acquisition,
              lot.statut === 'EN_SERVICE' || lot.statut === 'EN_PRET'
                ? (lot.date_mise_en_service ?? dateEffet)
                : lot.date_mise_en_service,
              valeurUnite,
              lot.localisation_id,
              lot.site_id,
              lot.structure_id,
              lot.detenteur_agent_id,
              lot.detenteur_structure_id,
              lot.type_affectation,
              lot.fournisseur_id,
              utilisateurId,
            ],
          );
          if (u === 0) {
            await client.query(
              `UPDATE patrimoine.ligne_piece_patrimoine
               SET bien_cree_id = $2, modifie_par = $3, modifie_le = now(), version = version + 1
               WHERE id = $1`,
              [ligne.id, bien.rows[0]!.id, utilisateurId],
            );
          }
          await this.journal.insererCreation(
            client,
            entiteId,
            utilisateurId,
            'bien',
            bien.rows[0]!.id,
            { codeBien, statut: lot.statut, origine: 'ECLATEMENT' },
            contexte,
          );
        }
      }

      await client.query(
        `UPDATE patrimoine.bien
         SET statut = 'SORTI', mode_sortie = 'TRANSFERT_SORTANT', date_sortie = $2::date,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [lot.id, dateEffet, utilisateurId],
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
        { statut: apres.statut, numero },
        contexte,
        'Validation éclatement',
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
  ): Promise<PieceEclatement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cet éclatement ne peut pas être rejeté.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas rejeter son propre éclatement.',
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

  private construireRepartition(
    corps: CreationEclatement,
    lot: BienLotDb,
  ): { quantite: number; valeurOrigine: string; cumulAmortissements?: string }[] {
    if (corps.repartition?.length) {
      const totalQ = corps.repartition.reduce((s, r) => s + Number(r.quantite), 0);
      if (totalQ !== lot.quantite) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `La somme des quantités (${totalQ}) doit égaler la quantité du lot (${lot.quantite}).`,
          { regle: 'RG-BIEN-06' },
        );
      }
      const sommeV = corps.repartition.reduce((s, r) => s + Number(r.valeurOrigine ?? 0), 0);
      if (
        corps.repartition.some((r) => r.valeurOrigine != null) &&
        Math.abs(sommeV - Number(lot.valeur_origine)) > 0.02
      ) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Σ valeurs ≠ valeur d’origine du lot (Q-31).', {
          regle: 'RG-CPT-07',
        });
      }
      return corps.repartition.map((r, i, arr) => {
        const q = Number(r.quantite);
        let valeur = r.valeurOrigine;
        if (valeur == null) {
          const part = Number(lot.valeur_origine) * (q / lot.quantite);
          valeur =
            i === arr.length - 1
              ? (
                  Number(lot.valeur_origine) -
                  arr.slice(0, -1).reduce((s, x) => {
                    const qq = Number(x.quantite);
                    return (
                      s +
                      Number(x.valeurOrigine ?? (Number(lot.valeur_origine) * (qq / lot.quantite)).toFixed(2))
                    );
                  }, 0)
                ).toFixed(2)
              : part.toFixed(2);
        }
        return {
          quantite: q,
          valeurOrigine: String(valeur),
          ...(r.cumulAmortissements != null ? { cumulAmortissements: String(r.cumulAmortissements) } : {}),
        };
      });
    }
    // Défaut : une ligne par unité, répartition égale (écart d’arrondi sur la dernière)
    const n = lot.quantite;
    const base = Number(lot.valeur_origine);
    const part = Math.floor((base / n) * 100) / 100;
    const out: { quantite: number; valeurOrigine: string }[] = [];
    let cumul = 0;
    for (let i = 0; i < n; i++) {
      const valeur = i === n - 1 ? (base - cumul).toFixed(2) : part.toFixed(2);
      cumul = Math.round((cumul + Number(valeur)) * 100) / 100;
      out.push({ quantite: 1, valeurOrigine: valeur });
    }
    return out;
  }

  private controlerLotEligible(lot: BienLotDb): void {
    if (lot.quantite < 2) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Éclatement réservé aux lots (quantité ≥ 2).', {
        regle: 'RG-BIEN-06',
      });
    }
    if (lot.statut === 'SORTI') {
      throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Le bien est sorti.');
    }
    if (lot.bien_parent_id) {
      throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Un composant ne peut pas être éclaté.');
    }
    if (lot.verrou_comptable) {
      throw new ErreurMetier(
        'CHAMP_COMPTABLE_VERROUILLE',
        'Éclatement après dotation : passer par une opération de valorisation.',
        { regle: 'RG-BIEN-04' },
      );
    }
    if (lot.engagement_piece_id) {
      throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé par une autre pièce.');
    }
  }

  private async chargerLot(client: PoolClient, entiteId: string, bienId: string): Promise<BienLotDb> {
    const r = await client.query<BienLotDb>(
      `SELECT b.id, b.code_bien, b.libelle, b.categorie_id, b.nature, b.statut, b.mode_entree, b.quantite,
              b.date_acquisition::text, b.date_mise_en_service::text, b.valeur_origine::text,
              b.localisation_id, b.site_id, b.structure_id, b.detenteur_agent_id, b.detenteur_structure_id,
              b.type_affectation, b.bien_parent_id, b.verrou_comptable, b.engagement_piece_id,
              b.fournisseur_id, e.devise_tenue, c.code AS categorie_code
       FROM patrimoine.bien b
       JOIN referentiel.entite e ON e.id = b.entite_id
       JOIN referentiel.categorie c ON c.id = b.categorie_id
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
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'PIECE_ECLATEMENT'
       FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Éclatement introuvable.');
    if (r.rows[0]!.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return r.rows[0]!;
  }

  private async lignes(client: PoolClient, pieceId: string): Promise<LigneDb[]> {
    const r = await client.query<LigneDb>(
      `SELECT id, rang, quantite, valeur_origine::text, coalesce(cumuls_par_plan, '{}'::jsonb) AS cumuls_par_plan,
              bien_cree_id
       FROM patrimoine.ligne_piece_patrimoine WHERE piece_id = $1 ORDER BY rang`,
      [pieceId],
    );
    return r.rows;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<PieceEclatement> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, numero, bien_id, motif, coalesce(donnees, '{}'::jsonb) AS donnees,
              statut, instance_circuit_id, initie_par, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.piece_patrimoine
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'PIECE_ECLATEMENT'`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Éclatement introuvable.');
    const row = r.rows[0]!;
    const lignes = await this.lignes(client, id);
    const dateEffet =
      typeof row.donnees['dateEffet'] === 'string' ? (row.donnees['dateEffet'] as string) : undefined;
    const devise =
      typeof row.donnees['devise'] === 'string'
        ? (row.donnees['devise'] as PieceEclatement['devise'])
        : undefined;
    const dateSoumission =
      typeof row.donnees['dateSoumission'] === 'string' ? (row.donnees['dateSoumission'] as string) : null;
    return {
      id: row.id,
      entiteId: row.entite_id,
      numero: row.numero,
      identifiantProvisoire: `PROV-ECL-${row.id.slice(0, 8)}`,
      statut: statutApi(row.statut),
      initiateurId: row.initie_par,
      instanceCircuitId: row.instance_circuit_id,
      etapeCourante: null,
      dateSoumission,
      dateValidation: row.valide_le ? row.valide_le.toISOString() : null,
      motifRejet: row.motif_rejet,
      documentId: null,
      bienId: row.bien_id,
      repartition: lignes.map((l) => ({
        quantite: String(l.quantite),
        valeurOrigine: l.valeur_origine,
        cumulAmortissements: String((l.cumuls_par_plan as { COMPTABLE?: string })['COMPTABLE'] ?? '0'),
        bienCreeId: l.bien_cree_id,
      })),
      ...(devise ? { devise } : {}),
      ...(dateEffet ? { dateEffet } : {}),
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
