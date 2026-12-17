-- =============================================================================
-- V067 : un compte désactivé (EXPIRE) n'occupe plus de place dans l'offre, comme un
-- compte suspendu. Mêmes définitions qu'en V045 et V060, seul le décompte change.
-- =============================================================================
CREATE OR REPLACE FUNCTION saas.tg_plafond_utilisateurs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT DISTINCT e.groupe_id, o.plafond_utilisateurs, o.libelle
        FROM nouveaux n
        JOIN referentiel.entite e ON e.id = n.entite_rattachement_id
        JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        WHERE o.plafond_utilisateurs IS NOT NULL
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('plafond-utilisateurs:' || r.groupe_id::text, 0));
        IF (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
            WHERE e.groupe_id = r.groupe_id AND u.statut NOT IN ('SUSPENDU', 'EXPIRE')) > r.plafond_utilisateurs THEN
            RAISE EXCEPTION USING ERRCODE = 'SG020', MESSAGE = 'QUOTA_OFFRE_ATTEINT',
                DETAIL = format('Plafond de l''offre %s atteint : %s utilisateurs au maximum. Passez à l''offre supérieure.',
                                r.libelle, r.plafond_utilisateurs);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION saas.console_clients()
RETURNS TABLE (
    groupe_id uuid, code text, organisation text, pays char(2), email text, offre text,
    statut text, periodicite text, fin_essai_le timestamptz, prochaine_echeance date,
    biens bigint, utilisateurs bigint, inscrit_le timestamptz, total_paye numeric, dernier_paiement_le timestamptz,
    fin_prevue_le date, resiliation_demandee_le timestamptz, resiliation_motif text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT a.groupe_id, g.code, g.libelle, a.pays,
           (SELECT email FROM saas.inscription WHERE groupe_id = a.groupe_id ORDER BY cree_le LIMIT 1),
           a.offre_code, a.statut, a.periodicite, a.fin_essai_le, a.prochaine_echeance,
           (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
             WHERE e.groupe_id = a.groupe_id AND b.statut <> 'SORTI'),
           (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
             WHERE e.groupe_id = a.groupe_id AND u.statut NOT IN ('SUSPENDU', 'EXPIRE')),
           a.debut_le,
           coalesce((SELECT sum(f.montant_ttc) FROM saas.facture f WHERE f.groupe_id = a.groupe_id AND f.statut = 'PAYEE'), 0),
           (SELECT max(f.payee_le) FROM saas.facture f WHERE f.groupe_id = a.groupe_id AND f.statut = 'PAYEE'),
           a.fin_prevue_le, a.resiliation_demandee_le, a.resiliation_motif
    FROM saas.abonnement a JOIN referentiel.groupe g ON g.id = a.groupe_id
    ORDER BY a.debut_le DESC
$$;

SELECT socle.transferer_propriete();
