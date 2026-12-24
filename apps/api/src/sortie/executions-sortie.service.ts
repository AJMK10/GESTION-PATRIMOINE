import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationExecutionSortie, ExecutionSortieActe } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { TraitementsDotationService } from '../comptabilite/traitements-dotation.service.js';
import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { MoteurEcritures } from '../socle/comptabilite/moteur-ecritures.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type SortieEnregistree = {
  id: string;
  numero: string | null;
  statut: string;
  modeSortie: string;
  dateSortie: string;
  dossierId: string;
  dossierNumero: string | null;
  ordreSortie: string | null;
  biens: Array<{ bienId: string; codeBien: string; libelle: string }>;
  version: number;
  valideLe: string | null;
};

export type PageSorties = {
  donnees: SortieEnregistree[];
  page: number;
  taille: number;
  total: number;
};

/** Exécutions de sortie (US-082 T1). */
/** Modes de sortie qui aliènent le bien au profit d'un tiers (interdits pour le domaine public, PUB-03). */
const MODES_ALIENATION = new Set(['CESSION', 'ENCHERES', 'DON']);

export async function controlerDomanialite(
  client: PoolClient,
  mode: string,
  bienIds: string[],
): Promise<void> {
  if (!MODES_ALIENATION.has(mode) || bienIds.length === 0) return;
  const publics = await client.query<{ code_bien: string }>(
    `SELECT code_bien FROM patrimoine.bien WHERE id = ANY($1::uuid[]) AND domaine = 'PUBLIC' ORDER BY code_bien`,
    [bienIds],
  );
  if (publics.rows.length > 0) {
    throw new ErreurMetier(
      'BIEN_DOMAINE_PUBLIC',
      `Bien(s) du domaine public, inaliénable(s) : ${publics.rows.map((r) => r.code_bien).join(', ')}. ` +
        'Le déclassement doit être prononcé avant toute cession, vente aux enchères ou don.',
      { regle: 'INALIENABILITE_DOMAINE_PUBLIC' },
    );
  }
}

/**
 * Modes de sortie ouverts aux biens non détenus en propriété (crédit-bail, mise à disposition) :
 * on ne cède, ne donne ni ne met au rebut le bien d'autrui ; on le restitue (AJ-09, ACQ-05).
 */
const MODES_BIEN_DE_TIERS = new Set(['RESTITUTION', 'VOL', 'PERTE', 'DESTRUCTION']);

export async function controlerRegimeDetention(
  client: PoolClient,
  mode: string,
  bienIds: string[],
): Promise<void> {
  if (bienIds.length === 0 || mode === 'TRANSFERT_SORTANT') return;
  const res = await client.query<{ code_bien: string; regime_detention: string }>(
    `SELECT code_bien, regime_detention FROM patrimoine.bien
     WHERE id = ANY($1::uuid[]) AND (regime_detention <> 'PROPRIETE') <> ($2 = 'RESTITUTION')
     ORDER BY code_bien`,
    [bienIds, mode],
  );
  if (res.rows.length === 0) return;
  const codes = res.rows.map((r) => r.code_bien).join(', ');
  if (mode === 'RESTITUTION') {
    throw new ErreurMetier(
      'RESTITUTION_BIEN_EN_PROPRIETE',
      `Bien(s) détenu(s) en pleine propriété : ${codes}. La restitution ne concerne que les biens en crédit-bail ou mis à disposition.`,
      { regle: 'AJ-09' },
    );
  }
  if (!MODES_BIEN_DE_TIERS.has(mode)) {
    throw new ErreurMetier(
      'BIEN_NON_DETENU_EN_PROPRIETE',
      `Bien(s) en crédit-bail ou mis à disposition : ${codes}. Ils ne peuvent être ni cédés, ni donnés, ni mis au rebut : ` +
        'levez l’option d’achat ou restituez-les au bailleur.',
      { regle: 'AJ-09' },
    );
  }
}

@Injectable()
export class ExecutionsSortieService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
    @Inject(TraitementsDotationService) private readonly dotations: TraitementsDotationService,
  ) {}

  async lire(entiteId: string, id: string): Promise<ExecutionSortieActe> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  /** Registre des exécutions (toutes sorties, y compris en cours). */
  async lister(entiteId: string, page: number, taille: number, statut?: string): Promise<PageSorties> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = [`e.entite_id = $1`];
      const valeurs: unknown[] = [entiteId];
      if (statut) {
        valeurs.push(statut);
        clauses.push(`e.statut = $${valeurs.length}`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM sortie.execution_sortie e WHERE ${where}`,
        valeurs,
      );
      const offset = (page - 1) * taille;
      valeurs.push(taille, offset);
      const rows = await client.query<Record<string, unknown>>(
        `SELECT e.*, d.numero AS dossier_numero
         FROM sortie.execution_sortie e
         JOIN sortie.dossier_sortie d ON d.id = e.dossier_id
         WHERE ${where}
         ORDER BY coalesce(e.valide_le, e.cree_le) DESC
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: SortieEnregistree[] = [];
      for (const row of rows.rows) {
        const id = String(row['id']);
        const biens = await client.query<{ bien_id: string; code_bien: string; libelle: string }>(
          `SELECT le.bien_id, b.code_bien, b.libelle
           FROM sortie.ligne_execution_sortie le
           JOIN patrimoine.bien b ON b.id = le.bien_id
           WHERE le.execution_id = $1
           ORDER BY b.code_bien`,
          [id],
        );
        donnees.push({
          id,
          numero: row['numero'] != null ? String(row['numero']) : null,
          statut: String(row['statut']),
          modeSortie: String(row['mode_sortie']),
          dateSortie:
            row['date_sortie'] instanceof Date
              ? row['date_sortie'].toISOString().slice(0, 10)
              : jour(row['date_sortie']),
          dossierId: String(row['dossier_id']),
          dossierNumero: row['dossier_numero'] != null ? String(row['dossier_numero']) : null,
          ordreSortie: row['numero_ordre_sortie'] != null ? String(row['numero_ordre_sortie']) : null,
          biens: biens.rows.map((b) => ({
            bienId: b.bien_id,
            codeBien: b.code_bien,
            libelle: b.libelle,
          })),
          version: Number(row['version'] ?? 1),
          valideLe: row['valide_le'] instanceof Date ? row['valide_le'].toISOString() : null,
        });
      }
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  /** Dernière exécution d’un dossier (brouillon / soumise / validée). */
  async lireParDossier(entiteId: string, dossierId: string): Promise<ExecutionSortieActe | null> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM sortie.execution_sortie
         WHERE entite_id = $1 AND dossier_id = $2
         ORDER BY cree_le DESC LIMIT 1`,
        [entiteId, dossierId],
      );
      if (!r.rows[0]) return null;
      return this.vue(client, entiteId, r.rows[0]!.id);
    });
  }

  async creer(
    entiteId: string,
    dossierId: string,
    utilisateurId: string,
    demande: CreationExecutionSortie,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ execution: ExecutionSortieActe; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { execution: ligne.reponse as ExecutionSortieActe, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/dossiers-sortie/{id}/execution',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const dossier = await client.query(
          `SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
          [entiteId, dossierId],
        );
        if (!dossier.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dossier introuvable.');
        if (String(dossier.rows[0]!['statut']) !== 'APPROUVE') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Le dossier doit être approuvé.');
        }
        if (String(dossier.rows[0]!['nature']) === 'PERTE_VOL') {
          const plainte = await client.query<{ nature: string; plainte_numero: string | null }>(
            `SELECT d.nature, d.plainte_numero
             FROM sortie.declaration_perte_vol d
             JOIN sortie.ligne_dossier_sortie l ON l.bien_id = d.bien_id
             WHERE l.dossier_id = $1 AND d.entite_id = $2
             ORDER BY d.cree_le DESC LIMIT 1`,
            [dossierId, entiteId],
          );
          if (plainte.rows[0]?.nature === 'VOL' && !plainte.rows[0].plainte_numero) {
            throw new ErreurMetier(
              'PLAINTE_OBLIGATOIRE',
              'Une plainte (numéro, date, autorité) est obligatoire avant l’exécution d’une sortie pour vol.',
              { regle: 'PLAINTE_OBLIGATOIRE' },
            );
          }
        }
        const periode = await client.query(
          `SELECT 1 FROM comptabilite.periode
           WHERE entite_id = $1 AND statut = 'OUVERTE'
             AND date_debut <= $2::date AND date_fin >= $2::date`,
          [entiteId, demande.dateSortie],
        );
        if (!periode.rows[0]) {
          throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte pour la date de sortie.', {
            regle: 'PERIODE_CLOTUREE',
          });
        }

        const biensDemandes = await client.query<{ bien_id: string }>(
          `SELECT bien_id FROM sortie.ligne_dossier_sortie WHERE dossier_id = $1 AND id = ANY($2::uuid[])`,
          [dossierId, demande.ligneIds],
        );
        await controlerDomanialite(
          client,
          demande.modeSortie,
          biensDemandes.rows.map((r) => r.bien_id),
        );
        await controlerRegimeDetention(
          client,
          demande.modeSortie,
          biensDemandes.rows.map((r) => r.bien_id),
        );

        const id = randomUUID();
        await client.query(
          `INSERT INTO sortie.execution_sortie
             (id, entite_id, dossier_id, mode_sortie, date_sortie, tiers, acte_numero, prix_global,
              statut, initie_par, cree_par, version)
           VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8::numeric,'BROUILLON',$9,$9,1)`,
          [
            id,
            entiteId,
            dossierId,
            demande.modeSortie,
            demande.dateSortie,
            demande.tiers ?? 'Prestataire destruction',
            demande.referenceActe ?? null,
            demande.prixGlobalHt ?? null,
            utilisateurId,
          ],
        );

        for (const ligneId of demande.ligneIds) {
          const ligne = await client.query<{
            id: string;
            bien_id: string;
            statut_ligne: string;
            valeur: string;
          }>(
            `SELECT l.id, l.bien_id, l.statut_ligne, b.valeur_origine::text AS valeur
             FROM sortie.ligne_dossier_sortie l
             JOIN patrimoine.bien b ON b.id = l.bien_id
             WHERE l.dossier_id = $1 AND l.id = $2`,
            [dossierId, ligneId],
          );
          if (!ligne.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ligne dossier introuvable.');
          if (ligne.rows[0]!.statut_ligne !== 'REFORMEE') {
            throw new ErreurMetier('TRANSITION_INTERDITE', 'Seules les lignes réformées sont exécutables.');
          }
          const brut = Number(ligne.rows[0]!.valeur);
          const plan = await client.query<{ id: string; cumul: string }>(
            `SELECT p.id,
                    (p.cumul_initial + coalesce((
                       SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                       WHERE l.plan_id = p.id AND l.statut IN ('CALCULEE','COMPTABILISEE')
                     ),0))::text AS cumul
             FROM comptabilite.plan_amortissement p
             WHERE p.bien_id = $1 AND p.type_plan = 'COMPTABLE' AND p.courant
             LIMIT 1`,
            [ligne.rows[0]!.bien_id],
          );
          const cumul = Number(plan.rows[0]?.cumul ?? 0);
          const vnc = Math.max(0, brut - cumul);
          await client.query(
            `INSERT INTO sortie.ligne_execution_sortie
               (id, entite_id, execution_id, ligne_dossier_id, bien_id, type_plan, plan_id,
                calcul_resultat, valeur_brute, cumul_amortissements, vnc_sortie, prix_cession, cree_par, version)
             VALUES ($1,$2,$3,$4,$5,'COMPTABLE',$6,true,$7,$8,$9,$10,$11,1)`,
            [
              randomUUID(),
              entiteId,
              id,
              ligneId,
              ligne.rows[0]!.bien_id,
              plan.rows[0]?.id ?? null,
              brut.toFixed(2),
              cumul.toFixed(2),
              vnc.toFixed(2),
              (demande.prixGlobalHt ? Number(demande.prixGlobalHt) : 0).toFixed(2),
              utilisateurId,
            ],
          );
        }

        // Le prix global est réparti entre les biens au prorata de leur valeur brute (reste d'arrondi sur le premier).
        if (demande.prixGlobalHt && Number(demande.prixGlobalHt) > 0) {
          await client.query(
            `WITH t AS (
               SELECT id, valeur_brute, sum(valeur_brute) OVER () AS tot, count(*) OVER () AS n,
                      row_number() OVER (ORDER BY valeur_brute DESC, id) AS rn
               FROM sortie.ligne_execution_sortie WHERE execution_id = $1),
             a AS (
               SELECT id, rn, CASE WHEN tot > 0 THEN round($2::numeric * valeur_brute / tot, 2)
                                   ELSE round($2::numeric / n, 2) END AS part FROM t),
             r AS (SELECT $2::numeric - sum(part) AS reste FROM a)
             UPDATE sortie.ligne_execution_sortie l
             SET prix_cession = a.part + CASE WHEN a.rn = 1 THEN r.reste ELSE 0 END
             FROM a, r WHERE l.id = a.id`,
            [id, Number(demande.prixGlobalHt).toFixed(2)],
          );
        }

        const execution = await this.vue(client, entiteId, id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'execution_sortie',
          id,
          { dossierId, mode: demande.modeSortie },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(execution)],
        );
        return { execution, rejouee: false };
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
  ): Promise<ExecutionSortieActe> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ex = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(ex['statut']) !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un brouillon peut être soumis.');
      }
      await client.query(
        `UPDATE sortie.execution_sortie
         SET statut = 'SOUMISE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'execution_sortie',
        id,
        { statut: 'BROUILLON' },
        { statut: 'SOUMISE' },
        contexte,
        'Soumission exécution',
      );
      const ref = apres.numero ?? apres.identifiantProvisoire ?? id.slice(0, 8);
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'sortie:valider',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Exécution de sortie à valider (DAF)',
        message: `L’exécution « ${ref} » a été soumise et attend la validation DAF.`,
        objetType: 'execution_sortie',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`execution-sortie:soumettre:${id}`),
      });
      return apres;
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<ExecutionSortieActe> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ex = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(ex['statut']) !== 'SOUMISE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une exécution soumise peut être validée.');
      }
      if (String(ex['initie_par']) === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'Vous avez lancé cette sortie : une autre personne (administrateur ou comptable) doit la valider.',
          { regle: 'RG-DRT-01' },
        );
      }
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const dateSortie =
        ex['date_sortie'] instanceof Date
          ? ex['date_sortie'].toISOString().slice(0, 10)
          : jour(ex['date_sortie']);
      const annee = dateSortie.slice(0, 4);
      const seqExs = await this.numeros.prochain(client, entiteId, 'EXS', annee);
      const seqOso = await this.numeros.prochain(client, entiteId, 'OSO', annee);
      const numero = `EXS-${entite.rows[0]!.code}-${annee}-${seqExs.padStart(6, '0')}`;
      const ordre = `OSO-${entite.rows[0]!.code}-${annee}-${seqOso.padStart(6, '0')}`;

      const lignes = await client.query<{ bien_id: string; ligne_dossier_id: string }>(
        `SELECT bien_id, ligne_dossier_id FROM sortie.ligne_execution_sortie WHERE execution_id = $1`,
        [id],
      );
      await controlerDomanialite(
        client,
        String(ex['mode_sortie']),
        lignes.rows.map((l) => l.bien_id),
      );
      await controlerRegimeDetention(
        client,
        String(ex['mode_sortie']),
        lignes.rows.map((l) => l.bien_id),
      );
      for (const l of lignes.rows) {
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'SORTI', mode_sortie = $2, date_sortie = $3::date,
               statut_avant_proposition = NULL,
               modifie_par = $4, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [l.bien_id, String(ex['mode_sortie']), dateSortie, utilisateurId],
        );
        await client.query(
          `UPDATE sortie.ligne_dossier_sortie SET statut_ligne = 'SORTIE', modifie_par = $2, modifie_le = now()
           WHERE id = $1`,
          [l.ligne_dossier_id, utilisateurId],
        );
        // Amortissement jusqu'à la date de sortie, avant l'arrêt du plan et l'écriture de sortie.
        const dote = await this.dotations.doterJusquALaSortie(
          client,
          entiteId,
          l.bien_id,
          dateSortie,
          utilisateurId,
        );
        if (dote > 0) {
          await client.query(
            `UPDATE sortie.ligne_execution_sortie
             SET cumul_amortissements = least(valeur_brute, cumul_amortissements + $3::numeric),
                 vnc_sortie = greatest(0, vnc_sortie - $3::numeric)
             WHERE execution_id = $1 AND bien_id = $2`,
            [id, l.bien_id, dote.toFixed(2)],
          );
        }
        await client.query(
          `UPDATE comptabilite.plan_amortissement
           SET statut = 'ARRETE', date_arret = $2::date, courant = false,
               modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE bien_id = $1 AND courant AND statut = 'ACTIF'`,
          [l.bien_id, dateSortie, utilisateurId],
        );
      }

      // SOR-04 / CPT-05 : sortie de l'actif, produit de cession et solde des subventions (D 14x / C 799).
      const detail = await client.query<{
        bien_id: string;
        categorie_id: string;
        code_bien: string;
        libelle: string;
        valeur_brute: string;
        cumul_amortissements: string;
        vnc_sortie: string;
        prix_cession: string;
      }>(
        `SELECT l.bien_id, b.categorie_id, b.code_bien, b.libelle, l.valeur_brute::text,
                l.cumul_amortissements::text, l.vnc_sortie::text, l.prix_cession::text
         FROM sortie.ligne_execution_sortie l JOIN patrimoine.bien b ON b.id = l.bien_id
         WHERE l.execution_id = $1`,
        [id],
      );
      for (const d of detail.rows) {
        if (Number(d.valeur_brute) <= 0) continue;
        const commun = {
          entiteId,
          categorieId: d.categorie_id,
          bienId: d.bien_id,
          dateComptable: dateSortie,
          sourceType: 'EXECUTION_SORTIE',
          sourceId: id,
          libelle: `${d.code_bien} ${d.libelle}`,
          utilisateurId,
        };
        await this.ecritures.generer(client, {
          ...commun,
          evenement: 'SORTIE',
          montants: {
            VALEUR_ORIGINE: d.valeur_brute,
            CUMUL_AMORTISSEMENTS: (Number(d.valeur_brute) - Number(d.vnc_sortie)).toFixed(2),
            VNC: d.vnc_sortie,
          },
        });
        if (Number(d.prix_cession) > 0) {
          // CPT-05 : prix_cession est saisi hors taxes ; aucune TVA collectée n'est encore captée sur
          // le dossier de sortie, donc PRIX_CESSION_TTC = PRIX_CESSION (TVA_COLLECTEE nulle, ligne ignorée).
          await this.ecritures.generer(client, {
            ...commun,
            evenement: 'PRODUIT_CESSION',
            montants: { PRIX_CESSION: d.prix_cession, PRIX_CESSION_TTC: d.prix_cession },
            tiers: { ACQUEREUR: ex['tiers'] != null ? String(ex['tiers']).slice(0, 100) : null },
          });
        }
        await this.ecritures.reprendreSubventions(client, { ...commun, dotation: null });
      }

      await client.query(
        `UPDATE sortie.execution_sortie
         SET statut = 'VALIDEE', numero = $2, numero_ordre_sortie = $3,
             valide_par = $4, valide_le = now(), modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, ordre, utilisateurId],
      );

      const restant = await client.query(
        `SELECT 1 FROM sortie.ligne_dossier_sortie
         WHERE dossier_id = $1 AND statut_ligne = 'REFORMEE' LIMIT 1`,
        [String(ex['dossier_id'])],
      );
      if (!restant.rows[0]) {
        await client.query(
          `UPDATE sortie.dossier_sortie
           SET statut = 'EXECUTE', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [String(ex['dossier_id']), utilisateurId],
        );
      }

      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'execution_sortie',
        id,
        { statut: 'SOUMISE' },
        { statut: 'VALIDEE', numero, ordre },
        contexte,
        'Validation exécution sortie',
      );
      const initiateurId = String(ex['initie_par']);
      if (initiateurId !== utilisateurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: initiateurId,
          typeEvenement: 'TRAITEMENT_TERMINE',
          titre: 'Exécution de sortie validée',
          message: `L’exécution « ${numero} » (ordre « ${ordre} ») est validée. Les biens sont SORTI.`,
          objetType: 'execution_sortie',
          objetId: id,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`execution-sortie:valider:${id}:${initiateurId}`),
        });
      }
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:lire',
        exclusIds: [utilisateurId, initiateurId],
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Sortie enregistrée',
        message: `L’exécution « ${numero} » est validée. Consultez la rubrique Sorties.`,
        objetType: 'execution_sortie',
        objetId: id,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`execution-sortie:valider:${id}`),
      });
      return apres;
    });
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM sortie.execution_sortie WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exécution introuvable.');
    const ex = r.rows[0] as Record<string, unknown>;
    if (Number(ex['version']) !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return ex;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<ExecutionSortieActe> {
    const r = await client.query(`SELECT * FROM sortie.execution_sortie WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exécution introuvable.');
    const row = r.rows[0] as Record<string, unknown>;
    const lignes = await client.query<{ ligne_dossier_id: string; bien_id: string; vnc_sortie: string }>(
      `SELECT ligne_dossier_id, bien_id, vnc_sortie::text FROM sortie.ligne_execution_sortie WHERE execution_id = $1`,
      [id],
    );
    const statutDb = String(row['statut']);
    const statutApi =
      statutDb === 'SOUMISE'
        ? ('SOUMISE' as const)
        : statutDb === 'VALIDEE'
          ? ('VALIDEE' as const)
          : statutDb === 'REJETEE'
            ? ('REJETEE' as const)
            : ('BROUILLON' as const);
    return {
      id,
      entiteId,
      dossierSortieId: String(row['dossier_id']),
      numero: row['numero'] != null ? String(row['numero']) : null,
      identifiantProvisoire: `PROV-EXS-${id.slice(0, 8)}`,
      statut: statutApi,
      initiateurId: String(row['initie_par']),
      modeSortie: row['mode_sortie'] as ExecutionSortieActe['modeSortie'],
      dateSortie: jour(row['date_sortie']),
      ...(row['tiers'] ? { tiers: String(row['tiers']) } : {}),
      ...(row['acte_numero'] ? { referenceActe: String(row['acte_numero']) } : {}),
      ...(row['prix_global'] != null ? { prixGlobalHt: String(row['prix_global']) } : {}),
      devise: 'XOF',
      ligneIds: lignes.rows.map((l) => l.ligne_dossier_id),
      version: Number(row['version'] ?? 1),
      ...(row['cree_le'] instanceof Date ? { creeLe: row['cree_le'].toISOString() } : {}),
      ...(row['cree_par'] ? { creePar: String(row['cree_par']) } : {}),
    };
  }
}
