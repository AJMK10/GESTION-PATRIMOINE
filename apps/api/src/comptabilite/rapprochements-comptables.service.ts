import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { RapprochementComptable, TacheAsynchrone } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { jour } from '../socle/jour.js';

/** Rapprochement immobilisations / balance (US-059 T1). */
@Injectable()
export class RapprochementsComptablesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lire(entiteId: string, id: string): Promise<RapprochementComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.rapprochement_comptable WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Rapprochement introuvable.');
      return mapRapprochement(client, r.rows[0]! as Record<string, unknown>);
    });
  }

  async lancer(
    entiteId: string,
    utilisateurId: string,
    exerciceId: string,
    dateArrete: string,
    balanceCsv: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
    campagneInventaireId?: string,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ exerciceId, dateArrete, balanceCsv, campagneInventaireId }))
      .digest('hex');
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
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/rapprochements-comptables',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const exercice = await client.query(
          `SELECT id FROM comptabilite.exercice WHERE entite_id = $1 AND id = $2`,
          [entiteId, exerciceId],
        );
        if (!exercice.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exercice introuvable.');

        const balance = parserBalanceCsv(balanceCsv);
        if (balance.size === 0) {
          throw new ErreurMetier('FICHIER_REFUSE', 'Balance vide ou illisible.', { regle: 'FICHIER_REFUSE' });
        }

        const soldesSigp = await client.query<{ compte: string; solde: string }>(
          `SELECT compte, sum(debit - credit)::text AS solde
           FROM comptabilite.ligne_ecriture
           WHERE entite_id = $1
           GROUP BY compte`,
          [entiteId],
        );
        const mapSigp = new Map(soldesSigp.rows.map((r) => [r.compte, r.solde]));
        const comptes = new Set([...mapSigp.keys(), ...balance.keys()]);

        let nbEcartsPhysiques = 0;
        if (campagneInventaireId) {
          const camp = await client.query(
            `SELECT id FROM inventaire.campagne WHERE entite_id = $1 AND id = $2`,
            [entiteId, campagneInventaireId],
          );
          if (!camp.rows[0])
            throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Campagne inventaire introuvable.');
          const ecarts = await client.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM inventaire.ecart_inventaire
             WHERE campagne_id = $1 AND statut IN ('OUVERT', 'PROPOSE')`,
            [campagneInventaireId],
          );
          nbEcartsPhysiques = Number(ecarts.rows[0]?.n ?? 0);
        }

        const id = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.rapprochement_comptable
             (id, entite_id, exercice_id, date_arrete, statut, initie_par, cree_par,
              campagne_inventaire_id, nb_ecarts_physiques)
           VALUES ($1,$2,$3,$4::date,'EN_COURS',$5,$5,$6,$7)`,
          [
            id,
            entiteId,
            exerciceId,
            dateArrete,
            utilisateurId,
            campagneInventaireId ?? null,
            nbEcartsPhysiques,
          ],
        );

        for (const compte of comptes) {
          const soldeSigp = mapSigp.get(compte) ?? '0';
          const soldeBalance = balance.get(compte) ?? '0';
          await client.query(
            `INSERT INTO comptabilite.ligne_rapprochement
               (entite_id, rapprochement_id, compte, solde_sigp, solde_balance, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [entiteId, id, compte, soldeSigp, soldeBalance, utilisateurId],
          );
        }

        const tacheId = randomUUID();
        const maintenant = new Date().toISOString();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, resultat, demande_par, demarre_le, termine_le)
           VALUES ($1,$2,'RAPPROCHEMENT_COMPTABLE',$3::jsonb,'TERMINEE',100,$4::jsonb,$5,now(),now())`,
          [
            tacheId,
            entiteId,
            JSON.stringify({ rapprochementId: id }),
            JSON.stringify({
              ressourceType: 'rapprochement_comptable',
              ressourceId: id,
              lien: `/api/v1/rapprochements-comptables/${id}`,
            }),
            utilisateurId,
          ],
        );
        const tache: TacheAsynchrone = {
          id: tacheId,
          type: 'RAPPROCHEMENT_COMPTABLE',
          statut: 'TERMINEE',
          progression: 100,
          entiteId,
          demandeurId: utilisateurId,
          creeLe: maintenant,
          debuteLe: maintenant,
          termineLe: maintenant,
          resultat: {
            ressourceType: 'rapprochement_comptable',
            ressourceId: id,
            lien: `/api/v1/rapprochements-comptables/${id}`,
          },
        };
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'rapprochement_comptable',
          id,
          { exerciceId, dateArrete, nbComptes: comptes.size, campagneInventaireId, nbEcartsPhysiques },
          contexte,
        );
        return { tache, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async justifier(
    entiteId: string,
    id: string,
    compte: string,
    version: number,
    utilisateurId: string,
    justification: string,
    contexte: ContexteTrace,
  ): Promise<RapprochementComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number }>(
        `SELECT statut, version FROM comptabilite.rapprochement_comptable WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Rapprochement introuvable.');
      if (r.rows[0]!.statut !== 'EN_COURS' && r.rows[0]!.statut !== 'REJETE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Justification impossible dans cet état.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      if (r.rows[0]!.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      const ligne = await client.query(
        `UPDATE comptabilite.ligne_rapprochement
         SET justification = $1, modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE rapprochement_id = $3 AND compte = $4
         RETURNING id`,
        [justification, utilisateurId, id, compte],
      );
      if (!ligne.rows[0])
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Compte introuvable dans le rapprochement.');
      await client.query(
        `UPDATE comptabilite.rapprochement_comptable
         SET statut = 'EN_COURS', modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'rapprochement_comptable',
        id,
        { compte },
        { justification },
        contexte,
        'Justification écart',
      );
      return mapRapprochement(
        client,
        (await client.query(`SELECT * FROM comptabilite.rapprochement_comptable WHERE id = $1`, [id]))
          .rows[0]! as Record<string, unknown>,
      );
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<RapprochementComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number }>(
        `SELECT statut, version FROM comptabilite.rapprochement_comptable WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Rapprochement introuvable.');
      if (r.rows[0]!.statut !== 'EN_COURS' && r.rows[0]!.statut !== 'REJETE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Soumission impossible.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      if (r.rows[0]!.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      const ouverts = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.ligne_rapprochement
         WHERE rapprochement_id = $1 AND ecart <> 0 AND (justification IS NULL OR btrim(justification) = '')`,
        [id],
      );
      if (Number(ouverts.rows[0]!.n) > 0) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Des écarts non justifiés subsistent.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      await client.query(
        `UPDATE comptabilite.rapprochement_comptable
         SET statut = 'SOUMIS', modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'rapprochement_comptable',
        id,
        { statut: r.rows[0]!.statut },
        { statut: 'SOUMIS' },
        contexte,
        'Soumission rapprochement',
      );
      return mapRapprochement(
        client,
        (await client.query(`SELECT * FROM comptabilite.rapprochement_comptable WHERE id = $1`, [id]))
          .rows[0]! as Record<string, unknown>,
      );
    });
  }

  async valider(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<RapprochementComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number; initie_par: string }>(
        `SELECT statut, version, initie_par FROM comptabilite.rapprochement_comptable
         WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Rapprochement introuvable.');
      if (r.rows[0]!.statut !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Validation impossible.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      if (r.rows[0]!.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      if (r.rows[0]!.initie_par === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le valideur doit être distinct de l’initiateur.', {
          regle: 'SEPARATION_DES_TACHES',
        });
      }
      await client.query(
        `UPDATE comptabilite.rapprochement_comptable
         SET statut = 'VALIDE', valide_par = $1, valide_le = now(), modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'rapprochement_comptable',
        id,
        { statut: 'SOUMIS' },
        { statut: 'VALIDE' },
        contexte,
        'Validation rapprochement',
      );
      return mapRapprochement(
        client,
        (await client.query(`SELECT * FROM comptabilite.rapprochement_comptable WHERE id = $1`, [id]))
          .rows[0]! as Record<string, unknown>,
      );
    });
  }

  async rejeter(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<RapprochementComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number }>(
        `SELECT statut, version FROM comptabilite.rapprochement_comptable WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Rapprochement introuvable.');
      if (r.rows[0]!.statut !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Rejet impossible.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      if (r.rows[0]!.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      await client.query(
        `UPDATE comptabilite.rapprochement_comptable
         SET statut = 'REJETE', modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'rapprochement_comptable',
        id,
        { statut: 'SOUMIS' },
        { statut: 'REJETE', motif },
        contexte,
        motif,
      );
      return mapRapprochement(
        client,
        (await client.query(`SELECT * FROM comptabilite.rapprochement_comptable WHERE id = $1`, [id]))
          .rows[0]! as Record<string, unknown>,
      );
    });
  }
}

async function mapRapprochement(
  client: import('pg').PoolClient,
  r: Record<string, unknown>,
): Promise<RapprochementComptable> {
  const lignes = await client.query<{
    compte: string;
    solde_sigp: string;
    solde_balance: string;
    ecart: string;
    justification: string | null;
  }>(
    `SELECT compte, solde_sigp::text, solde_balance::text, ecart::text, justification
     FROM comptabilite.ligne_rapprochement WHERE rapprochement_id = $1 ORDER BY compte`,
    [r['id']],
  );
  const statutDb = String(r['statut']);
  const statutApi =
    statutDb === 'SOUMIS' || statutDb === 'VALIDE' || statutDb === 'REJETE' || statutDb === 'EN_COURS'
      ? (statutDb as RapprochementComptable['statut'])
      : ('EN_COURS' as const);
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    exerciceId: String(r['exercice_id']),
    dateArrete:
      r['date_arrete'] instanceof Date ? r['date_arrete'].toISOString().slice(0, 10) : jour(r['date_arrete']),
    statut: statutApi,
    version: Number(r['version'] ?? 0),
    ...(r['campagne_inventaire_id'] != null
      ? { campagneInventaireId: String(r['campagne_inventaire_id']) }
      : {}),
    ...(r['nb_ecarts_physiques'] != null ? { nbEcartsPhysiques: Number(r['nb_ecarts_physiques']) } : {}),
    lignes: lignes.rows.map((l) => ({
      compte: l.compte,
      soldeSigp: l.solde_sigp,
      soldeBalance: l.solde_balance,
      ecart: l.ecart,
      ...(l.justification != null ? { justification: l.justification } : {}),
    })),
  };
}

/** CSV : compte;solde (en-tête optionnel). */
function parserBalanceCsv(texte: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trim();
    if (!ligne) continue;
    const parties = ligne.split(/[;,]/);
    if (parties.length < 2) continue;
    const compte = parties[0]!.trim();
    const solde = parties[1]!.trim().replace(/\s/g, '').replace(',', '.');
    if (!compte || /compte/i.test(compte)) continue;
    if (!/^-?\d+(\.\d+)?$/.test(solde)) continue;
    map.set(compte, Number(solde).toFixed(2));
  }
  return map;
}
