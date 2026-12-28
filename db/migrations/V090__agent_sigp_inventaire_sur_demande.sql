-- Agent SIGP : l'inventaire complet d'une machine n'est fait que sur demande (installation,
-- bouton « Relever l'inventaire », ou inventaire lancé qui compte son bien), plus chaque jour.
ALTER TABLE supervision.poste
  ADD COLUMN inventaire_demande_le timestamptz,
  ADD COLUMN inventaire_demande_par uuid;
