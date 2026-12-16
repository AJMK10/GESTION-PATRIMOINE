-- =============================================================================
-- SIGP — V063 : SaaS — paiements Paystack (carte bancaire et Mobile Money)
--
-- Paystack s'ajoute à Jèko (V045) ; le prestataire actif est choisi par SAAS_PAIEMENT_MODE.
-- Avec Paystack, le payeur choisit son moyen sur la page du prestataire : le paiement est créé
-- avec le moyen 'paystack', remplacé par le moyen réellement utilisé à la confirmation.
-- =============================================================================

ALTER TABLE saas.paiement DROP CONSTRAINT paiement_prestataire_check;
ALTER TABLE saas.paiement ADD CONSTRAINT paiement_prestataire_check
    CHECK (prestataire IN ('JEKO', 'PAYSTACK', 'SIMULATION'));

ALTER TABLE saas.paiement DROP CONSTRAINT paiement_moyen_check;
ALTER TABLE saas.paiement ADD CONSTRAINT paiement_moyen_check
    CHECK (moyen IN ('wave', 'orange', 'mtn', 'moov', 'djamo', 'paystack', 'carte', 'mobile_money'));

COMMENT ON TABLE saas.paiement IS 'Tentative de paiement en ligne (Jèko ou Paystack). Confirmée par le webhook du prestataire ou par la relecture de la demande, jamais par le seul retour du navigateur.';
