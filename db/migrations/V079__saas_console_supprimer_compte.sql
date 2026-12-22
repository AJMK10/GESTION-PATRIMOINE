-- V079 — Console Burinfort : supprimer le compte d'une personne.
-- Effacer la ligne est impossible (comptages, signatures, journal d'audit chaîné la citent) : la
-- suppression retire la personne du système. Plus de connexion, plus de rôle, e-mail et identifiant
-- effacés (l'adresse redevient libre), téléphone effacé, compte masqué partout (anonymise_le) ;
-- sa fiche agent passe « partie » chez le client, son historique reste lisible. Le propriétaire de
-- l'espace ne se supprime pas ainsi (c'est l'espace qu'il faut résilier).

ALTER TABLE saas.compte_historique DROP CONSTRAINT compte_historique_action_check;
ALTER TABLE saas.compte_historique ADD CONSTRAINT compte_historique_action_check
    CHECK (action IN ('MODIFIER', 'SUSPENDRE', 'REACTIVER', 'LIEN_MOT_DE_PASSE', 'INVITER', 'CONFIRMER_EMAIL',
                      'DECONNECTER', 'RETIRER_DOUBLE_AUTHENTIFICATION', 'SUPPRIMER'));

CREATE FUNCTION saas.console_supprimer_compte(p_id uuid, p_version integer, p_par text, p_motif text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_compte identite.utilisateur := saas.console_verrouiller_compte(p_id, p_version);
BEGIN
    IF (SELECT c.proprietaire FROM saas.console_compte(p_id) c) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_PROPRIETAIRE',
            DETAIL = 'C''est la personne qui a créé l''espace : on ne la supprime pas seule. Résiliez plutôt l''espace du client.';
    END IF;
    UPDATE identite.attribution_profil
       SET statut = 'RETIREE', date_fin = greatest(date_debut, current_date), modifie_le = now(),
           version = version + 1
     WHERE utilisateur_id = p_id AND statut IN ('ACTIVE', 'EN_ATTENTE_APPROBATION');
    UPDATE identite.utilisateur
       SET statut = 'EXPIRE', motif_statut = 'Supprimé par l''équipe Burinfort',
           email = 'supprime-' || replace(p_id::text, '-', '') || '@compte-supprime.invalid',
           identifiant_externe = NULL, telephone = NULL,
           jeton_premiere_connexion_hash = NULL, jeton_premiere_connexion_expire_le = NULL,
           mot_de_passe_a_definir = false, anonymise_le = now(), modifie_le = now(), version = version + 1
     WHERE id = p_id;
    UPDATE referentiel.agent
       SET statut = 'PARTI', date_depart = coalesce(date_depart, current_date), modifie_le = now(),
           version = version + 1
     WHERE id = v_compte.agent_id AND statut <> 'PARTI';
    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par, motif)
    VALUES (p_id, 'SUPPRIMER', p_par, p_motif);
END;
$$;

REVOKE ALL ON FUNCTION saas.console_supprimer_compte(uuid, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.console_supprimer_compte(uuid, integer, text, text) TO sigp_app;

SELECT socle.transferer_propriete();
