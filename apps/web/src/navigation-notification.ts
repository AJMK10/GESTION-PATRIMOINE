import { appeler, type Notification, type PieceMouvement } from './api.js';

export type CibleNavigation = {
  vue: string;
  filtres?: Record<string, string>;
};

type ExecutionCourte = { id: string; dossierSortieId?: string };

/** Résout l’écran + filtres à ouvrir depuis une notification. */
export async function ciblerNotification(
  n: Pick<Notification, 'objetType' | 'objetId' | 'titre' | 'type'>,
  entiteId: string,
): Promise<CibleNavigation> {
  const type = n.objetType ?? '';
  const id = n.objetId ?? '';

  if (type === 'signalement') return { vue: 'assistance' };

  if (type === 'poste_supervise' && id) {
    return { vue: 'agent-sigp', filtres: { posteId: id } };
  }

  if (type === 'passation_service' && id) {
    return { vue: 'passations', filtres: { passationId: id } };
  }

  if (type === 'piece_entree' && id) {
    return { vue: 'pieces-entree', filtres: { pieceId: id } };
  }

  if (type === 'piece_mouvement' && id) {
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${id}`, { entiteId });
      const bienId = piece.lignes?.[0]?.bienId;
      if (bienId) {
        return {
          vue: 'biens',
          filtres: { bienId, pieceMouvementId: id, onglet: 'localisation' },
        };
      }
    } catch {
      /* fallback */
    }
    return { vue: 'biens', filtres: { pieceMouvementId: id } };
  }

  if (type === 'dossier_sortie' && id) {
    return { vue: 'dossiers-sortie', filtres: { dossierId: id } };
  }

  if (type === 'execution_sortie' && id) {
    try {
      const ex = await appeler<ExecutionCourte>(`/api/v1/executions-sortie/${id}`, { entiteId });
      if (ex.dossierSortieId) {
        return {
          vue: 'dossiers-sortie',
          filtres: { dossierId: ex.dossierSortieId, executionId: id },
        };
      }
    } catch {
      /* fallback */
    }
    return { vue: 'sorties', filtres: { executionId: id } };
  }

  if (type === 'declaration_perte_vol' && id) {
    return { vue: 'declarations-perte', filtres: { declarationId: id } };
  }

  if (type === 'campagne_inventaire' && id) {
    return { vue: 'campagnes', filtres: { campagneId: id } };
  }

  if (type === 'immobilisation_en_cours' && id) {
    return { vue: 'iec', filtres: { iecId: id } };
  }

  if (type === 'operation_valorisation' && id) {
    return { vue: 'valorisation', filtres: { operationId: id } };
  }

  if ((type === 'plan_amortissement' || type === 'bien') && id) {
    return { vue: 'biens', filtres: { bienId: id, onglet: 'amortissement' } };
  }

  // Heuristique titre si objetType manquant
  const titre = (n.titre ?? '').toLowerCase();
  if (/réception|reception/.test(titre)) return { vue: 'pieces-entree' };
  if (/bordereau|transfert|prise en charge|affectation/.test(titre)) return { vue: 'biens' };
  if (/sortie|réforme|reforme|exécution|execution/.test(titre)) return { vue: 'dossiers-sortie' };
  if (/perte|vol/.test(titre)) return { vue: 'declarations-perte' };
  if (/iec|immobilisation en cours|décompte|decompte|mise en service/.test(titre)) {
    return { vue: 'iec' };
  }
  if (/valorisation|durée|duree/.test(titre)) return { vue: 'valorisation' };
  if (/écriture|ecriture|lot.?export/.test(titre)) return { vue: 'ecritures' };

  return { vue: 'notifications' };
}
