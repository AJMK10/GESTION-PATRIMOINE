import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CommissionReforme, CreationCommissionReforme, PageCommissionReforme } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

/** Commissions de réforme (US-081). */
@Injectable()
export class CommissionsReformeService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageCommissionReforme> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM sortie.commission_reforme WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM sortie.commission_reforme
         WHERE entite_id = $1
         ORDER BY active DESC, code
         LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      const donnees: CommissionReforme[] = [];
      for (const r of rows.rows) {
        donnees.push(await this.mapCommission(client, r as Record<string, unknown>));
      }
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  async lire(entiteId: string, id: string): Promise<CommissionReforme> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.commission_reforme WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Commission introuvable.');
      return this.mapCommission(client, r.rows[0]! as Record<string, unknown>);
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationCommissionReforme,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ commission: CommissionReforme; rejouee: boolean }> {
    this.validerMembres(demande.membres);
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
        return { commission: ligne.reponse as CommissionReforme, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/commissions-reforme',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const id = randomUUID();
        const code = await this.genererCode(client, entiteId);
        const quorum = Math.max(2, Math.ceil(demande.membres.length / 2));
        const dateDebut = demande.dateSeance ?? new Date().toISOString().slice(0, 10);
        await client.query(
          `INSERT INTO sortie.commission_reforme
             (id, entite_id, code, libelle, quorum, date_debut_mandat, active, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,$6::date,true,$7,1)`,
          [id, entiteId, code, demande.libelle.trim(), quorum, dateDebut, utilisateurId],
        );
        await this.insererMembres(client, entiteId, id, demande.membres, utilisateurId);
        const vue = await this.mapCommission(
          client,
          (await client.query(`SELECT * FROM sortie.commission_reforme WHERE id = $1`, [id]))
            .rows[0]! as Record<string, unknown>,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(vue)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'commission_reforme',
          id,
          { code, libelle: demande.libelle },
          contexte,
        );
        return { commission: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: CreationCommissionReforme,
    contexte: ContexteTrace,
  ): Promise<CommissionReforme> {
    this.validerMembres(demande.membres);
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ version: number; active: boolean }>(
        `SELECT version, active FROM sortie.commission_reforme WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!avant.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Commission introuvable.');
      if (Number(avant.rows[0].version) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      const quorum = Math.max(2, Math.ceil(demande.membres.length / 2));
      await client.query(
        `UPDATE sortie.commission_reforme
         SET libelle = $2, quorum = $3,
             date_debut_mandat = COALESCE($4::date, date_debut_mandat),
             modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, demande.libelle.trim(), quorum, demande.dateSeance ?? null, utilisateurId],
      );
      await client.query(`DELETE FROM sortie.membre_commission_reforme WHERE commission_id = $1`, [id]);
      await this.insererMembres(client, entiteId, id, demande.membres, utilisateurId);
      const vue = await this.lire(entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'commission_reforme',
        id,
        { version: versionAttendue },
        { libelle: demande.libelle, quorum },
        contexte,
        'Modification commission réforme',
      );
      return vue;
    });
  }

  private validerMembres(membres: { agentId: string; role: 'PRESIDENT' | 'SECRETAIRE' | 'MEMBRE' }[]): void {
    if (!membres?.length) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un membre est requis.');
    }
    const presidents = membres.filter((m) => m.role === 'PRESIDENT');
    const secretaires = membres.filter((m) => m.role === 'SECRETAIRE');
    if (presidents.length !== 1) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Un seul président est obligatoire.');
    }
    if (secretaires.length !== 1) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Un seul secrétaire est obligatoire.');
    }
    const ids = new Set(membres.map((m) => m.agentId));
    if (ids.size !== membres.length) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Un agent ne peut figurer qu’une fois.');
    }
  }

  private async genererCode(client: PoolClient, entiteId: string): Promise<string> {
    const n = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM sortie.commission_reforme WHERE entite_id = $1`,
      [entiteId],
    );
    return `COM-REF-${String(Number(n.rows[0]!.n) + 1).padStart(3, '0')}`;
  }

  private async insererMembres(
    client: PoolClient,
    entiteId: string,
    commissionId: string,
    membres: CreationCommissionReforme['membres'],
    utilisateurId: string,
  ): Promise<void> {
    for (const m of membres) {
      const agent = await client.query<{ nom: string; prenoms: string }>(
        `SELECT nom, prenoms FROM referentiel.agent WHERE entite_id = $1 AND id = $2`,
        [entiteId, m.agentId],
      );
      if (!agent.rows[0]) {
        throw new ErreurMetier('REQUETE_INVALIDE', `Agent ${m.agentId} introuvable.`);
      }
      const user = await client.query<{ id: string }>(
        `SELECT id FROM identite.utilisateur WHERE agent_id = $1 AND entite_rattachement_id = $2`,
        [m.agentId, entiteId],
      );
      if (user.rows[0]) {
        await client.query(
          `INSERT INTO sortie.membre_commission_reforme
             (id, entite_id, commission_id, utilisateur_id, role, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), entiteId, commissionId, user.rows[0].id, m.role, utilisateurId],
        );
      } else {
        await client.query(
          `INSERT INTO sortie.membre_commission_reforme
             (id, entite_id, commission_id, nom_externe, qualite_externe, role, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            randomUUID(),
            entiteId,
            commissionId,
            `${agent.rows[0].prenoms} ${agent.rows[0].nom}`.trim(),
            m.role,
            m.role,
            utilisateurId,
          ],
        );
      }
    }
  }

  private async mapCommission(client: PoolClient, r: Record<string, unknown>): Promise<CommissionReforme> {
    const id = String(r['id']);
    const membres = await client.query<{
      utilisateur_id: string | null;
      role: string;
      agent_id: string | null;
      nom_externe: string | null;
    }>(
      `SELECT m.utilisateur_id, m.role, u.agent_id, m.nom_externe
       FROM sortie.membre_commission_reforme m
       LEFT JOIN identite.utilisateur u ON u.id = m.utilisateur_id
       WHERE m.commission_id = $1
       ORDER BY CASE m.role WHEN 'PRESIDENT' THEN 0 WHEN 'SECRETAIRE' THEN 1 ELSE 2 END`,
      [id],
    );
    const mapped = [];
    for (const m of membres.rows) {
      if (m.agent_id) {
        mapped.push({
          agentId: m.agent_id,
          role: m.role as 'PRESIDENT' | 'SECRETAIRE' | 'MEMBRE',
        });
      } else if (m.nom_externe) {
        // Membre externe sans compte : exposé via un agent factice si possible, sinon ignoré côté contrat.
        continue;
      }
    }
    return {
      id,
      entiteId: String(r['entite_id']),
      libelle: String(r['libelle']),
      membres: mapped,
      statut: r['active'] ? 'ACTIF' : 'INACTIF',
      version: Math.max(1, Number(r['version'] ?? 1)),
      ...(r['date_debut_mandat'] instanceof Date
        ? { dateSeance: r['date_debut_mandat'].toISOString().slice(0, 10) }
        : {}),
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }
}
