-- =============================================================================
-- SIGP — amorçage DÉVELOPPEMENT uniquement (callback Flyway afterMigrate)
-- Socle minimal : organisation de rattachement + agents + utilisateurs + profils.
-- Pas de localisations, nomenclature, fournisseurs, inventaire, compta démo, etc.
-- Les données métier se reconstruisent pas à pas depuis l’UI.
-- Comptes Keycloak : infra/keycloak/realm-sigp.json
-- =============================================================================

-- Compte de connexion de l'API : hérite de sigp_app (sans contournement de la RLS)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sigp_api') THEN
        CREATE ROLE sigp_api LOGIN PASSWORD 'sigp_api_dev' IN ROLE sigp_app;
    END IF;
END $$;

-- Organisation minimale (FK agents / utilisateurs) — à enrichir ensuite dans l’UI
INSERT INTO referentiel.groupe (id, code, libelle, cree_par) VALUES
    ('10000000-0000-0000-0000-000000000001', 'DEMO', 'Groupe de démonstration', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (id) DO NOTHING;

INSERT INTO referentiel.entite (id, groupe_id, code, raison_sociale, devise_tenue, date_debut_premier_exercice, cree_par) VALUES
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'PILOTE',
     'Société pilote SA', 'XOF', '2026-01-01', '00000000-0000-0000-0000-000000000000'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'FILIALE',
     'Filiale de démonstration SARL', 'XOF', '2026-01-01', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (id) DO NOTHING;

INSERT INTO referentiel.structure (id, entite_id, parent_id, code, libelle, niveau, cree_par) VALUES
    ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', NULL, 'PILOTE', 'Société pilote SA', 'ENTITE', '00000000-0000-0000-0000-000000000000'),
    ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'DPAT', 'Direction du patrimoine', 'DIRECTION', '00000000-0000-0000-0000-000000000000'),
    ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'DAF', 'Direction administrative et financière', 'DIRECTION', '00000000-0000-0000-0000-000000000000'),
    ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', NULL, 'FILIALE', 'Filiale de démonstration SARL', 'ENTITE', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (id) DO NOTHING;

INSERT INTO referentiel.agent (id, entite_id, matricule, nom, prenoms, structure_id, email_professionnel, cree_par) VALUES
    ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'M0001', 'TRAORE', 'Kouassi', '30000000-0000-0000-0000-000000000002', 'k.traore@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'M0002', 'BAMBA', 'Awa', '30000000-0000-0000-0000-000000000002', 'a.bamba@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'M0003', 'OUEDRAOGO', 'Mariam', '30000000-0000-0000-0000-000000000003', 'm.ouedraogo@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'M0004', 'KONE', 'Ibrahim', '30000000-0000-0000-0000-000000000002', 'i.kone@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('40000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'M0005', 'KONATE', 'Fatou', '30000000-0000-0000-0000-000000000002', 'f.konate@pilote.example', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (id) DO NOTHING;

-- identifiant_externe = preferred_username du jeton Keycloak
INSERT INTO identite.utilisateur (id, agent_id, entite_rattachement_id, identifiant_externe, email, cree_par) VALUES
    ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'k.traore', 'k.traore@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'a.bamba', 'a.bamba@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'm.ouedraogo', 'm.ouedraogo@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('50000000-0000-0000-0000-000000000004', '40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'admin.kone', 'i.kone@pilote.example', '00000000-0000-0000-0000-000000000000'),
    ('50000000-0000-0000-0000-000000000005', '40000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'f.konate', 'f.konate@pilote.example', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (id) DO NOTHING;

-- Attributions actives (≠ demandeur / approbateur, Q-46)
INSERT INTO identite.attribution_profil (id, utilisateur_id, profil_id, statut, demande_par, approuve_par, approuve_le, motif, cree_par)
SELECT a.id::uuid, a.utilisateur::uuid, p.id, 'ACTIVE', '00000000-0000-0000-0000-000000000000',
       '00000000-0000-0000-0000-000000000001', now(), 'Amorçage développement', '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'DIRECTEUR_PATRIMOINE'),
    ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'DETENTEUR'),
    ('60000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000002', 'GESTIONNAIRE_PATRIMOINE'),
    ('60000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000002', 'DETENTEUR'),
    ('60000000-0000-0000-0000-000000000005', '50000000-0000-0000-0000-000000000003', 'DIRECTEUR_FINANCIER'),
    ('60000000-0000-0000-0000-000000000006', '50000000-0000-0000-0000-000000000004', 'ADMIN_SYSTEME'),
    ('60000000-0000-0000-0000-000000000007', '50000000-0000-0000-0000-000000000005', 'ADMIN_FONCTIONNEL'),
    ('60000000-0000-0000-0000-000000000008', '50000000-0000-0000-0000-000000000002', 'MEMBRE_COMMISSION'),
    ('60000000-0000-0000-0000-000000000009', '50000000-0000-0000-0000-000000000005', 'AGENT_INVENTAIRE'),
    ('60000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000002', 'AGENT_INVENTAIRE')
) AS a (id, utilisateur, profil)
JOIN identite.profil p ON p.code = a.profil
ON CONFLICT (id) DO NOTHING;

INSERT INTO identite.perimetre_attribution (attribution_id, type_element, element_id, entite_id, cree_par)
SELECT v.attribution::uuid, 'ENTITE', v.entite::uuid, v.entite::uuid, '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002'),
    ('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000001'),
    ('60000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001')
) AS v (attribution, entite)
ON CONFLICT (attribution_id, type_element, element_id) DO NOTHING;

-- Droits UI pour reconstruire les référentiels / comptes pas à pas
INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT p.id, perm.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'
FROM identite.profil p
JOIN identite.permission perm ON
  (perm.objet = 'structure' AND perm.action = 'gerer')
  OR (perm.objet = 'liste-valeur' AND perm.action = 'gerer')
  OR (perm.objet = 'taux-change' AND perm.action = 'saisir')
  OR (perm.objet = 'attribut-dynamique' AND perm.action = 'gerer')
  OR (perm.objet = 'utilisateur' AND perm.action IN ('lire', 'creer', 'suspendre'))
  OR (perm.objet = 'agent' AND perm.action = 'gerer')
  OR (perm.objet = 'attribution' AND perm.action = 'creer')
  OR (perm.objet = 'profil' AND perm.action = 'lire')
  OR (perm.objet = 'parametre-entite' AND perm.action = 'lire')
WHERE p.code IN ('GESTIONNAIRE_PATRIMOINE', 'ADMIN_FONCTIONNEL', 'DIRECTEUR_PATRIMOINE')
ON CONFLICT (profil_id, permission_id) DO NOTHING;
