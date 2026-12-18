-- =============================================================================
-- SIGP — V073 : SaaS — gestion des comptes utilisateurs depuis la console Burinfort
--
-- Corriger un nom ou une adresse, suspendre, réactiver, renvoyer une invitation. L'équipe agit sur
-- le COMPTE, jamais sur ce que la personne gère. Chaque action est gardée avec son auteur et son motif.
-- Une suspension posée par l'équipe ne peut pas être levée par l'administrateur du client.
-- =============================================================================

ALTER TABLE identite.utilisateur ADD COLUMN suspendu_plateforme_le timestamptz;
COMMENT ON COLUMN identite.utilisateur.suspendu_plateforme_le IS
    'Suspension posée par l''équipe d''exploitation : seule la console peut la lever.';

CREATE TABLE saas.compte_historique (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    utilisateur_id  uuid NOT NULL REFERENCES identite.utilisateur (id),
    action          text NOT NULL CHECK (action IN ('MODIFIER', 'SUSPENDRE', 'REACTIVER', 'LIEN_MOT_DE_PASSE',
                        'INVITER', 'CONFIRMER_EMAIL', 'DECONNECTER', 'RETIRER_DOUBLE_AUTHENTIFICATION')),
    fait_par        text NOT NULL,
    motif           text,
    avant           jsonb,
    apres           jsonb,
    cree_le         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE saas.compte_historique IS 'Actions de l''équipe d''exploitation sur les comptes des clients.';
CREATE INDEX ix_compte_historique ON saas.compte_historique (utilisateur_id, cree_le DESC);

CREATE FUNCTION saas.tg_compte_plateforme()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF OLD.suspendu_plateforme_le IS NOT NULL AND NEW.suspendu_plateforme_le IS NOT NULL
       AND NEW.statut NOT IN ('SUSPENDU', 'EXPIRE') THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_SUSPENDU_PLATEFORME',
            DETAIL = 'Ce compte a été suspendu par l''équipe Burinfort : écrivez-nous pour le réactiver.';
    END IF;
    -- Droit à l'effacement : les anciennes valeurs (nom, e-mail, téléphone) et les motifs partent aussi.
    IF OLD.anonymise_le IS NULL AND NEW.anonymise_le IS NOT NULL THEN
        UPDATE saas.compte_historique SET avant = NULL, apres = NULL, motif = NULL
         WHERE utilisateur_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER tg_compte_plateforme BEFORE UPDATE ON identite.utilisateur
    FOR EACH ROW EXECUTE FUNCTION saas.tg_compte_plateforme();

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
CREATE FUNCTION saas.console_compte(p_id uuid)
RETURNS TABLE (
    id uuid, entite_id uuid, identifiant text, prenoms text, nom text, email text, telephone text,
    organisation text, type_client text, proprietaire boolean, statut text, suspendu_par_burinfort boolean,
    mot_de_passe_a_definir boolean, derniere_connexion_le timestamptz, cree_le timestamptz, version integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT u.id, e.id, u.identifiant_externe, ag.prenoms, ag.nom, u.email,
           coalesce(u.telephone, ag.telephone_professionnel), g.libelle, e.type_organisation,
           EXISTS (SELECT 1 FROM saas.inscription i WHERE i.groupe_id = e.groupe_id AND lower(i.email) = lower(u.email)),
           u.statut, u.suspendu_plateforme_le IS NOT NULL, u.mot_de_passe_a_definir,
           u.derniere_connexion_le, u.cree_le, u.version
    FROM identite.utilisateur u
    JOIN referentiel.agent ag ON ag.id = u.agent_id
    JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
    JOIN referentiel.groupe g ON g.id = e.groupe_id
    JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
    WHERE u.id = p_id AND u.anonymise_le IS NULL
$$;

CREATE FUNCTION saas.console_compte_historique(p_id uuid, p_limite integer)
RETURNS TABLE (action text, fait_par text, motif text, avant jsonb, apres jsonb, cree_le timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT h.action, h.fait_par, h.motif, h.avant, h.apres, h.cree_le
    FROM saas.compte_historique h WHERE h.utilisateur_id = p_id
    ORDER BY h.cree_le DESC, h.id DESC
    LIMIT least(greatest(p_limite, 1), 100)
$$;

-- Verrouille un compte client. Refuse celui qu'un autre équipier, ou le client, vient de changer.
CREATE FUNCTION saas.console_verrouiller_compte(p_id uuid, p_version integer)
RETURNS identite.utilisateur
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v identite.utilisateur;
BEGIN
    SELECT u.* INTO v FROM identite.utilisateur u WHERE u.id = p_id AND u.anonymise_le IS NULL FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM saas.console_compte(p_id)) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_INTROUVABLE', DETAIL = 'Compte introuvable.';
    END IF;
    IF v.version <> p_version THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_MODIFIE',
            DETAIL = 'Ce compte vient d''être modifié : fermez la fenêtre et recommencez.';
    END IF;
    RETURN v;
END;
$$;

-- -----------------------------------------------------------------------------
-- Actions
-- -----------------------------------------------------------------------------
CREATE FUNCTION saas.console_tracer_compte(p_id uuid, p_action text, p_par text, p_motif text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par, motif)
    VALUES (p_id, p_action, p_par, p_motif)
$$;

CREATE FUNCTION saas.console_modifier_compte(
    p_id uuid, p_version integer, p_par text, p_prenoms text, p_nom text, p_email text, p_telephone text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_compte identite.utilisateur := saas.console_verrouiller_compte(p_id, p_version);
    v_avant  jsonb;
    v_apres  jsonb := jsonb_build_object('prenoms', p_prenoms, 'nom', p_nom, 'email', p_email, 'telephone', p_telephone);
BEGIN
    SELECT jsonb_build_object('prenoms', c.prenoms, 'nom', c.nom, 'email', c.email, 'telephone', c.telephone)
      INTO v_avant FROM saas.console_compte(p_id) c;
    IF v_avant = v_apres THEN
        RETURN;
    END IF;

    UPDATE identite.utilisateur
       SET email = p_email, telephone = p_telephone, modifie_le = now(), version = version + 1
     WHERE id = p_id;
    UPDATE referentiel.agent
       SET prenoms = p_prenoms, nom = p_nom, telephone_professionnel = p_telephone,
           email_professionnel = CASE WHEN lower(email_professionnel) = lower(v_compte.email)
                                      THEN p_email ELSE email_professionnel END,
           modifie_le = now(), version = version + 1
     WHERE id = v_compte.agent_id;
    -- Le créateur de l'espace reçoit les rappels et les factures : ils suivent sa nouvelle adresse.
    UPDATE saas.inscription i SET email = p_email
      FROM referentiel.entite e
     WHERE e.id = v_compte.entite_rattachement_id AND i.groupe_id = e.groupe_id
       AND lower(i.email) = lower(v_compte.email);

    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par, avant, apres)
    SELECT p_id, 'MODIFIER', p_par, jsonb_object_agg(a.key, a.value), jsonb_object_agg(a.key, b.value)
    FROM jsonb_each(v_avant) a JOIN jsonb_each(v_apres) b USING (key)
    WHERE a.value IS DISTINCT FROM b.value;
END;
$$;

CREATE FUNCTION saas.console_suspendre_compte(p_id uuid, p_version integer, p_par text, p_motif text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_compte identite.utilisateur := saas.console_verrouiller_compte(p_id, p_version);
BEGIN
    IF v_compte.suspendu_plateforme_le IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_DEJA_SUSPENDU',
            DETAIL = 'Ce compte est déjà suspendu par l''équipe.';
    END IF;
    -- Le motif reste interne (historique de la console) : le client ne lit que l'origine.
    UPDATE identite.utilisateur
       SET statut = 'SUSPENDU', motif_statut = 'Suspendu par l''équipe Burinfort',
           suspendu_plateforme_le = now(), modifie_le = now(), version = version + 1
     WHERE id = p_id;
    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par, motif)
    VALUES (p_id, 'SUSPENDRE', p_par, p_motif);
END;
$$;

CREATE FUNCTION saas.console_reactiver_compte(p_id uuid, p_version integer, p_par text, p_motif text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_compte  identite.utilisateur := saas.console_verrouiller_compte(p_id, p_version);
    v_groupe  uuid;
    v_plafond integer;
BEGIN
    IF v_compte.statut = 'ACTIF' THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'COMPTE_DEJA_ACTIF', DETAIL = 'Ce compte est déjà actif.';
    END IF;
    SELECT e.groupe_id, o.plafond_utilisateurs INTO v_groupe, v_plafond
    FROM referentiel.entite e
    JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
    JOIN saas.offre o ON o.code = a.offre_code
    WHERE e.id = v_compte.entite_rattachement_id;
    -- Même verrou que saas.tg_plafond_utilisateurs : une création simultanée ne dépasse pas l'offre.
    PERFORM pg_advisory_xact_lock(hashtextextended('plafond-utilisateurs:' || v_groupe::text, 0));

    UPDATE identite.utilisateur
       SET statut = 'ACTIF', motif_statut = NULL, suspendu_plateforme_le = NULL, nb_echecs_connexion = 0,
           modifie_le = now(), version = version + 1
     WHERE id = p_id;
    IF v_compte.statut <> 'VERROUILLE' AND v_plafond IS NOT NULL AND
       (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
         WHERE e.groupe_id = v_groupe AND u.statut NOT IN ('SUSPENDU', 'EXPIRE')) > v_plafond THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'PLAFOND_UTILISATEURS',
            DETAIL = format('L''offre de ce client permet %s utilisateurs, et ils sont déjà tous pris.', v_plafond);
    END IF;
    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par, motif)
    VALUES (p_id, 'REACTIVER', p_par, p_motif);
END;
$$;

-- Nouvelle invitation : l'ancien lien cesse de fonctionner.
CREATE FUNCTION saas.console_inviter_compte(
    p_id uuid, p_version integer, p_par text, p_jeton_hash text, p_expire_le timestamptz
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_compte identite.utilisateur := saas.console_verrouiller_compte(p_id, p_version);
BEGIN
    IF v_compte.statut <> 'ACTIF' OR NOT v_compte.mot_de_passe_a_definir THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'INVITATION_INUTILE',
            DETAIL = 'Cette personne a déjà choisi son mot de passe, ou son compte n''est pas actif.';
    END IF;
    UPDATE identite.utilisateur
       SET jeton_premiere_connexion_hash = p_jeton_hash, jeton_premiere_connexion_expire_le = p_expire_le,
           modifie_le = now(), version = version + 1
     WHERE id = p_id;
    INSERT INTO saas.compte_historique (utilisateur_id, action, fait_par) VALUES (p_id, 'INVITER', p_par);
END;
$$;

REVOKE ALL ON FUNCTION saas.console_compte(uuid), saas.console_compte_historique(uuid, integer),
    saas.console_verrouiller_compte(uuid, integer), saas.console_tracer_compte(uuid, text, text, text),
    saas.console_modifier_compte(uuid, integer, text, text, text, text, text),
    saas.console_suspendre_compte(uuid, integer, text, text),
    saas.console_reactiver_compte(uuid, integer, text, text),
    saas.console_inviter_compte(uuid, integer, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.console_compte(uuid), saas.console_compte_historique(uuid, integer),
    saas.console_tracer_compte(uuid, text, text, text),
    saas.console_modifier_compte(uuid, integer, text, text, text, text, text),
    saas.console_suspendre_compte(uuid, integer, text, text),
    saas.console_reactiver_compte(uuid, integer, text, text),
    saas.console_inviter_compte(uuid, integer, text, text, timestamptz) TO sigp_app;

SELECT socle.transferer_propriete();
