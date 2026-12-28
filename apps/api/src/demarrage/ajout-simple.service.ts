import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { BienAjoute, DemandeAjoutSimple } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { PlansAmortissementService } from '../comptabilite/plans-amortissement.service.js';
import { MasqueCodeService, normaliserCodeClient } from '../referentiel/parametres/masque-code.service.js';
import { JournalService, type ContexteTrace } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';

/**
 * Ajout d'un bien déjà en possession de l'organisation, en une seule page.
 *
 * Le bien entre comme une reprise de l'existant : en service à sa date d'acquisition, sans écriture
 * d'achat. Un achat à comptabiliser par SIGP passe par Réceptions. L'ajout est immédiat : il est
 * tracé dans le journal et signalé aux valideurs des entrées, qui peuvent le contrôler.
 */
@Injectable()
export class AjoutSimpleService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(MasqueCodeService) private readonly masques: MasqueCodeService,
    @Inject(PlansAmortissementService) private readonly plans: PlansAmortissementService,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async ajouter(
    entiteId: string,
    utilisateurId: string,
    demande: DemandeAjoutSimple,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ bien: BienAjoute; rejouee: boolean }> {
    if (demande.date > new Date().toISOString().slice(0, 10)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La date d’achat ne peut pas être dans le futur.');
    }
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      // Tout se joue dans une transaction : en cas d'erreur, la clé est libérée avec le reste.
      const cle = await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/biens/ajout-simple',$4)
         ON CONFLICT DO NOTHING RETURNING cle`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      if (!cle.rows[0]) {
        const avant = await client.query<{ empreinte_requete: string; reponse: unknown }>(
          `SELECT empreinte_requete, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence],
        );
        if (avant.rows[0]?.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        return { bien: avant.rows[0].reponse as BienAjoute, rejouee: true };
      }

      const bien = await this.creerBien(client, entiteId, utilisateurId, demande);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        { ...bien, ...demande, origine: 'AJOUT_SIMPLE' },
        contexte,
      );
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'piece-entree:valider',
        exclusIds: [utilisateurId],
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Bien ajouté au registre',
        message: `« ${bien.libelle} » (${bien.codeBien}) a été ajouté directement au registre, sans validation préalable.`,
        objetType: 'bien',
        objetId: bien.id,
        priorite: 'BASSE',
        creePar: utilisateurId,
        evenementCle: bien.id,
      });
      await client.query(
        `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
         WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence, JSON.stringify(bien)],
      );
      return { bien, rejouee: false };
    });
  }

  /**
   * Ajout d'une machine trouvée par l'agent SIGP, décidé par une personne depuis la page de l'agent,
   * dans la transaction de l'appelant. Même règles qu'un ajout simple ; le numéro de série et la
   * description relevés par l'agent sont repris sur la fiche.
   */
  async ajouterDepuisAgent(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    demande: DemandeAjoutSimple,
    releve: { numeroSerie: string | null; description: string | null; nomMachine: string },
    contexte: ContexteTrace,
  ): Promise<BienAjoute> {
    if (demande.date > new Date().toISOString().slice(0, 10)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La date d’achat ne peut pas être dans le futur.');
    }
    const bien = await this.creerBien(client, entiteId, utilisateurId, demande);
    await client.query(
      `UPDATE patrimoine.bien SET numero_serie = $2, description = coalesce(description, $3) WHERE id = $1`,
      [bien.id, releve.numeroSerie, releve.description],
    );
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'bien',
      bien.id,
      {
        ...bien,
        ...demande,
        numeroSerie: releve.numeroSerie,
        origine: 'AGENT_SIGP',
        machine: releve.nomMachine,
      },
      contexte,
    );
    await this.notifications.notifierPermission(client, {
      entiteId,
      permissionCode: 'piece-entree:valider',
      exclusIds: [utilisateurId],
      typeEvenement: 'TRAITEMENT_TERMINE',
      titre: 'Bien ajouté au registre',
      message: `« ${bien.libelle} » (${bien.codeBien}) a été ajouté au registre depuis l’agent SIGP (ordinateur « ${releve.nomMachine} »).`,
      objetType: 'bien',
      objetId: bien.id,
      priorite: 'BASSE',
      creePar: utilisateurId,
      evenementCle: bien.id,
    });
    return bien;
  }

  private async creerBien(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    d: DemandeAjoutSimple,
  ): Promise<BienAjoute> {
    const categorie = await client.query<{
      seuil: string | null;
      duree: number | null;
      methode: string | null;
    }>(
      `SELECT p.seuil_immobilisation::text AS seuil, pl.duree_mois AS duree, pl.methode
       FROM referentiel.categorie c
       LEFT JOIN LATERAL (
         SELECT id, seuil_immobilisation FROM referentiel.parametre_comptable_categorie
         WHERE categorie_id = c.id AND statut = 'VALIDE' AND date_effet <= current_date
         ORDER BY date_effet DESC LIMIT 1
       ) p ON true
       LEFT JOIN referentiel.parametre_plan_categorie pl
         ON pl.parametre_categorie_id = p.id AND pl.type_plan = 'COMPTABLE'
       WHERE c.id = $1 AND c.entite_id = $2 AND c.actif AND c.niveau = 'CATEGORIE'`,
      [d.categorieId, entiteId],
    );
    const cat = categorie.rows[0];
    if (!cat) throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Catégorie introuvable ou inactive.');
    if (cat.seuil === null) {
      throw new ErreurMetier(
        'CATEGORIE_NON_UTILISABLE',
        'Cette catégorie n’a pas encore de règles d’amortissement validées. Choisissez-en une autre.',
      );
    }
    const lieu = await client.query<{ site_id: string | null }>(
      `SELECT site_id FROM referentiel.localisation
       WHERE id = $1 AND entite_id = $2 AND niveau = 'LOCAL' AND statut = 'ACTIF'`,
      [d.localisationId, entiteId],
    );
    if (!lieu.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Lieu introuvable ou inactif.');

    const aValoriser = d.valeur === undefined;
    const valeur = Number(d.valeur ?? 0).toFixed(2);
    // Même règle que les réceptions (RG-BIEN-01). Un bien sans valeur sera classé à sa valorisation ;
    // un bien non amortissable (terrain) reste une immobilisation.
    const durable = cat.methode === 'NON_AMORTISSABLE' || (cat.duree ?? 0) > 12;
    const nature =
      aValoriser || (Number(valeur) >= Number(cat.seuil) && durable) ? 'IMMOBILISATION' : 'FAIBLE_VALEUR';
    // Code propre au client s'il en a un (étiquettes déjà posées) ; sinon SIGP le génère.
    let codeBien: string;
    if (normaliserCodeClient(d.codeBien)) {
      const libre = await this.masques.codeClientLibre(client, entiteId, d.codeBien);
      if (!libre) {
        const pris = await client.query<{ libelle: string }>(
          `SELECT libelle FROM patrimoine.bien WHERE entite_id = $1 AND upper(code_bien) = upper($2) LIMIT 1`,
          [entiteId, normaliserCodeClient(d.codeBien)],
        );
        throw new ErreurMetier(
          'CONFLIT',
          `Le code « ${normaliserCodeClient(d.codeBien)} » est déjà utilisé par « ${pris.rows[0]?.libelle ?? 'un autre bien'} ». Choisissez-en un autre ou laissez la case vide.`,
        );
      }
      codeBien = libre;
    } else {
      codeBien = await this.masques.genererCodeBien(client, entiteId, {
        categorieId: d.categorieId,
        annee: d.date.slice(0, 4),
      });
    }

    const cree = await client.query<{ id: string }>(
      `INSERT INTO patrimoine.bien
         (entite_id, code_bien, ancien_code, libelle, categorie_id, nature, origine_creation, mode_entree, statut,
          date_acquisition, date_mise_en_service, valeur_origine, valeur_acquisition_ht, a_valoriser,
          localisation_id, site_id, cree_par)
       VALUES ($1,$2,$12,$3,$4,$5,'REPRISE_INITIALE','REPRISE_INITIALE','EN_SERVICE',
               $6::date,$6::date,$7::numeric,$7::numeric,$8,$9,$10,$11)
       RETURNING id`,
      [
        entiteId,
        codeBien,
        d.libelle,
        d.categorieId,
        nature,
        d.date,
        valeur,
        aValoriser,
        d.localisationId,
        lieu.rows[0].site_id,
        utilisateurId,
        normaliserCodeClient(d.codeBien) ? codeBien : null,
      ],
    );
    const id = cree.rows[0]!.id;
    if (!aValoriser) {
      await this.plans.creerPourMiseEnService(client, entiteId, id, d.date, utilisateurId, {
        premiereDotation: await this.premiereDotation(client, entiteId),
      });
    }
    return { id, codeBien, libelle: d.libelle, valeurOrigine: valeur, aValoriser };
  }

  /**
   * Début de la première période que les traitements calculeront encore : première période ouverte,
   * ou lendemain du dernier traitement définitif. Tout ce qui précède est repris en cumul.
   */
  private async premiereDotation(client: PoolClient, entiteId: string): Promise<string> {
    const r = await client.query<{ debut: string }>(
      `SELECT to_char(greatest(
         coalesce(
           (SELECT min(date_debut) FROM comptabilite.periode WHERE entite_id = $1 AND statut = 'OUVERTE'),
           date_trunc('year', current_date)::date
         ),
         (SELECT max(date_fin) + 1 FROM comptabilite.traitement_dotation
           WHERE entite_id = $1 AND type_plan = 'COMPTABLE' AND mode = 'DEFINITIF' AND statut = 'TERMINE')
       ), 'YYYY-MM-DD') AS debut`,
      [entiteId],
    );
    return r.rows[0]!.debut;
  }
}
