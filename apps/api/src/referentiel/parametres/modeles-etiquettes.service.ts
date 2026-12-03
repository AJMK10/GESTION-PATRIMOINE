import { Inject, Injectable } from '@nestjs/common';
import type { CreationModeleEtiquette, ModeleEtiquette } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

interface LigneModele {
  id: string;
  entite_id: string;
  nom: string;
  usage: 'BIEN' | 'LOCAL';
  largeur_mm: string;
  hauteur_mm: string;
  symbologie: 'CODE_128' | 'QR' | 'LES_DEUX';
  champs_imprimes: unknown;
  actif: boolean;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

/** Modèles d'étiquettes (US-018). */
@Injectable()
export class ModelesEtiquettesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string): Promise<ModeleEtiquette[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneModele>(
        `SELECT id, entite_id, nom, usage, largeur_mm::text, hauteur_mm::text, symbologie,
                champs_imprimes, actif, version, cree_le, cree_par, modifie_le, modifie_par
         FROM referentiel.modele_etiquette
         WHERE entite_id = $1
         ORDER BY nom`,
        [entiteId],
      );
      return r.rows.map(versModele);
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationModeleEtiquette,
    contexte: ContexteTrace,
  ): Promise<ModeleEtiquette> {
    return this.base.avecEntites([entiteId], async (client) => {
      const champs = corps.champs?.length ? [...corps.champs] : ['codeBien'];
      if (!champs.includes('codeBien')) champs.unshift('codeBien');
      const largeur = corps.largeurMm ?? 50;
      const hauteur = corps.hauteurMm ?? 25;
      if (largeur <= 0 || hauteur <= 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Les dimensions doivent être strictement positives.');
      }
      let creee: LigneModele;
      try {
        const r = await client.query<LigneModele>(
          `INSERT INTO referentiel.modele_etiquette
             (entite_id, nom, usage, largeur_mm, hauteur_mm, symbologie, champs_imprimes, cree_par)
           VALUES ($1, $2, 'BIEN', $3, $4, $5, $6::jsonb, $7)
           RETURNING id, entite_id, nom, usage, largeur_mm::text, hauteur_mm::text, symbologie,
                     champs_imprimes, actif, version, cree_le, cree_par, modifie_le, modifie_par`,
          [
            entiteId,
            corps.libelle.trim().slice(0, 100),
            largeur,
            hauteur,
            corps.symbologie,
            JSON.stringify(champs),
            utilisateurId,
          ],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Un modèle d’étiquette porte déjà ce nom.');
        }
        throw erreur;
      }
      const dto = versModele(creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'modele_etiquette',
        creee.id,
        dto,
        contexte,
      );
      return dto;
    });
  }
}

function versModele(ligne: LigneModele): ModeleEtiquette {
  const champs = Array.isArray(ligne.champs_imprimes) ? (ligne.champs_imprimes as string[]) : ['codeBien'];
  return {
    id: ligne.id,
    libelle: ligne.nom,
    largeurMm: Number(ligne.largeur_mm),
    hauteurMm: Number(ligne.hauteur_mm),
    symbologie: ligne.symbologie,
    champs,
    parDefaut: false,
    statut: ligne.actif ? 'ACTIF' : 'INACTIF',
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
