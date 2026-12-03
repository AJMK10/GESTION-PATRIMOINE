# Glossaire — langage omniprésent du SIGP

| Champ | Valeur |
|-------|--------|
| Phase | 2 — Modélisation du domaine métier |
| Version / date | 1.0 — 30/11/2026 |
| Statut | **Validé** le 30/11/2026 |
| Sources | CDC v1.0 (glossaire §1, Partie II, §16) ; méthode SIGP (partie 2) |

Règle d'usage : les termes de la colonne **Nom technique** sont utilisés **à l'identique**
dans le code (classes en `PascalCase`, propriétés en `camelCase`), l'API (ressources en
`kebab-case` au pluriel) et la base de données (`snake_case` au singulier). Lorsque le CDC
et la méthode divergent, le terme du CDC est retenu.

## 1. Organisation et référentiels

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Groupe | Niveau de consolidation de plusieurs entités (groupe de sociétés) | `Groupe` / `groupe` | CDC F-ADM-03, ENT-01 |
| Entité | Entité juridique (société) : unité de cloisonnement des données, de tenue de compte, de devise et d'exercice. Toute donnée métier porte un `entite_id` (RG-T01) | `Entite` / `entite` | CDC §16 |
| Structure | Nœud de l'organisation interne d'une entité : direction, service, sous-service | `Structure` / `structure` | CDC F-ADM-03 |
| Centre de coût | Axe analytique porté par une structure ; un transfert inter-services en change | `CentreCout` / `centre_cout` | CDC F-ADM-03 |
| Projet | Axe d'affectation possible d'un bien (MVT-01) | `Projet` / `projet` | CDC §4.3 |
| Localisation | Nœud de l'arborescence géographique : pays → région → ville → site → bâtiment → étage → local | `Localisation` / `localisation` | CDC F-ADM-04 |
| Site | Localisation de type site (siège, agence, entrepôt, chantier…) | `Localisation` de `type = SITE` | CDC F-ADM-04 |
| Local | Localisation de plus bas niveau, porteuse d'un QR code de local | `Localisation` de `type = LOCAL` | CDC F-ADM-04 |
| Agent | Personne du référentiel du personnel ; peut exister sans compte utilisateur | `Agent` / `agent` | CDC RG-ADM-01 |
| Utilisateur | Compte de connexion rattaché à un agent | `Utilisateur` / `utilisateur` | CDC F-ADM-01 |
| Profil | Ensemble de droits objet × action, attribué à un utilisateur | `Profil` / `profil` | CDC F-ADM-02 |
| Périmètre | Restriction d'un droit à des entités, sites, structures, catégories et un seuil de montant | `Perimetre` / `perimetre` | CDC F-ADM-02 |
| Délégation | Transfert temporaire et tracé de droits d'un utilisateur à un autre | `Delegation` / `delegation` | CDC F-ADM-02 |
| Fournisseur | Tiers fournisseur de biens ou de prestations | `Fournisseur` / `fournisseur` | CDC F-ADM-07 |
| Famille / Sous-famille / Catégorie | Les trois niveaux de la nomenclature des biens ; la catégorie porte comptes, méthode, durée, seuil, nature et attributs | `Categorie` (`niveau` = FAMILLE, SOUS_FAMILLE, CATEGORIE) | CDC F-ADM-05 |
| Attribut dynamique | Champ supplémentaire défini par catégorie (type, obligatoire, défaut, format) | `DefinitionAttribut` / `ValeurAttribut` | CDC F-ADM-06 |
| Référentiel secondaire | Liste de valeurs paramétrable (motifs, états physiques, modes d'acquisition, sources de financement…) | `ValeurReferentiel` (`type_referentiel`) | CDC F-ADM-07, RG-T10 |
| Masque de code | Gabarit de génération du code bien, ex. `{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}` | `MasqueCode` | CDC F-ADM-08 |

## 2. Biens

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Patrimoine | Ensemble des biens, droits et obligations détenus ou contrôlés par l'entité et ayant une valeur économique ou de service | `patrimoine` (module) | CDC §1 |
| Bien | Élément identifiable du patrimoine, suivi individuellement (ou en lot) par une fiche unique | `Bien` / `bien` | CDC §16 |
| Fiche bien | Dossier unique d'un bien : identification, acquisition, localisation, affectation, valorisation, maintenance, documents, historique | vue de l'agrégat `Bien` | CDC §1 « fiche d'immobilisation » |
| Code bien | Identifiant unique, immuable, jamais réattribué, généré selon le masque | `codeBien` / `code_bien` | CDC F-BIEN-02, RG-ADM-04 |
| Ancien code | Code d'origine conservé lors de la reprise | `ancienCode` | CDC F-BIEN-02 |
| Identifiant d'étiquette | Valeur encodée dans le code-barres, le QR ou la puce RFID | `identifiantEtiquette` | CDC F-BIEN-02 |
| Nature | Classement calculé : immobilisation, bien de faible valeur, consommable (option) | `nature` ∈ `IMMOBILISATION`, `FAIBLE_VALEUR`, `CONSOMMABLE` | CDC F-ADM-05, RG-BIEN-01 |
| Immobilisation | Bien destiné à servir durablement (> 12 mois) dont la valeur dépasse le seuil d'immobilisation ; inscrit à l'actif et amorti s'il est amortissable | `nature = IMMOBILISATION` | CDC §1 |
| Bien de faible valeur | Bien durable sous le seuil : suivi physiquement, passé en charge, non amorti | `nature = FAIBLE_VALEUR` | CDC §1 |
| Seuil d'immobilisation | Valeur à partir de laquelle un bien d'une catégorie est immobilisé | `seuilImmobilisation` | CDC REF-06 |
| Lot (de biens) | Bien géré globalement avec une quantité > 1 (ex. 50 chaises) ; peut être éclaté | `Bien` avec `quantite > 1` | CDC F-BIEN-02, RG-BIEN-06 |
| Bien parent / Composant | Bien décomposé en éléments à durées d'utilité distinctes, ou accessoire rattaché | `bienParentId` | CDC ACQ-07 |
| État physique | État constaté : neuf, bon, moyen, mauvais, hors service | `etatPhysique` (référentiel) | CDC F-ADM-07 |
| Statut | Situation du bien dans son cycle de vie (cf. `modele-domaine.md` §2) ; jamais saisi directement | `statut` | CDC p. 16 |
| Immobilisation en cours | Dossier cumulant factures et décomptes (travaux, logiciel) avant mise en service vers une ou plusieurs fiches biens | `ImmobilisationEnCours` | CDC F-ACQ-06 |
| Mode d'acquisition (mode d'entrée) | Achat, production immobilisée, don, legs, transfert entrant, apport, crédit-bail, mise à disposition, régularisation d'inventaire, reprise initiale | `modeEntree` | CDC F-ACQ-05 |
| Valeur d'acquisition HT | Prix d'achat hors taxes | `valeurAcquisitionHt` | CDC F-BIEN-03 |
| Frais accessoires | Transport, installation, droits de douane | `fraisAccessoires` | CDC F-BIEN-03 |
| Valeur d'origine | Valeur brute = valeur HT + frais accessoires | `valeurOrigine` | CDC F-BIEN-03 |
| Source de financement | Origine des fonds (fonds propres, bailleur, emprunt…) | `sourceFinancement` | CDC F-BIEN-03 |
| Date d'acquisition | Date d'entrée juridique du bien | `dateAcquisition` | CDC F-BIEN-03 |
| Date de mise en service | Date de début d'utilisation, point de départ de l'amortissement | `dateMiseEnService` | CDC RG-CPT-01 |

## 3. Mouvements et détention

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Détenteur (affectataire) | Agent, service ou pool responsable d'un bien | `Detenteur` (agent ou structure) | CDC §1 « affectataire » |
| Affectation | Rattachement daté d'un bien à un détenteur, une structure et un local ; une seule active à la fois | `Affectation` / `affectation` | CDC F-MVT-01, RG-BIEN-03 |
| Type d'affectation | Individuelle, collective, pool | `typeAffectation` | CDC F-BIEN-04 |
| Pièce de mouvement | Document numéroté, validé et signé qui modifie la situation d'un ou plusieurs biens | `PieceMouvement` / `piece_mouvement` | CDC §16 |
| Ligne de mouvement | Bien concerné par une pièce, avec origine, destination et état constaté | `LigneMouvement` / `ligne_mouvement` | CDC §16 |
| PV de prise en charge | Pièce d'affectation signée par le détenteur | `typePiece = PV_PRISE_EN_CHARGE` | CDC F-MVT-01 |
| Bordereau de transfert | Pièce de transfert inter-services, inter-sites ou inter-entités | `typePiece = BORDEREAU_TRANSFERT` | CDC F-MVT-02 |
| Fiche de prêt | Pièce de prêt temporaire avec date de retour prévue | `typePiece = FICHE_PRET` | CDC F-MVT-03 |
| PV de décharge | Pièce de restitution | `typePiece = PV_DECHARGE` | CDC F-MVT-04 |
| Attestation de non-détention (quitus) | Document délivré quand un agent a restitué tous ses biens | `AttestationNonDetention` | CDC F-MVT-04 |
| Panier de mouvements | Sélection temporaire de biens (par scan) sur laquelle une opération est lancée en une fois | `Panier` | CDC F-MVT-05 |
| Engagement | Situation d'un bien inclus dans une pièce non terminée ; interdit tout autre mouvement | `engagementPieceId` | CDC RG-MVT-01 |

## 4. Inventaire

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Campagne d'inventaire | Opération planifiée de recensement physique sur un périmètre | `CampagneInventaire` | CDC F-INV-01 |
| Type de campagne | Général annuel, tournant, partiel, contradictoire de passation, inopiné | `typeCampagne` | CDC F-INV-01 |
| Zone | Ensemble de locaux confié à une équipe | `ZoneInventaire` | CDC F-INV-01 |
| Équipe / Inventoriste / Chef d'équipe | Agents chargés du comptage d'une zone ; le chef d'équipe arbitre les conflits | `EquipeInventaire` | CDC F-INV-01, RG-INV-03 |
| Photographie théorique (snapshot) | Liste figée des biens attendus à l'ouverture de la campagne | `InstantaneTheorique` | CDC RG-INV-01 |
| Constat | Résultat d'un scan : bien, zone, état, photo, GPS, agent, horodatage | `Constat` | CDC §16 |
| Simple / double comptage | Un ou deux comptages indépendants par zone | `modeComptage` | CDC F-INV-01 |
| Écart d'inventaire | Résultat de rapprochement différent de « conforme » | `EcartInventaire` | CDC F-INV-04 |
| Résultat de rapprochement | Conforme, déplacé, changement d'état, manquant, excédentaire, doublon d'étiquette | `resultatRapprochement` | CDC F-INV-04 |
| Fiche provisoire | Fiche créée sur le terrain pour un bien sans étiquette | `FicheProvisoire` | CDC F-INV-02 |
| Commission d'inventaire | Membres nommés qui signent le PV et le registre | `CommissionInventaire` | CDC INV-06 |

## 5. Valorisation et comptabilité

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Plan d'amortissement | Calcul de la dépréciation d'un bien selon un type de plan, une méthode, une durée et une base | `PlanAmortissement` | CDC F-CPT-01 |
| Type de plan | Comptable (obligatoire), fiscal, IPSAS/IFRS | `typePlan` ∈ `COMPTABLE`, `FISCAL`, `IFRS` | CDC F-CPT-01 |
| Méthode | Linéaire, dégressive, unités d'œuvre, non amortissable | `methode` | CDC F-CPT-02 |
| Base amortissable | Montant à amortir ; dotation linéaire = (base − valeur résiduelle) ÷ durée | `baseAmortissable` | CDC F-CPT-02 |
| Valeur résiduelle | Valeur estimée en fin d'utilisation | `valeurResiduelle` | CDC F-CPT-02 |
| Durée d'utilité | Durée d'amortissement en mois | `dureeMois` | CDC F-BIEN-05 |
| Prorata temporis | Proportion de la dotation correspondant à la durée d'usage de la période | `conventionProrata` | CDC CPT-01 |
| Coefficient dégressif | Multiplicateur du taux linéaire selon la durée (valeurs **À CONFIRMER**) | `coefficientDegressif` | CDC F-CPT-02 |
| Unité d'œuvre | Mesure d'usage (km, heures machine) pour la méthode par unités d'œuvre | `uniteOeuvre` | CDC F-CPT-02 |
| Ligne d'amortissement | Dotation d'un plan sur une période, avec cumul et VNC | `LigneAmortissement` | CDC §16 |
| Dotation | Montant de l'amortissement d'une période | `dotation` | méthode |
| Cumul des amortissements | Somme des dotations depuis la mise en service | `cumulAmortissements` | CDC F-BIEN-05 |
| VNC | Valeur nette comptable = valeur d'origine − cumul des amortissements − dépréciations | `vnc` | CDC F-BIEN-05 |
| Taux de vétusté | Cumul des amortissements ÷ base amortissable du plan comptable (décision Q-37, **À CONFIRMER** par la DAF) | `tauxVetuste` | CDC F-BIEN-05, PIL-01 |
| Amortissement dérogatoire | Écart entre plan fiscal et plan comptable | `amortissementDerogatoire` | CDC RG-CPT-04 |
| Dépréciation / Reprise | Perte de valeur constatée par comparaison avec la valeur recouvrable, et son annulation | `Depreciation` | CDC F-CPT-03 |
| Réévaluation | Nouvelle valeur d'un bien, avec écart de réévaluation | `Reevaluation` | CDC F-CPT-03 |
| Révision de durée | Changement prospectif de la durée d'utilité à partir de la VNC | `RevisionDuree` | CDC F-CPT-03 |
| Dépense ultérieure | Ajout de valeur à un bien ou création d'un composant | `DepenseUlterieure` | CDC F-CPT-03 |
| Opération de valorisation | Terme générique pour révision, dépréciation, reprise, réévaluation, dépense ultérieure | `OperationValorisation` | CDC F-CPT-03 |
| Exercice | Période comptable annuelle d'une entité | `Exercice` | CDC F-ADM-07 |
| Période | Subdivision de l'exercice (mois) pouvant être clôturée | `Periode` | CDC F-CPT-06 |
| Clôture mensuelle / annuelle | Verrouillage des mouvements d'une période / gel des dotations de l'exercice | `Cloture` | CDC F-CPT-06 |
| Réouverture | Levée exceptionnelle et tracée d'une clôture | `Reouverture` | CDC F-CPT-06 |
| Traitement de dotation | Calcul des dotations d'une période, en simulation puis en définitif | `TraitementDotation` | CDC F-CPT-04 |
| Schéma comptable | Paramétrage des comptes débit / crédit par catégorie et par événement | `SchemaComptable` | CDC F-CPT-05 |
| Écriture | Enregistrement comptable généré par un événement, composé de lignes débit / crédit | `Ecriture`, `LigneEcriture` | CDC §16 |
| Lot d'export | Ensemble d'écritures transmises à l'ERP, avec statut Généré / Transmis / Intégré / Rejeté | `LotExport` | CDC F-CPT-05 |
| Rapprochement comptable | Comparaison par compte du fichier des immobilisations et de la balance générale | `RapprochementComptable` | CDC F-CPT-07 |

## 6. Sortie

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Réforme | Décision de retirer définitivement un bien de l'actif | `Reforme` | CDC §1 |
| Proposition de sortie | Demande motivée de retrait d'un ou plusieurs biens | `DossierSortie` au statut `PROPOSE` | CDC F-SOR-01 |
| Dossier de sortie | Dossier regroupant les biens proposés, l'avis de la commission, le mode et l'exécution | `DossierSortie` | CDC §16 |
| Commission de réforme | Instance qui examine les propositions et émet un avis par bien | `CommissionReforme` | CDC F-SOR-02 |
| Avis | Réformer, réparer, réaffecter | `avis` | CDC F-SOR-02 |
| PV de réforme | Procès-verbal signé de la commission | `typePiece = PV_REFORME` | CDC F-SOR-02 |
| Mode de sortie | Cession / vente, vente aux enchères, don, destruction / mise au rebut, vol / perte, restitution, transfert sortant | `modeSortie` | CDC F-SOR-03 |
| Résultat de cession | Prix de cession − VNC à la date de sortie (plus ou moins-value) | `resultatCession` | CDC RG-SOR-02 |
| Dossier de perte | Dossier ouvert pour un bien manquant ou non restitué, imputable à un agent | `DossierSortie` avec `motif = PERTE` ou `VOL` | CDC RG-MVT-04 |

## 7. Transverse

| Terme | Définition | Nom technique | Source |
|-------|-----------|---------------|--------|
| Circuit (workflow) | Suite d'étapes de validation paramétrée pour un type de pièce | `DefinitionCircuit`, `InstanceCircuit`, `Tache` | CDC F-WKF-01 |
| Valideur | Utilisateur à qui une tâche de validation est assignée ; jamais l'initiateur (RG-DRT-01) | `valideur` | CDC F-WKF-01 |
| Numéro de pièce | Numéro séquentiel sans trou par type, entité et exercice | `numeroPiece` | CDC RG-T07 |
| Document | Fichier versionné rattaché à un objet, avec empreinte | `Document` | CDC §16 |
| Modèle de document | Gabarit éditable (PV, bordereau, étiquette, attestation) | `ModeleDocument` | CDC F-WKF-03 |
| Signature simple | Validation authentifiée et horodatée | `SignatureSimple` | CDC F-WKF-04 |
| Piste d'audit | Journal inaltérable de toutes les actions, avec valeur avant / après | `JournalAudit` / `journal_audit` | CDC SEC-04 |
| Incident | Déclaration de panne, perte ou dommage par un détenteur | `Incident` | CDC F-MNT-01, RG-MVT-03 |
| Notification | Message in-app, e-mail ou SMS envoyé suite à un événement | `Notification` | CDC F-WKF-05 |

## 8. Termes écartés ou renommés

| Terme de la méthode | Terme retenu | Raison |
|---------------------|--------------|--------|
| `Organisation`, `organisation_id` | `Entite`, `entite_id` | Vocabulaire du CDC (§16, RG-T01) |
| `codePatrimoine` | `codeBien` | CDC F-BIEN-02 « Code bien » |
| `Mouvement` (une ligne = un bien) | `PieceMouvement` + `LigneMouvement` | Le CDC prévoit des pièces multi-biens (§16, F-MVT-05) |
| `Immobilisation` (table séparée) | `nature` du bien + `PlanAmortissement` | Le CDC porte la nature sur le bien et prévoit plusieurs plans |
| `CEDE`, `DETRUIT`, `PERDU_VOLE` | `SORTI` + `modeSortie` ; `MANQUANT` | Statuts du CDC p. 16 |
| `Cession` (agrégat) | `DossierSortie` | CDC §16 |
