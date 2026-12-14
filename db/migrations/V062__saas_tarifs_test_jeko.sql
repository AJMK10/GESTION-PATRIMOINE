-- =============================================================================
-- SIGP — V062 : grille tarifaire de TEST (Jèko en conditions réelles)
--
-- Montants abaissés temporairement (75 à 300 FCFA/mois) pour valider les paiements Mobile
-- Money Jèko avec de vraies sommes, sans risque financier. À restaurer aux montants
-- commerciaux (V044) avant mise en production — cf. render.yaml, section SAAS_PAIEMENT_MODE.
-- Annuel = 10 × mensuel, convention posée par V044.
-- =============================================================================

UPDATE saas.offre
SET prix_mensuel_xof = CASE code
                          WHEN 'ESSENTIEL' THEN 75
                          WHEN 'PROFESSIONNEL' THEN 150
                          WHEN 'ENTREPRISE' THEN 300
                        END,
    prix_annuel_xof  = CASE code
                          WHEN 'ESSENTIEL' THEN 750
                          WHEN 'PROFESSIONNEL' THEN 1500
                          WHEN 'ENTREPRISE' THEN 3000
                        END,
    modifie_le = now()
WHERE code IN ('ESSENTIEL', 'PROFESSIONNEL', 'ENTREPRISE');
