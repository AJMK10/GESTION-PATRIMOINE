# Synthèse de fin de conception — SIGP

| Champ | Valeur |
|-------|--------|
| Version / date | 1.0 — 01/12/2026 |
| Statut | Conception du lot 1 **terminée** (phases 1 à 7) ; en attente des confirmations listées au §3 |
| Méthode | `SKILL_SIGP_COMPLET.md` |
| Pilote | Entreprise privée, SYSCOHADA révisé, Côte d'Ivoire |

## 1. Critères de sortie des phases

| Phase | Critère de sortie (méthode) | Résultat | Preuve |
|-------|-----------------------------|----------|--------|
| 1 — Cadrage | 100 % des exigences numérotées et priorisées, questions transmises, lot 1 validé | **Atteint** : 89 exigences fonctionnelles, 51 non fonctionnelles, 57 règles ; lot 1 validé par la MOA | `01-cadrage/note-de-cadrage.md` |
| 2 — Domaine | Glossaire, diagramme d'états, règles numérotées et rattachées | **Atteint** : 17 contextes, cycle de vie T01 à T25, scénarios Gherkin par règle | `02-domaine/` |
| 3 — Spécifications | Chaque exigence Must couverte par au moins une story prête | **Atteint** : 73 stories, toutes prêtes ; 565 scénarios d'acceptation ; 100 / 100 exigences Must du lot 1 couvertes | `03-specifications/`, `00-pilotage/matrice-tracabilite.md` |
| 4 — Architecture | C4 niveaux 1 à 3, ADR, exigences non fonctionnelles chiffrées | **Atteint** : 13 ADR, arbitrages D-14 à D-18, objectifs chiffrés (p95 < 2 s, RPO ≤ 15 min, RTO 4 h, 500 000 biens) | `04-architecture/` |
| 5 — Données | Schéma, contraintes, index, historisation, migrations versionnées | **Atteint** : 128 tables, RLS sur 111 tables, 14 migrations Flyway rejouées sans erreur sur PostgreSQL 16 + PostGIS le 01/12/2026 | `05-donnees/modele-donnees.md`, `db/migrations/` |
| 6 — API | OpenAPI écrit avant le code et validé par lint | **Atteint** : OpenAPI 3.1, 444 opérations, 401 schémas, 89 codes d'erreur ; Redocly 0 erreur, Spectral sans anomalie | `packages/contracts/`, `06-api/guide-api.md` |
| 7 — Sécurité | OIDC + MFA, RBAC + périmètre, séparation des tâches, ASVS L2, audit inaltérable, données personnelles | **Atteint** : 15 rôles + 3 comptes de service, 148 permissions, analyse de risques EBIOS RM, exigences ASVS 4.0.3 L2, dossier loi 2013-450 / ARTCI | `07-securite/` |

## 2. Revue de cohérence (01/12/2026)

La revue a croisé les livrables des phases 2 à 7 et corrigé les écarts ; les décisions sont
dans le registre (§4 et §5) :

- cycle de vie complété : sortie technique d'un transfert inter-sociétés (T22) ; perte ou vol
  d'un bien en stock ou en transit (T23, T24) et retour en magasin (T25) — migration `V014` ;
- valideur des écarts d'inventaire aligné sur le CDC (directeur du patrimoine) ; avis
  « réparer » sans maintenance en lot 1 ; regroupement de biens reporté en lot 2 ;
- définition unique du taux de vétusté ; durée hors ligne portée à 7 jours ;
- noms de ressources API harmonisés dans les spécifications et l'architecture
  (`/taches-asynchrones`, `/pieces-mouvement`, `/lots-export`) ; web authentifié via le BFF ;
- dettes des ADR levées : PostgreSQL sur VM Patroni, Valkey, stockage objet ;
- lacune comblée : langue et libellés externalisés (ENF-ERG-02, architecture §6.8) ;
- statuts mis à jour : note de cadrage (questions tranchées), carte des stories (toutes prêtes).

## 3. Confirmations à obtenir avant la recette

Ces décisions sont appliquées dans la conception ; toutes les valeurs comptables et fiscales
sont des **paramètres sans valeur livrée**, leur confirmation ne change pas le code. Détail
de chaque point dans `registre-des-decisions.md`.

| Interlocuteur | Nombre | Points | Les plus structurants |
|---------------|-------:|--------|-----------------------|
| DAF (avec fiscaliste / expert-comptable) | 33 | Q-03 à Q-06, Q-10, Q-16, Q-21, Q-24, Q-31, Q-37, Q-39, Q-47, Q-49 à Q-53, Q-60 à Q-69, Q-78, Q-79, Q-101, Q-102, R-10, D-17 | Convention de prorata (Q-04), coefficients dégressifs (Q-05), arrondi (Q-03, D-17), comptes et schémas d'écritures (US-056, Q-60 à Q-66), format d'export ERP (Q-16) |
| MOA (directeur du patrimoine) | 25 | Q-02, Q-11, Q-14, Q-18 à Q-20, Q-27, Q-32, Q-47, Q-48, Q-54 à Q-56, Q-69, Q-71, Q-76, Q-77, Q-106, Q-108, Q-109, R-01, R-02, R-05, R-06, D-16 | Perte d'un bien en stock (R-01), regroupement en L2 (R-02), seuils de validation (Q-32), budget du stockage objet (D-16) |
| DSI | 8 | Q-15 à Q-17, Q-104, Q-108, D-14 à D-16 | Hébergement (Q-15), annuaire (Q-17), topologie PostgreSQL (D-14), coffre de secrets (Q-104) |
| RSSI | 5 | Q-13, Q-45, Q-75, Q-103, R-07 | Facteurs d'authentification (Q-45), durée hors ligne (Q-75) |
| DPO / juriste | 5 | Q-26, Q-100, Q-105, Q-107, Q-108 | Durées de conservation et anonymisation (Q-26, Q-100), formalités ARTCI |

## 4. Index des livrables

| Domaine | Fichiers |
|---------|----------|
| Pilotage | `00-pilotage/registre-des-decisions.md` (v1.1), `matrice-tracabilite.md` (générée par `tools/tracabilite/generer_matrice.py`), ce document |
| Cadrage | `01-cadrage/note-de-cadrage.md` |
| Domaine | `02-domaine/glossaire.md`, `modele-domaine.md`, `regles-de-gestion.md` |
| Spécifications | `03-specifications/carte-des-stories.md` et 9 fichiers `module-*.md` |
| Architecture | `04-architecture/dossier-architecture.md`, `adr/ADR-001` à `ADR-013` |
| Données | `05-donnees/modele-donnees.md`, `db/migrations/V001` à `V014` |
| API | `packages/contracts/openapi.yaml` (+ `redocly.yaml`, `.spectral.yaml`), `06-api/guide-api.md` |
| Sécurité | `07-securite/matrice-rbac.md`, `analyse-risques.md`, `exigences-securite-asvs.md`, `protection-donnees-personnelles.md` |

## 5. Suite : phase 8 (réalisation)

Itération 0, dans l'ordre de la méthode :

1. dépôt monorepo (arborescence du dossier d'architecture §9), CI (lint, tests du socle contre
   Keycloak, contrôle des frontières de modules, lint OpenAPI, rejeu des migrations sur une base
   vide puis avec le jeu de démonstration, matrice régénérée) ;
2. Docker Compose de développement (PostgreSQL + PostGIS, Keycloak, MinIO, Valkey, Mailpit,
   Gotenberg) ;
3. socle : authentification via BFF, cloisonnement par entité, audit chaîné, outbox,
   numérotation sans trou ;
4. critère de sortie : un utilisateur se connecte, voit un tableau de bord vide (atteint en
   développement) ; la CI exécute les tests du socle ; le workflow `Intégration` déploie les
   images et contrôle `/sante` à chaque fusion sur `main`. La signature des images et le registre
   attendent l'hébergement (Q-15).

Ordre des modules ensuite : celui de la carte des stories §1 (identité, référentiel,
patrimoine et acquisition, mouvements, comptabilité, inventaire, sortie, workflow et
documents, reporting) ; le moteur de workflow minimal est livré avec le socle car les
mouvements en dépendent.

Itération 1 (référentiel) : US-010 à US-019 livrées (structures → imports CSV).
Types d’import opérationnels : AGENTS, STRUCTURES, LOCALISATIONS, FOURNISSEURS (CSV ;
XLSX et option « lignes valides seulement » : à confirmer / hors OpenAPI actuelle).

Itération patrimoine : US-020 à US-024 livrées (commandes ; PV ; entrées hors achat ;
étiquetage T02 ; immobilisations en cours : ouverture IEC-, décomptes DIC- validés DAF,
mise en service PMS- DPAT puis DAF, fiches RECEPTIONNE, UI AdminKit).

US-027 (liste / recherche biens), US-028 (fiche lecture à onglets AdminKit) et US-025
tranche 1 (lister / rattacher / détacher composants, RG-BIEN-05) livrées.

US-025 tranche 2 livrée : pièce `PIECE_DECOMPOSITION` (DCP-), soumission, validation DAF
(SoD), création des biens enfants COMPOSANT et baisse de la valeur résiduelle du parent ;
UI onglet Décomposition AdminKit.

US-026 (GED : dépôt / liste / téléchargement sur bien, types TYPE_DOCUMENT V026) et
export CSV `POST /biens/exports` (sync ≤10k, sinon tâche `EXPORT_BIENS`) livrés ;
UI onglet Documents + bouton Export.

US-029 livrée : `PATCH /biens/{id}` (champs libres, If-Match, merge-patch) ;
pièce `CORRECTION_FICHE` (COR-, seed V027) soumise à la création, validation /
rejet DAF (SoD), écriture `CORRECTION_ACQUISITION` si écart de valeur ; UI fiche
(édition descriptive + demande de correction).

US-040 T1 livrée : raccourci `POST /biens/{id}/affectations` (PV_PRISE_EN_CHARGE),
soumission / validation DPAT (SoD) / signature → `CLOTURE` ; création
`mouvement.affectation` + mise à `EN_SERVICE` ; historique
`GET /biens/{id}/affectations` ; UI onglet Localisation.

US-041 T1 livrée : `POST /biens/{id}/transferts` pour `CHANGEMENT_LOCAL` uniquement
(BTR-), validation → effets + `CLOTURE` ; local B2-110 seed démo.

US-042 T1 livrée : `POST /biens/{id}/restitutions` (PV_DECHARGE PVD-), signature →
`EN_STOCK` + magasin de retour (constat RESTITUE/ENDOMMAGE).

US-045 T1 livrée : panier `GET/POST/DELETE /paniers/courant…` (ajout scan code/étiquette,
vidage, aperçu d’éligibilité, conversion AFFECTATION → un PV multi-lignes brouillon) ;
UI « Panier » AdminKit.

US-043 T1 livrée : `GET /detenteurs/{agent|structure}/{id}` (+ `/biens`, `/quitus`) ;
US-044 T1 livrée : `GET /biens/{id}/historique` et `/situation` ; onglet Historique fiche bien.
US-042 quitus T1 : `POST /agents/{id}/attestations-non-detention` (ATT-), signature DPAT
(SoD, V028 brouillon) → `DELIVREE`/`CLOTUREE`.
US-050 T1 livrée : `GET/POST /exercices`, `GET /exercices/{id}/periodes`, `GET /periodes` ;
création d’exercice + 12 périodes mensuelles ; UI AdminKit « Exercices ».

US-070 T1 livrée : `GET/POST /campagnes-inventaire`, `GET /campagnes-inventaire/{id}` ;
création en `PREPARATION` (périmètre sites/loc/structures/catégories, commission,
mapping AVERTIR↔SIGNALER) ; UI AdminKit « Campagnes ».

US-046 T1 livrée : `POST /pieces-mouvement/{id}/annulation` — retrait (non validée →
`ANNULEE` sans numéro) ou contre-pièce `ANN-` (`CONTRE_PIECE_ANNULATION` / DB
`PIECE_ANNULATION`) ; validation SoD → rétablissement situation antérieure
(1re MES sans dotation → `EN_STOCK`) ; garde `ANNULATION_IMPOSSIBLE_MOUVEMENT_POSTERIEUR`
et `CHAMP_COMPTABLE_VERROUILLE`.

US-071 T1 livrée : `POST /campagnes-inventaire/{id}/zones`, `POST …/ouverture` (202 +
tâche `RAPPROCHEMENT_INVENTAIRE` TERMINEE) ; SoD créateur≠ouvreur ; commission + zone
obligatoires ; instantané théorique figé ; statut `OUVERTE` ; UI bouton « Ouvrir ».
RG-INV-02 T1 : validation / création de mouvement refusée (`CAMPAGNE_INVENTAIRE_OUVERTE`)
si local du bien dans une campagne ouverte en mode `BLOQUER`.

US-058 T1 livrée : `POST /periodes/{id}/cloture` (séquence `PERIODE_PRECEDENTE_OUVERTE`,
blocage si pièces SOUMIS/EN_VALIDATION, événement `CLOTURE_MENSUELLE`).

US-051 T1 livrée : création automatique des plans (`COMPTABLE` / `FISCAL` selon
`parametre_entite.plans_actifs`) à la 1re mise en service ; lecture
`GET /biens/{id}/plans-amortissement`, `GET /plans-amortissement/{id}` (+ lignes).

US-080 T1 livrée : `GET/POST /dossiers-sortie`, `GET /dossiers-sortie/{id}`,
`POST …/soumission` (numéro `DSO-`, biens `PROPOSE_REFORME`) ; seed commission
`COM-REF-01` ; UI AdminKit « Réforme ».
US-081 T1 livrée : lecture commissions ; `POST …/examen` ; `PUT …/lignes/{id}/avis` ;
`POST …/pv-reforme` (`PRF-`, quorum) ; `POST …/approbation` (SoD, T17/T15/T16) ;
profil seed `MEMBRE_COMMISSION` pour a.bamba ; UI actions Examen / Avis+PV / Approuver.

US-053 T1 livrée : `POST /traitements-dotation` (202 + tâche, simulation / définitif
linéaire mensuel), `GET /traitements-dotation/{id}`, `POST …/validation` (SoD DAF≠DPAT,
lignes `COMPTABILISEE`) ; droit `traitement-dotation:valider` seedé sur DPAT.

US-082 T1 livrée : `POST /dossiers-sortie/{id}/execution`, `GET /executions-sortie/{id}`,
`POST …/soumission`, `POST …/validation` (SoD DAF, `EXS-`/`OSO-`, biens `SORTI`,
dossier `EXECUTE`, arrêt des plans).

US-083 T1 livrée : `GET/POST /declarations-perte`, `GET …/{id}`,
`POST …/qualification` (SoD déclarant≠qualificateur, T11 `MANQUANT`, dossier
`PERTE_VOL` `PROPOSE`, numéro `DPV-`) ; droit `perte-vol:qualifier` seedé sur DPAT ;
UI AdminKit « Perte / vol ».

US-058 suite T1 livrée : `POST /periodes/{id}/reouvertures` (motif, `ROU` à la
validation), `GET /reouvertures/{id}`, `POST …/validation|rejet` (SoD DAF≠DPAT) ;
période repasse `OUVERTE` ; UI « Rouvrir » sur période clôturée.

US-054 T1 livrée : `GET/POST /operations-valorisation`, `GET …/{id}`,
`POST …/soumission`, `POST …/validation` — type `REVISION_DUREE` (nouvelle version
de plan `OVA-`, SoD DPAT≠DAF) ; UI AdminKit « Valorisation ».

US-101 T1 livrée : `GET /rapports` (catalogue E01–E03), `GET /rapports/E01?format=csv`
(registre des biens) ; UI AdminKit « États ».

US-072 T1 livrée : `GET /zones-inventaire/{id}/paquet-synchronisation` (biens attendus
instantané + locaux, empreinte, validité 5 j) ; droit `zone:telecharger` seedé GEST.

US-073 / US-074 T1 livrée : `POST /zones-inventaire/{id}/constats:synchroniser`
(lot idempotent, constats + fiches provisoires `PROV-`, zone → `EN_COMPTAGE`) ;
droit `constat:saisir` seedé GEST.

US-077 T1 livrée : `POST /campagnes-inventaire/{id}/rapprochement` (202 + tâche,
résultats CONFORME/DEPLACE/MANQUANT/EXCEDENTAIRE + génération des écarts),
`GET …/resultats` ; campagne → `RAPPROCHEMENT`.

US-078 T1 livrée : `GET …/ecarts`, `POST /ecarts-inventaire/{id}/decision`,
`POST …/lots-regularisation` (LRI), soumission + `POST …/approbation` (SoD,
`ecart:valider`) ; UI campagnes (rapprocher / justifier).

US-079 T1 livrée : `POST …/validation` (202, SoD créateur≠valideur, écarts clos,
PV `PVI-` + registre `RIN-`, statut → `CLOTUREE`) ; UI Valider / clôturer.

US-076 T1 livrée : `GET …/avancement` (attendus/constatés/pourcentage par zone) ; UI.

US-101 suite : E02/E03 CSV (immobilisations, amortissement d’un bien).

US-075 T1 livrée : `POST /zones-inventaire/{id}/validation` → `VALIDEE` ;
dernière zone → campagne `COMPTAGE_TERMINE` ; droit `synchronisation:arbitrer` seedé GEST.

US-055 T1 livrée : opération `VALORISATION_BIEN_ANCIEN` (valeur + durée résiduelle ;
à la validation : `valeur_origine`, plan créé/révisé, cumul 0).

US-056 T1 livrée : `GET /schemas-comptables`, `GET /schemas-comptables/{id}`
(règles + version en vigueur) ; droit `schema-comptable:lire` seedé GEST.

US-057 T1 livrée : `GET /ecritures`, `GET /ecritures/{id}` ; lots d’export
`POST /lots-export` (202, CSV normé), `GET …/{id}`, `/fichier`, `/controle` ;
droits `ecriture:lire|generer` seedés GEST/COMPTABLE/DAF.

US-101 suite : E04 CSV (vue `v_dotations_periode`).

US-059 T1 livrée : `POST /rapprochements-comptables` (balance CSV/JSON, 202),
`GET`, justifications, soumission, validation SoD, rejet ; V029 statuts SOUMIS/REJETE.

US-060 T1 livrée : `GET /amortissements-derogatoires`, `GET /biens/{id}/derogatoires`.

US-058 suite clôture annuelle T1 : `POST /exercices/{id}/cloture` (202),
`GET /clotures-annuelles/{id}`, validation SoD / rejet ; numéro `CLA-` ; UI Exercices.

UI : page Écritures / lots export ; États E01–E06 / E09 / E10 CSV.

US-101 suite : E05/E06/E09/E10 CSV (`v_acquisitions`, `v_sorties`,
`v_ecarts_inventaire`, `v_biens_totalement_amortis`).

US-052 T1 livrée : `POST /simulations-plan` (linéaire mensuel, sans persistance).

US-047 T1 livrée : `GET /portail/mes-biens`, `GET …/{id}`, `GET /portail/pieces-a-signer` ;
droit `portail:consulter` seedé DETENTEUR/GEST ; UI Mon portail.

US-057 suite : `POST /lots-export/{id}/transmission` (+ retransmission) → `TRANSMIS`.

US-090 T1 livrée : `GET /definitions-circuit`, `GET /definitions-circuit/{id}`
(étapes + mapping statuts DB→API) ; droit `circuit:lire` seedé GEST ; UI Circuits.

US-101 suite : E07/E08/E16/E18 CSV (localisation, détenteur, financement, piste d'audit).

US-031 T1 livrée : `POST/GET /reprises`, contrôle à blanc, validation totaux SoD,
chargement → biens `REPRISE_INITIALE` ; UI Reprise.

US-103 T1 livrée : `POST/GET /exports-reversibilite`, approbation SoD / rejet
(V030) ; génération T1 manifeste + tâche `EXPORT_REVERSIBILITE`.

Lot L1 métier principal couvert (acquisition → mouvement → inventaire → compta →
sortie → reporting E01–E10/E16/E18 → reprise → circuits → réversibilité).

Identité interactive (tranche L1) : US-002 (liste / suspension / réactivation / attribution
profil), US-091 (corbeille : prise en charge, approbation, rejet, renvoi), US-095
(notifications in-app + préférences de canaux), shell AdminKit (profil, cloche, badge
tâches) ; seed démo notifications + circuit `DEMO_PATRIMOINE`.

UX AdminKit + comptes : photo de profil (`photo_profil_document_id`, V023), création
assistée agent (matricule) → compte, liste utilisateurs avec avatar / matricule ; shell
collapsable, dropdown notifications, Inter ; `ADMIN_SYSTEME` + `agent:gerer` (V025).
