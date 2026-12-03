-- Nettoyage artefacts de démo (parcours révision / inventaire / DOT).

-- 1) Traitement DOT à 0 bien (période P01 erronée)
UPDATE comptabilite.traitement_dotation
SET statut = 'ANNULE',
    annule_par = '50000000-0000-0000-0000-000000000001',
    motif_annulation = 'Artefact démo — 0 bien traité (période P01 sans plan actif)',
    rapport = coalesce(rapport, '{}'::jsonb) || jsonb_build_object(
      'annuleMotif', 'Artefact démo — 0 bien traité (période sans plan actif)',
      'annuleLe', now()
    ),
    modifie_le = now(),
    version = version + 1
WHERE id = '58a35e1d-7f1b-4f94-97f8-c03fbb9d70d9'
  AND coalesce(nb_biens_traites, 0) = 0
  AND statut <> 'ANNULE';

-- 2) Campagnes inventaire restées en PREPARATION (brouillons)
DELETE FROM inventaire.zone
WHERE campagne_id IN (
  SELECT id FROM inventaire.campagne WHERE statut = 'PREPARATION' AND code LIKE 'INV-%'
);

DELETE FROM inventaire.campagne
WHERE statut = 'PREPARATION' AND code IN ('INV-141238', 'INV-588284');
