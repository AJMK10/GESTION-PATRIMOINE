import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  ClotureAnnuelle,
  CreationExercice,
  DemandeReouverture,
  Exercice,
  PageExercice,
  PagePeriode,
  Periode,
  TacheAsynchrone,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';

/** Exercices et périodes (US-050 / US-058). */
@Injectable()
export class ExercicesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lister(entiteId: string, page: number, taille: number, statut?: string): Promise<PageExercice> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      let filtre = 'entite_id = $1';
      if (statut) {
        vals.push(statut);
        filtre += ` AND statut = $${vals.length}`;
      }
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.exercice WHERE ${filtre}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT e.*, (SELECT count(*) FROM comptabilite.periode p WHERE p.exercice_id = e.id) AS nb
         FROM comptabilite.exercice e
         WHERE ${filtre}
         ORDER BY e.annee DESC
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => mapExercice(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Exercice> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationExercice,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ exercice: Exercice; rejouee: boolean }> {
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
        return { exercice: ligne.reponse as Exercice, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/exercices',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const annee = Number(demande.code);
        if (!Number.isInteger(annee) || annee < 1990 || annee > 2200) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'code exercice = année (ex. 2027).');
        }
        if (demande.dateDebut >= demande.dateFin) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'dateFin doit être postérieure à dateDebut.');
        }
        const doublon = await client.query(
          `SELECT 1 FROM comptabilite.exercice WHERE entite_id = $1 AND annee = $2`,
          [entiteId, annee],
        );
        if (doublon.rows[0]) throw new ErreurMetier('DOUBLON', `L’exercice ${annee} existe déjà.`);

        const ouverts = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM comptabilite.exercice WHERE entite_id = $1 AND statut = 'OUVERT'`,
          [entiteId],
        );
        if (Number(ouverts.rows[0]!.n) >= 2) {
          throw new ErreurMetier('TROP_D_EXERCICES_OUVERTS', 'Deux exercices ouverts au maximum.');
        }

        const id = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.exercice
             (id, entite_id, annee, date_debut, date_fin, statut, cree_par, version)
           VALUES ($1,$2,$3,$4::date,$5::date,'OUVERT',$6,1)`,
          [id, entiteId, annee, demande.dateDebut, demande.dateFin, utilisateurId],
        );

        const debut = new Date(`${demande.dateDebut}T00:00:00Z`);
        const fin = new Date(`${demande.dateFin}T00:00:00Z`);
        let numero = 1;
        let curseur = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth(), 1));
        while (curseur <= fin && numero <= 12) {
          const pDebut = curseur.toISOString().slice(0, 10);
          const prochain = new Date(Date.UTC(curseur.getUTCFullYear(), curseur.getUTCMonth() + 1, 0));
          let pFin = prochain.toISOString().slice(0, 10);
          if (pFin > demande.dateFin) pFin = demande.dateFin;
          if (pDebut < demande.dateDebut) {
            /* skip partial before start — use demande.dateDebut */
          }
          const debutEff = pDebut < demande.dateDebut ? demande.dateDebut : pDebut;
          if (debutEff <= pFin) {
            await client.query(
              `INSERT INTO comptabilite.periode
                 (id, entite_id, exercice_id, numero, date_debut, date_fin, statut, cree_par, version)
               VALUES ($1,$2,$3,$4,$5::date,$6::date,'OUVERTE',$7,1)`,
              [randomUUID(), entiteId, id, numero, debutEff, pFin, utilisateurId],
            );
            numero += 1;
          }
          curseur = new Date(Date.UTC(curseur.getUTCFullYear(), curseur.getUTCMonth() + 1, 1));
        }

        const vue = await this.vue(client, entiteId, id);
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(vue)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'exercice',
          id,
          { annee, periodes: numero - 1 },
          contexte,
        );
        return { exercice: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        if (
          erreur instanceof Error &&
          /ux_exercice_annee|ex_exercice_chevauchement|ex_periode_chevauchement/i.test(erreur.message)
        ) {
          throw new ErreurMetier('EXERCICE_CHEVAUCHEMENT', 'Chevauchement d’exercice ou de période.');
        }
        throw erreur;
      }
    });
  }

  async listerPeriodes(
    entiteId: string,
    page: number,
    taille: number,
    exerciceId?: string,
  ): Promise<PagePeriode> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      let filtre = 'entite_id = $1';
      if (exerciceId) {
        vals.push(exerciceId);
        filtre += ` AND exercice_id = $${vals.length}`;
      }
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.periode WHERE ${filtre}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT * FROM comptabilite.periode WHERE ${filtre}
         ORDER BY date_debut
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => mapPeriode(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async listerPeriodesExercice(entiteId: string, exerciceId: string): Promise<PagePeriode> {
    return this.listerPeriodes(entiteId, 1, 20, exerciceId);
  }

  /** US-058 T1 : clôture mensuelle. */
  async cloturerPeriode(
    entiteId: string,
    periodeId: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<Periode> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.periode WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, periodeId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Période introuvable.');
      const periode = r.rows[0] as Record<string, unknown>;
      if (Number(periode['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(periode['statut']) !== 'OUVERTE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une période ouverte peut être clôturée.');
      }
      const precedente = await client.query(
        `SELECT 1 FROM comptabilite.periode
         WHERE exercice_id = $1 AND numero = $2 AND statut <> 'CLOTUREE'`,
        [periode['exercice_id'], Number(periode['numero']) - 1],
      );
      if (Number(periode['numero']) > 1 && precedente.rows[0]) {
        throw new ErreurMetier('PERIODE_PRECEDENTE_OUVERTE', 'Clôturez d’abord la période précédente.', {
          regle: 'US-058',
        });
      }
      const enCours = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM mouvement.piece_mouvement
         WHERE entite_id = $1 AND date_effet BETWEEN $2::date AND $3::date
           AND statut IN ('SOUMIS', 'EN_VALIDATION')`,
        [entiteId, periode['date_debut'], periode['date_fin']],
      );
      if (Number(enCours.rows[0]!.n) > 0) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `${enCours.rows[0]!.n} pièce(s) de mouvement encore en cours sur la période.`,
        );
      }

      await client.query(
        `UPDATE comptabilite.periode
         SET statut = 'CLOTUREE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [periodeId, utilisateurId],
      );
      await client.query(
        `INSERT INTO comptabilite.evenement_cloture
           (id, entite_id, type_evenement, exercice_id, periode_id, statut, initie_par, cree_par)
         VALUES ($1,$2,'CLOTURE_MENSUELLE',$3,$4,'VALIDE',$5,$5)`,
        [randomUUID(), entiteId, periode['exercice_id'], periodeId, utilisateurId],
      );
      const apres = await client.query(`SELECT * FROM comptabilite.periode WHERE id = $1`, [periodeId]);
      const vue = mapPeriode(apres.rows[0]!);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'periode',
        periodeId,
        { statut: 'OUVERTE' },
        { statut: 'CLOTUREE' },
        contexte,
        'Clôture mensuelle',
      );
      return vue;
    });
  }

  /** US-058 : demande de réouverture d’une période clôturée (ROU). */
  async demanderReouverturePeriode(
    entiteId: string,
    periodeId: string,
    utilisateurId: string,
    motif: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ demande: DemandeReouverture; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify({ periodeId, motif })).digest('hex');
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
        return { demande: ligne.reponse as DemandeReouverture, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/periodes/{id}/reouvertures',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const r = await client.query(
          `SELECT * FROM comptabilite.periode WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
          [entiteId, periodeId],
        );
        if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Période introuvable.');
        const periode = r.rows[0] as Record<string, unknown>;
        if (String(periode['statut']) !== 'CLOTUREE') {
          throw new ErreurMetier('PERIODE_NON_CLOTUREE', 'Seule une période clôturée peut être rouverte.');
        }
        const enCours = await client.query(
          `SELECT 1 FROM comptabilite.evenement_cloture
           WHERE periode_id = $1 AND type_evenement = 'REOUVERTURE_PERIODE' AND statut = 'DEMANDE'`,
          [periodeId],
        );
        if (enCours.rows[0]) {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Une demande de réouverture est déjà en cours.');
        }
        const id = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.evenement_cloture
             (id, entite_id, type_evenement, exercice_id, periode_id, motif, statut, initie_par, cree_par, version)
           VALUES ($1,$2,'REOUVERTURE_PERIODE',$3,$4,$5,'DEMANDE',$6,$6,1)`,
          [id, entiteId, periode['exercice_id'], periodeId, motif, utilisateurId],
        );
        const demande = await this.vueReouverture(client, entiteId, id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'evenement_cloture',
          id,
          { type: 'REOUVERTURE_PERIODE', periodeId, motif },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(demande)],
        );
        return { demande, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async lireReouverture(entiteId: string, id: string): Promise<DemandeReouverture> {
    return this.base.avecEntites([entiteId], async (client) => this.vueReouverture(client, entiteId, id));
  }

  async validerReouverture(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<DemandeReouverture> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.evenement_cloture WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
      const ev = r.rows[0] as Record<string, unknown>;
      if (Number(ev['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(ev['statut']) !== 'DEMANDE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Demande déjà traitée.');
      }
      if (String(ev['type_evenement']) !== 'REOUVERTURE_PERIODE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Type de réouverture non supporté en T1.');
      }
      if (String(ev['initie_par']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le demandeur ne peut pas valider.', {
          regle: 'RG-DRT-01',
        });
      }
      const periodeId = String(ev['periode_id']);
      const periode = await client.query(`SELECT * FROM comptabilite.periode WHERE id = $1 FOR UPDATE`, [
        periodeId,
      ]);
      if (!periode.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Période introuvable.');
      if (String((periode.rows[0] as Record<string, unknown>)['statut']) !== 'CLOTUREE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'La période n’est plus clôturée.');
      }
      const annee = new Date().getUTCFullYear().toString();
      const seq = await this.numeros.prochain(client, entiteId, 'ROU', annee);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const numero = `ROU-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `UPDATE comptabilite.periode
         SET statut = 'OUVERTE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [periodeId, utilisateurId],
      );
      await client.query(
        `UPDATE comptabilite.evenement_cloture
         SET statut = 'VALIDE', valide_par = $2, valide_le = now(),
             rapport = jsonb_build_object('numero', $3::text),
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId, numero],
      );
      const apres = await this.vueReouverture(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'evenement_cloture',
        id,
        { statut: 'DEMANDE' },
        { statut: 'VALIDE', periodeId, numero },
        contexte,
        'Validation réouverture période',
      );
      return apres;
    });
  }

  async rejeterReouverture(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<DemandeReouverture> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.evenement_cloture WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
      const ev = r.rows[0] as Record<string, unknown>;
      if (Number(ev['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(ev['statut']) !== 'DEMANDE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Demande déjà traitée.');
      }
      if (String(ev['initie_par']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le demandeur ne peut pas rejeter.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE comptabilite.evenement_cloture
         SET statut = 'REJETE', valide_par = $2, valide_le = now(),
             rapport = jsonb_build_object('motifRejet', $3::text),
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId, motif],
      );
      const apres = await this.vueReouverture(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'evenement_cloture',
        id,
        { statut: 'DEMANDE' },
        { statut: 'REJETE', motif },
        contexte,
        'Rejet réouverture',
      );
      return apres;
    });
  }

  /** US-058 : demande de clôture annuelle (CLA). */
  async demanderClotureAnnuelle(
    entiteId: string,
    exerciceId: string,
    versionAttendue: number,
    utilisateurId: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ exerciceId, versionAttendue }))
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
         VALUES ($1,$2,$3,'POST','POST /api/v1/exercices/{id}/cloture',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const ex = await client.query(
          `SELECT * FROM comptabilite.exercice WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
          [entiteId, exerciceId],
        );
        if (!ex.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exercice introuvable.');
        const exercice = ex.rows[0] as Record<string, unknown>;
        if (Number(exercice['version']) !== versionAttendue) {
          throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
        }
        if (String(exercice['statut']) !== 'OUVERT') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Exercice non ouvert.', {
            regle: 'TRANSITION_INTERDITE',
          });
        }
        const ouvertes = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM comptabilite.periode
           WHERE exercice_id = $1 AND statut <> 'CLOTUREE'`,
          [exerciceId],
        );
        if (Number(ouvertes.rows[0]!.n) > 0) {
          throw new ErreurMetier('PERIODE_NON_CLOTUREE', 'Toutes les périodes doivent être clôturées.', {
            regle: 'PERIODE_NON_CLOTUREE',
          });
        }
        const inventaire = await client.query(
          `SELECT 1 FROM inventaire.campagne
            WHERE entite_id = $1 AND statut IN ('VALIDEE', 'CLOTUREE')
              AND date_reference BETWEEN $2::date AND $3::date
            LIMIT 1`,
          [entiteId, exercice['date_debut'], exercice['date_fin']],
        );
        if (!inventaire.rows[0]) {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            `Terminez d’abord l’inventaire de l’année ${String(exercice['annee'])} : la clôture vient après.`,
            { regle: 'PARCOURS-INVENTAIRE' },
          );
        }
        const id = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.evenement_cloture
             (id, entite_id, type_evenement, exercice_id, statut, initie_par, cree_par, version, rapport)
           VALUES ($1,$2,'CLOTURE_ANNUELLE',$3,'DEMANDE',$4,$4,1,$5::jsonb)`,
          [
            id,
            entiteId,
            exerciceId,
            utilisateurId,
            JSON.stringify({ identifiantProvisoire: `CLA-TMP-${id.slice(0, 8)}` }),
          ],
        );
        await client.query(
          `UPDATE comptabilite.exercice
           SET statut = 'EN_CLOTURE', modifie_par = $1, modifie_le = now(), version = version + 1
           WHERE id = $2`,
          [utilisateurId, exerciceId],
        );
        const tacheId = randomUUID();
        const maintenant = new Date().toISOString();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, resultat, demande_par, demarre_le, termine_le)
           VALUES ($1,$2,'CLOTURE_EXERCICE',$3::jsonb,'TERMINEE',100,$4::jsonb,$5,now(),now())`,
          [
            tacheId,
            entiteId,
            JSON.stringify({ clotureId: id }),
            JSON.stringify({
              ressourceType: 'cloture_annuelle',
              ressourceId: id,
              lien: `/api/v1/clotures-annuelles/${id}`,
            }),
            utilisateurId,
          ],
        );
        const tache: TacheAsynchrone = {
          id: tacheId,
          type: 'CLOTURE_EXERCICE',
          statut: 'TERMINEE',
          progression: 100,
          entiteId,
          demandeurId: utilisateurId,
          creeLe: maintenant,
          debuteLe: maintenant,
          termineLe: maintenant,
          resultat: {
            ressourceType: 'cloture_annuelle',
            ressourceId: id,
            lien: `/api/v1/clotures-annuelles/${id}`,
          },
        };
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'evenement_cloture',
          id,
          { type: 'CLOTURE_ANNUELLE', exerciceId },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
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

  async lireClotureAnnuelle(entiteId: string, id: string): Promise<ClotureAnnuelle> {
    return this.base.avecEntites([entiteId], async (client) => this.vueCloture(client, entiteId, id));
  }

  async validerClotureAnnuelle(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify({ id, versionAttendue })).digest('hex');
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
         VALUES ($1,$2,$3,'POST','POST /api/v1/clotures-annuelles/{id}/validation',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const r = await client.query(
          `SELECT * FROM comptabilite.evenement_cloture
           WHERE entite_id = $1 AND id = $2 AND type_evenement = 'CLOTURE_ANNUELLE' FOR UPDATE`,
          [entiteId, id],
        );
        if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Clôture introuvable.');
        const evt = r.rows[0] as Record<string, unknown>;
        if (Number(evt['version']) !== versionAttendue) {
          throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
        }
        if (String(evt['statut']) !== 'DEMANDE') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Validation impossible.', {
            regle: 'TRANSITION_INTERDITE',
          });
        }
        if (String(evt['initie_par']) === utilisateurId) {
          throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le valideur doit être distinct de l’initiateur.', {
            regle: 'SEPARATION_DES_TACHES',
          });
        }
        const entite = await client.query<{ code: string }>(
          `SELECT code FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const annee = await client.query<{ annee: number }>(
          `SELECT annee FROM comptabilite.exercice WHERE id = $1`,
          [evt['exercice_id']],
        );
        const seq = await this.numeros.prochain(
          client,
          entiteId,
          'CLOTURE_ANNUELLE',
          String(annee.rows[0]!.annee),
        );
        const numero = `CLA-${entite.rows[0]!.code}-${annee.rows[0]!.annee}-${seq.padStart(6, '0')}`;
        await client.query(
          `UPDATE comptabilite.evenement_cloture
           SET statut = 'VALIDE', valide_par = $1, valide_le = now(), modifie_par = $1, modifie_le = now(),
               version = version + 1, rapport = coalesce(rapport, '{}'::jsonb) || $3::jsonb
           WHERE id = $2`,
          [utilisateurId, id, JSON.stringify({ numero })],
        );
        await client.query(
          `UPDATE comptabilite.exercice
           SET statut = 'CLOTURE', modifie_par = $1, modifie_le = now(), version = version + 1
           WHERE id = $2`,
          [utilisateurId, evt['exercice_id']],
        );
        const tacheId = randomUUID();
        const maintenant = new Date().toISOString();
        const tache: TacheAsynchrone = {
          id: tacheId,
          type: 'CLOTURE_EXERCICE',
          statut: 'TERMINEE',
          progression: 100,
          entiteId,
          demandeurId: utilisateurId,
          creeLe: maintenant,
          debuteLe: maintenant,
          termineLe: maintenant,
          resultat: {
            ressourceType: 'cloture_annuelle',
            ressourceId: id,
            lien: `/api/v1/clotures-annuelles/${id}`,
          },
        };
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, resultat, demande_par, demarre_le, termine_le)
           VALUES ($1,$2,'CLOTURE_EXERCICE',$3::jsonb,'TERMINEE',100,$4::jsonb,$5,now(),now())`,
          [
            tacheId,
            entiteId,
            JSON.stringify({ clotureId: id, action: 'validation' }),
            JSON.stringify(tache.resultat),
            utilisateurId,
          ],
        );
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'evenement_cloture',
          id,
          { statut: 'DEMANDE' },
          { statut: 'VALIDE', numero },
          contexte,
          'Validation clôture annuelle',
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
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

  async rejeterClotureAnnuelle(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<ClotureAnnuelle> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.evenement_cloture
         WHERE entite_id = $1 AND id = $2 AND type_evenement = 'CLOTURE_ANNUELLE' FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Clôture introuvable.');
      const evt = r.rows[0] as Record<string, unknown>;
      if (Number(evt['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'Version périmée.', { regle: 'CONFLIT_DE_VERSION' });
      }
      if (String(evt['statut']) !== 'DEMANDE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Rejet impossible.', {
          regle: 'TRANSITION_INTERDITE',
        });
      }
      await client.query(
        `UPDATE comptabilite.evenement_cloture
         SET statut = 'REJETE', modifie_par = $1, modifie_le = now(), version = version + 1,
             rapport = coalesce(rapport, '{}'::jsonb) || $3::jsonb
         WHERE id = $2`,
        [utilisateurId, id, JSON.stringify({ motifRejet: motif })],
      );
      await client.query(
        `UPDATE comptabilite.exercice
         SET statut = 'OUVERT', modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, evt['exercice_id']],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'evenement_cloture',
        id,
        { statut: 'DEMANDE' },
        { statut: 'REJETE', motif },
        contexte,
        motif,
      );
      return this.vueCloture(client, entiteId, id);
    });
  }

  private async vueCloture(client: PoolClient, entiteId: string, id: string): Promise<ClotureAnnuelle> {
    const r = await client.query(
      `SELECT * FROM comptabilite.evenement_cloture
       WHERE entite_id = $1 AND id = $2 AND type_evenement = 'CLOTURE_ANNUELLE'`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Clôture introuvable.');
    return mapCloture(r.rows[0]! as Record<string, unknown>);
  }

  private async vueReouverture(
    client: PoolClient,
    entiteId: string,
    id: string,
  ): Promise<DemandeReouverture> {
    const r = await client.query(
      `SELECT * FROM comptabilite.evenement_cloture WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
    return mapReouverture(r.rows[0]! as Record<string, unknown>);
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<Exercice> {
    const r = await client.query(
      `SELECT e.*, (SELECT count(*) FROM comptabilite.periode p WHERE p.exercice_id = e.id) AS nb
       FROM comptabilite.exercice e WHERE e.entite_id = $1 AND e.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exercice introuvable.');
    return mapExercice(r.rows[0]!);
  }
}

function mapExercice(r: Record<string, unknown>): Exercice {
  const statutDb = String(r['statut']);
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    code: String(r['annee']),
    dateDebut: jour(r['date_debut']),
    dateFin: jour(r['date_fin']),
    statut: (statutDb === 'CLOTURE'
      ? 'CLOTURE'
      : statutDb === 'EN_CLOTURE'
        ? 'EN_CLOTURE'
        : 'OUVERT') as Exercice['statut'],
    nombrePeriodes: Number(r['nb'] ?? 0),
    version: Number(r['version'] ?? 0),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
  };
}

function mapPeriode(r: Record<string, unknown>): Periode {
  const statutDb = String(r['statut']);
  const numero = Number(r['numero']);
  return {
    id: String(r['id']),
    exerciceId: String(r['exercice_id']),
    numero,
    libelle: `P${String(numero).padStart(2, '0')}`,
    dateDebut: jour(r['date_debut']),
    dateFin: jour(r['date_fin']),
    statut: (statutDb === 'CLOTUREE'
      ? 'CLOTUREE'
      : statutDb === 'EN_CLOTURE'
        ? 'EN_CLOTURE'
        : 'OUVERTE') as Periode['statut'],
    version: Number(r['version'] ?? 0),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
  };
}

function mapCloture(r: Record<string, unknown>): ClotureAnnuelle {
  const statutDb = String(r['statut']);
  const statut =
    statutDb === 'VALIDE'
      ? ('VALIDEE' as const)
      : statutDb === 'REJETE'
        ? ('REJETEE' as const)
        : ('SOUMISE' as const);
  const rapport = (r['rapport'] ?? {}) as Record<string, unknown>;
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    exerciceId: String(r['exercice_id']),
    statut,
    version: Number(r['version'] ?? 1),
    initiateurId: String(r['initie_par']),
    numero: typeof rapport['numero'] === 'string' ? rapport['numero'] : null,
    identifiantProvisoire:
      typeof rapport['identifiantProvisoire'] === 'string'
        ? rapport['identifiantProvisoire']
        : `CLA-TMP-${String(r['id']).slice(0, 8)}`,
    ...(typeof rapport['motifRejet'] === 'string' ? { motifRejet: rapport['motifRejet'] } : {}),
    ...(r['valide_le'] instanceof Date ? { dateValidation: r['valide_le'].toISOString() } : {}),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
  };
}

function mapReouverture(r: Record<string, unknown>): DemandeReouverture {
  const statutDb = String(r['statut']);
  const statut =
    statutDb === 'VALIDE'
      ? ('VALIDEE' as const)
      : statutDb === 'REJETE'
        ? ('REJETEE' as const)
        : ('SOUMISE' as const);
  const type = String(r['type_evenement']);
  const rapport = (r['rapport'] ?? {}) as Record<string, unknown>;
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    objetType: type === 'REOUVERTURE_EXERCICE' ? 'EXERCICE' : 'PERIODE',
    objetId: String(type === 'REOUVERTURE_EXERCICE' ? r['exercice_id'] : r['periode_id']),
    statut,
    initiateurId: String(r['initie_par']),
    motif: String(r['motif'] ?? ''),
    version: Number(r['version'] ?? 1),
    numero: typeof rapport['numero'] === 'string' ? rapport['numero'] : null,
    ...(typeof rapport['motifRejet'] === 'string' ? { motifRejet: rapport['motifRejet'] } : {}),
    ...(r['valide_le'] instanceof Date ? { dateValidation: r['valide_le'].toISOString() } : {}),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
  };
}
