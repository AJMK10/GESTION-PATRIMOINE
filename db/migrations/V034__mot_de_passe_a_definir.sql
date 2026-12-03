-- Première connexion agent : obligation de définir un mot de passe.
ALTER TABLE identite.utilisateur
  ADD COLUMN IF NOT EXISTS mot_de_passe_a_definir boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN identite.utilisateur.mot_de_passe_a_definir IS
  'Vrai tant que l’utilisateur n’a pas choisi son mot de passe à la première connexion (compte créé par l’admin).';

-- Les comptes déjà présents en démo ont déjà un mot de passe Keycloak.
UPDATE identite.utilisateur SET mot_de_passe_a_definir = false WHERE mot_de_passe_a_definir IS DISTINCT FROM false;
