-- =============================================================================
-- SIGP — V071 : SaaS — conversations de la console Burinfort
--
-- Les réponses aux problèmes signalés et aux demandes de démo deviennent des fils de messages :
--   CLIENT : message de la personne ; EQUIPE : réponse de Burinfort, envoyée par e-mail ;
--   NOTE   : note interne, jamais montrée au client (exclue par la RLS).
-- =============================================================================

CREATE TABLE saas.echange (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    signalement_id  uuid REFERENCES saas.signalement (id),
    demande_id      uuid REFERENCES saas.demande_demo (id),
    auteur          text NOT NULL CHECK (auteur IN ('CLIENT', 'EQUIPE', 'NOTE')),
    auteur_nom      text NOT NULL,
    texte           text NOT NULL CHECK (char_length(texte) BETWEEN 2 AND 2000),
    cree_le         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_echange_sujet CHECK (num_nonnulls(signalement_id, demande_id) = 1)
);
COMMENT ON TABLE saas.echange IS 'Messages échangés sur un problème signalé ou une demande de démo.';
CREATE INDEX ix_echange_signalement ON saas.echange (signalement_id, cree_le) WHERE signalement_id IS NOT NULL;
CREATE INDEX ix_echange_demande ON saas.echange (demande_id, cree_le) WHERE demande_id IS NOT NULL;

-- Un client ne lit et n'écrit que dans ses propres signalements (la politique de saas.signalement
-- s'applique à la sous-requête) ; les demandes de démo et les notes lui sont fermées.
ALTER TABLE saas.echange ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_lecture ON saas.echange FOR SELECT
    USING (auteur <> 'NOTE' AND signalement_id IN (SELECT s.id FROM saas.signalement s));
CREATE POLICY rls_ecriture ON saas.echange FOR INSERT
    WITH CHECK (auteur = 'CLIENT' AND signalement_id IN (SELECT s.id FROM saas.signalement s));
GRANT SELECT, INSERT ON saas.echange TO sigp_app;
GRANT UPDATE (statut) ON saas.signalement TO sigp_app;

INSERT INTO saas.echange (signalement_id, auteur, auteur_nom, texte, cree_le)
SELECT id, 'EQUIPE', coalesce(repondu_par, 'Équipe SIGP'), reponse, coalesce(repondu_le, now())
FROM saas.signalement WHERE reponse IS NOT NULL;

DROP FUNCTION saas.console_signalements(integer);
DROP FUNCTION saas.console_traiter_signalement(uuid, text, text, text);
ALTER TABLE saas.signalement DROP COLUMN reponse, DROP COLUMN repondu_par, DROP COLUMN repondu_le;

CREATE FUNCTION saas.console_signalements(p_limite integer)
RETURNS TABLE (
    id uuid, organisation text, nom text, email text, categorie text, objet text, message text,
    statut text, cree_le timestamptz, echanges jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT s.id, g.libelle, a.prenoms || ' ' || a.nom, u.email, s.categorie, s.objet, s.message,
           s.statut, s.cree_le,
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'auteur', x.auteur, 'nom', x.auteur_nom,
                                                         'texte', x.texte, 'creeLe', x.cree_le) ORDER BY x.cree_le)
                       FROM saas.echange x WHERE x.signalement_id = s.id), '[]'::jsonb)
    FROM saas.signalement s
    JOIN referentiel.entite e ON e.id = s.entite_id
    JOIN referentiel.groupe g ON g.id = e.groupe_id
    JOIN identite.utilisateur u ON u.id = s.utilisateur_id
    JOIN referentiel.agent a ON a.id = u.agent_id
    ORDER BY array_position(ARRAY['NOUVEAU', 'EN_COURS', 'RESOLU'], s.statut), s.cree_le DESC
    LIMIT least(greatest(p_limite, 1), 500)
$$;

CREATE FUNCTION saas.console_demandes(p_limite integer)
RETURNS TABLE (
    id uuid, nom text, organisation text, email text, telephone text, pays char(2), nombre_biens text,
    message text, offre text, statut text, cree_le timestamptz, echanges jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT d.id, d.nom, d.organisation, d.email, d.telephone, d.pays, d.nombre_biens, d.message,
           (SELECT o.libelle FROM saas.offre o WHERE o.code = d.offre_code), d.statut, d.cree_le,
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'auteur', x.auteur, 'nom', x.auteur_nom,
                                                         'texte', x.texte, 'creeLe', x.cree_le) ORDER BY x.cree_le)
                       FROM saas.echange x WHERE x.demande_id = d.id), '[]'::jsonb)
    FROM saas.demande_demo d
    ORDER BY array_position(ARRAY['NOUVELLE', 'CONTACTEE', 'GAGNEE', 'PERDUE'], d.statut), d.cree_le DESC
    LIMIT least(greatest(p_limite, 1), 500)
$$;

-- Statut et message facultatifs (NULL = inchangé, aucun). Rend de quoi prévenir l'auteur.
CREATE FUNCTION saas.console_traiter_signalement(p_id uuid, p_statut text, p_texte text, p_interne boolean, p_par text)
RETURNS TABLE (entite_id uuid, utilisateur_id uuid, email text, prenom text, objet text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    UPDATE saas.signalement s SET statut = coalesce(p_statut, s.statut) WHERE s.id = p_id;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    IF p_texte IS NOT NULL THEN
        INSERT INTO saas.echange (signalement_id, auteur, auteur_nom, texte)
        VALUES (p_id, CASE WHEN p_interne THEN 'NOTE' ELSE 'EQUIPE' END, p_par, p_texte);
    END IF;
    RETURN QUERY
        SELECT s.entite_id, s.utilisateur_id, u.email, a.prenoms::text, s.objet
        FROM saas.signalement s
        JOIN identite.utilisateur u ON u.id = s.utilisateur_id
        JOIN referentiel.agent a ON a.id = u.agent_id
        WHERE s.id = p_id;
END;
$$;

CREATE FUNCTION saas.console_traiter_demande(p_id uuid, p_statut text, p_texte text, p_interne boolean, p_par text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    UPDATE saas.demande_demo d SET statut = coalesce(p_statut, d.statut) WHERE d.id = p_id;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    IF p_texte IS NOT NULL THEN
        INSERT INTO saas.echange (demande_id, auteur, auteur_nom, texte)
        VALUES (p_id, CASE WHEN p_interne THEN 'NOTE' ELSE 'EQUIPE' END, p_par, p_texte);
    END IF;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION saas.console_signalements(integer), saas.console_demandes(integer),
                       saas.console_traiter_signalement(uuid, text, text, boolean, text),
                       saas.console_traiter_demande(uuid, text, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.console_signalements(integer), saas.console_demandes(integer),
                          saas.console_traiter_signalement(uuid, text, text, boolean, text),
                          saas.console_traiter_demande(uuid, text, text, boolean, text) TO sigp_app;

SELECT socle.transferer_propriete();
