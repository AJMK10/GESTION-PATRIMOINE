import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  ControleLotExport,
  CreationLotExport,
  LotExport,
  PageLotExport,
  TacheAsynchrone,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import {
  encoderFec,
  ErreurExportFec,
  genererFec,
  type LigneEcritureFec,
  nomFichierFec,
} from './export-fec.js';

/** Lots d'export ERP (US-057 T1). */
@Injectable()
export class LotsExportService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageLotExport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.lot_export WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT l.*,
                coalesce((SELECT min(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_debut,
                coalesce((SELECT max(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_fin
         FROM comptabilite.lot_export l
         WHERE l.entite_id = $1
         ORDER BY l.cree_le DESC
         LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => mapLot(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<LotExport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT l.*,
                coalesce((SELECT min(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_debut,
                coalesce((SELECT max(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_fin
         FROM comptabilite.lot_export l
         WHERE l.entite_id = $1 AND l.id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot d’export introuvable.');
      return mapLot(r.rows[0]! as Record<string, unknown>);
    });
  }

  async generer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationLotExport,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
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
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/lots-export',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        if (demande.dateFin < demande.dateDebut) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'dateFin doit être ≥ dateDebut.');
        }
        const ecritures = await client.query<{ id: string; debit: string; credit: string }>(
          `SELECT e.id,
                  coalesce((SELECT sum(l.debit) FROM comptabilite.ligne_ecriture l WHERE l.ecriture_id = e.id), 0)::text AS debit,
                  coalesce((SELECT sum(l.credit) FROM comptabilite.ligne_ecriture l WHERE l.ecriture_id = e.id), 0)::text AS credit
           FROM comptabilite.ecriture e
           WHERE e.entite_id = $1
             AND e.statut = 'VALIDEE'
             AND e.lot_export_id IS NULL
             AND e.date_comptable BETWEEN $2::date AND $3::date
             AND ($4::text[] IS NULL OR e.journal = ANY ($4::text[]))
             AND (
               e.statut_integration = 'GENERE'
               OR ($5 AND e.statut_integration = 'REJETE')
             )
           ORDER BY e.date_comptable, e.numero
           FOR UPDATE`,
          [
            entiteId,
            demande.dateDebut,
            demande.dateFin,
            demande.journaux?.length ? demande.journaux : null,
            demande.inclureEcrituresRejetees === true,
          ],
        );
        if (ecritures.rows.length === 0) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Aucune écriture à exporter sur la période.');
        }
        let totalDebit = 0;
        let totalCredit = 0;
        for (const e of ecritures.rows) {
          totalDebit += Number(e.debit);
          totalCredit += Number(e.credit);
        }
        if (Math.abs(totalDebit - totalCredit) > 0.001) {
          throw new ErreurMetier('ECRITURE_DESEQUILIBREE', 'Le lot n’est pas équilibré.', {
            regle: 'ECRITURE_DESEQUILIBREE',
          });
        }
        const entite = await client.query<{ code: string }>(
          `SELECT code FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const annee = demande.dateDebut.slice(0, 4);
        const seq = await this.numeros.prochain(client, entiteId, 'LOT_EXPORT', annee);
        const numero = `LEX-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
        const lotId = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.lot_export
             (id, entite_id, numero, format, cle_idempotence, statut, nb_ecritures, total_debit, total_credit, cree_par)
           VALUES ($1,$2,$3,'CSV',$4,'GENERE',$5,$6,$7,$8)`,
          [
            lotId,
            entiteId,
            numero,
            cleIdempotence,
            ecritures.rows.length,
            totalDebit.toFixed(2),
            totalCredit.toFixed(2),
            utilisateurId,
          ],
        );
        const ids = ecritures.rows.map((e) => e.id);
        await client.query(
          `UPDATE comptabilite.ecriture
           SET lot_export_id = $1, statut_integration = 'GENERE', modifie_par = $2, modifie_le = now()
           WHERE id = ANY ($3::uuid[])`,
          [lotId, utilisateurId, ids],
        );

        const tacheId = randomUUID();
        const maintenant = new Date().toISOString();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, resultat, demande_par, demarre_le, termine_le)
           VALUES ($1,$2,'EXPORT_COMPTABLE',$3::jsonb,'TERMINEE',100,$4::jsonb,$5,now(),now())`,
          [
            tacheId,
            entiteId,
            JSON.stringify({ lotExportId: lotId, dateDebut: demande.dateDebut, dateFin: demande.dateFin }),
            JSON.stringify({
              ressourceType: 'lot_export',
              ressourceId: lotId,
              lien: `/api/v1/lots-export/${lotId}`,
            }),
            utilisateurId,
          ],
        );
        const tache: TacheAsynchrone = {
          id: tacheId,
          type: 'EXPORT_COMPTABLE',
          statut: 'TERMINEE',
          progression: 100,
          entiteId,
          demandeurId: utilisateurId,
          creeLe: maintenant,
          debuteLe: maintenant,
          termineLe: maintenant,
          resultat: {
            ressourceType: 'lot_export',
            ressourceId: lotId,
            lien: `/api/v1/lots-export/${lotId}`,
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
          'lot_export',
          lotId,
          { numero, nb: ecritures.rows.length },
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

  async telechargerCsv(entiteId: string, id: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await client.query<{ numero: string }>(
        `SELECT numero FROM comptabilite.lot_export WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!lot.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot d’export introuvable.');
      const lignes = await client.query<{
        numero: string;
        date_comptable: Date;
        journal: string;
        libelle: string;
        compte: string;
        debit: string;
        credit: string;
      }>(
        `SELECT e.numero, e.date_comptable, e.journal, coalesce(l.libelle, e.libelle) AS libelle,
                l.compte, l.debit::text, l.credit::text
         FROM comptabilite.ecriture e
         JOIN comptabilite.ligne_ecriture l ON l.ecriture_id = e.id
         WHERE e.entite_id = $1 AND e.lot_export_id = $2
         ORDER BY e.date_comptable, e.numero, l.rang`,
        [entiteId, id],
      );
      const contenu = [
        'numero;date_comptable;journal;compte;libelle;debit;credit',
        ...lignes.rows.map((r) =>
          [
            csv(r.numero),
            csv(r.date_comptable instanceof Date ? r.date_comptable.toISOString().slice(0, 10) : ''),
            csv(r.journal),
            csv(r.compte),
            csv(r.libelle),
            csv(r.debit),
            csv(r.credit),
          ].join(';'),
        ),
      ].join('\n');
      return { nomFichier: `${lot.rows[0]!.numero}.csv`, contenu: `${contenu}\n` };
    });
  }

  /** Fichier FEC du lot (Sage 100 via son modèle d'import FEC, autres logiciels comptables). */
  async telechargerFec(
    entiteId: string,
    id: string,
    options: { longueurCompte?: number; separateur: 'TAB' | 'PIPE'; encodage: 'UTF8' | 'ANSI' },
  ): Promise<{ nomFichier: string; contenu: Buffer }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await client.query<{ numero: string; entite_code: string; devise_tenue: string }>(
        `SELECT l.numero, e.code AS entite_code, e.devise_tenue
         FROM comptabilite.lot_export l
         JOIN referentiel.entite e ON e.id = l.entite_id
         WHERE l.entite_id = $1 AND l.id = $2`,
        [entiteId, id],
      );
      const entete = lot.rows[0];
      if (!entete) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot d’export introuvable.');
      const lignes = await client.query<LigneEcritureFec>(
        `SELECT e.journal, e.numero,
                to_char(e.date_comptable, 'YYYY-MM-DD') AS date_comptable,
                l.compte, l.code_tiers,
                coalesce(l.libelle, e.libelle) AS libelle,
                l.debit::text, l.credit::text,
                to_char(e.cree_le, 'YYYY-MM-DD') AS date_validation,
                e.devise
         FROM comptabilite.ecriture e
         JOIN comptabilite.ligne_ecriture l ON l.ecriture_id = e.id
         WHERE e.entite_id = $1 AND e.lot_export_id = $2
         ORDER BY e.date_comptable, e.numero, l.rang`,
        [entiteId, id],
      );
      if (lignes.rows.length === 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le lot ne contient aucune écriture.');
      }
      try {
        const texteFec = genererFec(lignes.rows, {
          deviseTenue: entete.devise_tenue,
          separateur: options.separateur,
          ...(options.longueurCompte ? { longueurCompte: options.longueurCompte } : {}),
        });
        const derniereDate = lignes.rows.at(-1)!.date_comptable;
        return {
          nomFichier: nomFichierFec(`${entete.entite_code}-${entete.numero}`, derniereDate),
          contenu: encoderFec(texteFec, options.encodage),
        };
      } catch (erreur) {
        if (erreur instanceof ErreurExportFec) throw new ErreurMetier('REQUETE_INVALIDE', erreur.message);
        throw erreur;
      }
    });
  }

  async controler(entiteId: string, id: string): Promise<ControleLotExport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await client.query<{ total_debit: string; total_credit: string }>(
        `SELECT total_debit::text, total_credit::text FROM comptabilite.lot_export WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!lot.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot d’export introuvable.');
      const totalDebit = lot.rows[0]!.total_debit;
      const totalCredit = lot.rows[0]!.total_credit;
      return {
        equilibre: totalDebit === totalCredit,
        totalDebit,
        totalCredit,
        devise: 'XOF',
        anomalies: totalDebit === totalCredit ? [] : [{ message: 'Totaux débit / crédit déséquilibrés.' }],
      };
    });
  }

  async transmettre(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    canal: 'DEPOT_FICHIER' | 'TELECHARGEMENT_ERP',
    contexte: ContexteTrace,
  ): Promise<LotExport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number }>(
        `SELECT statut, version FROM comptabilite.lot_export WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot d’export introuvable.');
      if (r.rows[0]!.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      if (r.rows[0]!.statut !== 'GENERE' && r.rows[0]!.statut !== 'TRANSMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Transmission impossible.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      await client.query(
        `UPDATE comptabilite.lot_export
         SET statut = 'TRANSMIS', transmis_le = now(), nb_transmissions = nb_transmissions + 1,
             modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await client.query(
        `UPDATE comptabilite.ecriture
         SET statut_integration = 'TRANSMIS', modifie_par = $1, modifie_le = now()
         WHERE lot_export_id = $2`,
        [utilisateurId, id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'lot_export',
        id,
        { statut: r.rows[0]!.statut },
        { statut: 'TRANSMIS', canal },
        contexte,
        'Transmission lot export',
      );
      const apres = await client.query(
        `SELECT l.*,
                coalesce((SELECT min(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_debut,
                coalesce((SELECT max(e.date_comptable) FROM comptabilite.ecriture e WHERE e.lot_export_id = l.id), l.cree_le::date) AS date_fin
         FROM comptabilite.lot_export l WHERE l.id = $1`,
        [id],
      );
      return mapLot(apres.rows[0]! as Record<string, unknown>);
    });
  }
}

function mapLot(r: Record<string, unknown>): LotExport {
  const date = (v: unknown): string =>
    v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    numero: String(r['numero']),
    dateDebut: date(r['date_debut']),
    dateFin: date(r['date_fin']),
    format: 'CSV_NORME',
    nombreEcritures: Number(r['nb_ecritures']),
    totalDebit: String(r['total_debit']),
    totalCredit: String(r['total_credit']),
    statut: r['statut'] as LotExport['statut'],
    version: Number(r['version'] ?? 0),
    ...(r['motif_rejet'] != null ? { motifRejet: String(r['motif_rejet']) } : {}),
  };
}

function csv(valeur: string): string {
  if (/[;"\n]/.test(valeur)) return `"${valeur.replaceAll('"', '""')}"`;
  return valeur;
}
