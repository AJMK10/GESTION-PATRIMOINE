# Inventaire de couverture fonctionnelle SIGP (Gestion Patrimoine)

Légende des statuts utilisés pour la comparaison marché : **LIVRÉ** (API + UI opérationnels), **PARTIEL** (tranche T1 / sous-ensemble du contrat OpenAPI ou UI incomplète), **CONÇU NON LIVRÉ** (spécifié + OpenAPI/DB mais pas d’implémentation runtime), **HORS LOT 1** (reporté L2/L3 ou exclu).

Sources exclusives : dépôt local au 01/12/2026. Aucune source web.

---

## Domaines fonctionnels : LIVRÉ / PARTIEL / CONÇU / documenté seulement

### Takeaway

La conception lot 1 est déclarée terminée (73 stories « prêtes », 444 opérations OpenAPI, 128 tables) et la synthèse de réalisation affirme que le « métier principal L1 » est couvert en tranches T1 ; en revanche le monorepo ne livre réellement que `apps/api` + `apps/web`, avec de nombreux parcours encore PARTIELS (sous-ensemble métier) et plusieurs contrats OpenAPI sans contrôleur.

### Cited Findings

- Conception lot 1 **terminée** (phases 1–7) : 89 EF, 51 ENF, 57 RG, 73 stories, 565 scénarios, 128 tables / 14 migrations initiales citées, OpenAPI 444 opérations / 401 schémas — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- Pilote : entreprise privée, SYSCOHADA révisé, Côte d’Ivoire — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- Carte des stories : 9 modules L1 tous à l’état **Prête** (identité, référentiel, patrimoine/acquisition, mouvement, comptabilité, inventaire, sortie, workflow/documents, reporting) — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md)
- Journal de livraison runtime (extraits) : US-010→019, US-020→029, US-031, US-040→047 (T1), US-050→060 (T1), US-070→079 (T1), US-080→083 (T1), US-090/091/095/101/103 (T1), US-002 ; conclusion « Lot L1 métier principal couvert » — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- Applications présentes : uniquement `apps/api` et `apps/web` (pas d’app mobile dans `apps/`) — structure monorepo observée
- UI AdminKit : vues organisation, localisations, nomenclature, fournisseurs, contrats, agents, imports, commandes, pièces d’entrée, biens, étiquetage, panier, portail, IEC, exercices, écritures, valorisation, rapports, campagnes, dossiers sortie, perte/vol, circuits, reprises, utilisateurs, tâches, notifications, tableau de bord — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx)
- OpenAPI : ~378 chemins `/api/v1/...` listés dans le contrat — [packages/contracts/openapi.yaml](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/packages/contracts/openapi.yaml)
- Contrats OpenAPI **sans** contrôleur runtime trouvé : `/api/v1/eclatements/*`, `/api/v1/delegations*`, `/api/v1/rapports-personnalises*`, `/api/v1/modeles-document*`, `/api/v1/audit/*` — contraste [packages/contracts/openapi.yaml](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/packages/contracts/openapi.yaml) vs absence de matches dans `apps/api/src`
- Plusieurs livraisons marquées explicitement **T1** (sous-ensemble) : transferts `CHANGEMENT_LOCAL` uniquement ; simulation plan **linéaire** ; valorisation `REVISION_DUREE` / `VALORISATION_BIEN_ANCIEN` seulement ; schemas comptables en lecture ; dérogatoires en GET — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; [apps/api/src/comptabilite/operations-valorisation.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/comptabilite/operations-valorisation.service.ts) ; [apps/api/src/comptabilite/plans-amortissement.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/comptabilite/plans-amortissement.service.ts)

### Inferences

- Pour une analyse d’écarts marché, traiter « T1 livrée » comme **PARTIEL** : le parcours nominal existe, mais pas la couverture fonctionnelle complète de la story/OpenAPI.
- Le gap le plus structurant n’est pas l’absence de modules L1 dans les docs, mais l’écart **contrat OpenAPI complet ↔ implémentation T1 + UI AdminKit**.
- Les domaines « seulement documentés » au sens runtime concernent surtout : app mobile native, générateur de rapports personnalisés, délégations, éclatement de lot, modèles de documents, consultation audit dédiée, consolidation multi-sociétés (US-104).

### Gaps

- Pas de matrice US × statut runtime officielle hors narration de `synthese-conception.md` ; le statut « Prête » de la carte des stories = spécification, pas livraison code.
- Couverture exacte UI vs chaque endpoint T1 non auditée écran par écran (ex. rapprochements, dérogatoires, simulations plan : présence API confirmée, profondeur UI non exhaustivement vérifiée).
- US-001 (SSO+MFA), US-003 (gestion fine profils/seuils), US-005 (paramétrage entité complet) : socle présent, périmètre exact non détaillé story-par-story dans la synthèse au-delà d’US-002/091/095.

---

## Modules : référentiel, biens, mouvements, inventaire, compta, maintenance, sortie, reporting, mobile, GED, workflow, multi-entité

### Takeaway

Tous les modules métier L1 (hors maintenance) ont une empreinte API+UI significative ; maintenance / parc auto / immobilier dédié sont **HORS LOT 1** ; mobile est **CONÇU** (ADR + API sync) mais **non livré** comme application ; multi-entité est **LIVRÉ** au niveau cloisonnement/sélection, pas consolidation.

### Cited Findings

#### Référentiel — **LIVRÉ**

- Stories US-010→019 livrées (structures → imports CSV) — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- API : structures, localisations, catégories/attributs, fournisseurs/marques/modèles, contrats, listes, taux, agents, masque code, modèles étiquettes, imports — contrôleurs sous `apps/api/src/referentiel/`
- UI : Organisation, Localisations, Nomenclature, Fournisseurs, Contrats, Listes & taux, Agents, Codification, Imports — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx)
- Schéma DB `referentiel` — [db/migrations/V003__referentiel.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V003__referentiel.sql)

#### Biens / immobilisations / acquisition — **LIVRÉ** (éclatement **CONÇU NON LIVRÉ**)

- US-020→029, US-031 livrées (commandes, PV, entrées hors achat, étiquetage, IEC, décomposition, GED bien, liste/fiche, correction, reprise) — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- UI Biens, Commandes, Pièces d’entrée, Étiquetage, IEC, Reprise — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx)
- OpenAPI `/biens/{id}/eclatements` + `/eclatements/{id}/*` présent — [packages/contracts/openapi.yaml](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/packages/contracts/openapi.yaml)
- Aucun fichier `*eclat*` sous `apps/api/src` → US-030 runtime **CONÇU NON LIVRÉ**
- Regroupement de biens explicitement **reporté L2** (R-02) ; éclatement prévu L1 — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md) ; [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)

#### Mouvements / portail détenteur — **PARTIEL**

- T1 livrés : affectations, transferts **CHANGEMENT_LOCAL uniquement**, restitutions, panier, détenteurs, historique/situation, quitus, annulation, portail mes-biens / pièces à signer — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- UI Panier, Portail, onglets fiche bien — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx) ; [apps/web/src/panier.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/panier.tsx) ; [apps/web/src/portail.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/portail.tsx)
- Prêts (EF-MVT-03) en **L2** — [docs/07-securite/matrice-rbac.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/07-securite/matrice-rbac.md) ; [docs/01-cadrage/note-de-cadrage.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/01-cadrage/note-de-cadrage.md)
- Signature pièce : endpoint `POST .../signatures` implémenté — [apps/api/src/mouvement/pieces-mouvement.controller.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/mouvement/pieces-mouvement.controller.ts)

#### Inventaire — **PARTIEL** (web API **LIVRÉ** T1 ; mobile app **CONÇU NON LIVRÉ**)

- Campagnes, zones, ouverture, paquet sync, constats, rapprochement, écarts, validation/clôture, avancement : T1 livrés + UI Campagnes — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; `apps/api/src/inventaire/` ; [apps/web/src/campagnes.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/campagnes.tsx)
- ADR mobile : React Native / Expo + SQLCipher, sync lots idempotents, 7 j hors ligne (Q-75) — [docs/04-architecture/adr/ADR-007-mobile-hors-ligne.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/04-architecture/adr/ADR-007-mobile-hors-ligne.md)
- Aucun package `apps/mobile` dans le monorepo → client mobile non livré
- RFID UHF reporté L2 — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md) (Q-14)

#### Comptabilité / amortissements — **PARTIEL**

- Livré T1 : exercices/périodes, clôture/réouverture, plans COMPTABLE/FISCAL à MES, simulation linéaire, traitements dotation, valorisation (2 types), schémas (lecture), écritures + lots export + transmission, rapprochement, dérogatoires (GET), clôture annuelle — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- UI Exercices, Écritures, Valorisation — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx)
- Modèle DB : méthodes `LINEAIRE | DEGRESSIF | UNITES_OEUVRE | NON_AMORTISSABLE` ; table `coefficient_degressif` **livrée vide** — [db/migrations/V007__comptabilite.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V007__comptabilite.sql)
- Runtime simulation : refuse les méthodes autres que `LINEAIRE` / `NON_AMORTISSABLE` — [apps/api/src/comptabilite/plans-amortissement.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/comptabilite/plans-amortissement.service.ts)

#### Maintenance — **HORS LOT 1** (+ empreinte minimale)

- Exigences MNT/AUTO/IMMO Must reportées L2 (Q-07) — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md)
- Permissions L2 : `ordre-travail:*`, `plan-maintenance:gerer`, `exploitation-vehicule:*`, `immobilier:*`, `demande-equipement:*` — [docs/07-securite/matrice-rbac.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/07-securite/matrice-rbac.md)
- Aucune table `maintenance` / `ordre_travail` dans `db/migrations`
- Contrats type `MAINTENANCE` existent en référentiel (US-015), sans module OT — [apps/api/src/referentiel/contrats/contrats.controller.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/referentiel/contrats/contrats.controller.ts)
- Statut bien `EN_MAINTENANCE` prévu dans le cycle / code biens/sortie — [apps/web/src/biens.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/biens.tsx) ; avis « réparer » sans maintenance en L1 — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)

#### Sortie / réforme — **LIVRÉ** (T1)

- US-080→083 : dossiers, commission, exécution, perte/vol + UI Réforme / Perte — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; `apps/api/src/sortie/` ; [apps/web/src/dossiers-sortie.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/dossiers-sortie.tsx)
- Schéma `sortie` — [db/migrations/V009__sortie.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V009__sortie.sql)

#### Reporting / dashboard — **PARTIEL**

- US-100 tableau de bord API+UI — [apps/api/src/socle/pilotage/tableau-de-bord.controller.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/socle/pilotage/tableau-de-bord.controller.ts) ; [apps/web/src/tableau-de-bord.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/tableau-de-bord.tsx)
- US-101 : états E01–E10, E16, E18 en CSV (catalogue code) — [apps/api/src/reporting/rapports.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/reporting/rapports.service.ts) ; UI États — [apps/web/src/rapports.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/rapports.tsx)
- Formats XLSX/PDF annoncés dans le catalogue OpenAPI/service mais production T1 orientée CSV — [apps/api/src/reporting/rapports.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/reporting/rapports.service.ts)
- US-102 rapports personnalisés : OpenAPI présent, **aucun** contrôleur runtime — [packages/contracts/openapi.yaml](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/packages/contracts/openapi.yaml)
- US-103 export réversibilité T1 (manifeste) livré — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; [db/migrations/V030__export_reversibilite.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V030__export_reversibilite.sql)
- US-104 consolidation multi-sociétés : story L1 **Prête**, non citée comme livrée dans la synthèse — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md)
- États E11–E13 en **lot 2** — [docs/01-cadrage/note-de-cadrage.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/01-cadrage/note-de-cadrage.md)

#### Mobile / offline — **CONÇU NON LIVRÉ** (API sync **PARTIEL/LIVRÉ**)

- Voir inventaire + ADR-007 ci-dessus ; endpoints paquet / sync constats livrés côté serveur
- Jetons pour app mobile prévus (ADR-005 cité dans code) — [apps/api/src/socle/authentification/jeton.service.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/socle/authentification/jeton.service.ts)

#### GED / documents — **PARTIEL**

- US-026 dépôt/liste/téléchargement sur bien livré ; contrôleur documents étendu (liste globale, dépôt) — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; [apps/api/src/socle/documents/documents.controller.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/socle/documents/documents.controller.ts)
- Schéma `document` + workflow/notification — [db/migrations/V010__workflow_document_notification.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V010__workflow_document_notification.sql)
- OCR scannés en L2 ; L1 plein texte PDF natifs — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md) (Q-29) ; [docs/04-architecture/adr/ADR-009-recherche-postgresql.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/04-architecture/adr/ADR-009-recherche-postgresql.md)
- US-093 modèles document : OpenAPI `/modeles-document` sans implémentation trouvée

#### Workflow — **PARTIEL**

- Moteur interne ADR-012 ; US-090 lecture définitions circuit + UI Circuits ; US-091 corbeille tâches ; US-095 notifications — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; [apps/api/src/socle/circuits/circuits.controller.ts](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/api/src/socle/circuits/circuits.controller.ts) ; [apps/web/src/circuits.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/circuits.tsx) ; [apps/web/src/taches.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/taches.tsx)
- Paramétrage complet circuits / délégation US-004 : délégations OpenAPI sans contrôleur

#### Multi-entité — **PARTIEL** (cloisonnement **LIVRÉ** ; consolidation **CONÇU NON LIVRÉ**)

- RLS / cloisonnement entité ADR-011 ; schéma multi-entités — [docs/04-architecture/adr/ADR-011-cloisonnement-entite-rls.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/04-architecture/adr/ADR-011-cloisonnement-entite-rls.md) ; [db/migrations/V012__securite_rls_roles.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V012__securite_rls_roles.sql)
- UI sélecteur d’entité de travail (US-007) — [apps/web/src/application.tsx](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/apps/web/src/application.tsx)
- `type_organisation` PRIVE/PUBLIC + `referentiel_comptable` — [db/migrations/V003__referentiel.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V003__referentiel.sql)

### Inferences

- Pour un comparatif commercial, SIGP L1 se positionne déjà sur le cœur « fiche bien + mouvements + inventaire campagne + amortissement linéaire + réforme », mais reste faible sur : maintenance/OT, mobile terrain, reporting avancé, transferts multi-niveaux, méthodes d’amortissement avancées.
- Les contrats de maintenance en référentiel ne doivent pas être comptés comme un module GMAO.

### Gaps

- Profondeur exacte des transferts hors `CHANGEMENT_LOCAL` (service/site/entité) : conçus (EF-MVT-02) mais T1 documenté comme local seulement ; pas de preuve de livraison des autres modes.
- US-094 signature tablette manuscrite : signature simple API présente ; couverture UI tablette non vérifiée.
- Webhooks lot 2 mentionnés dans le guide API — [docs/06-api/guide-api.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/06-api/guide-api.md) — hors périmètre runtime actuel.

---

## Différé lot 2 / backlog / hors périmètre

### Takeaway

Le lot 2 concentre maintenance, parc auto, immobilier dédié, prêts, demande d’équipement, RFID, OCR, signature avancée, connecteurs externes et états E11–E13 ; le magasin consommables et le secteur public « comptabilité-matières » sont hors pilote ; le skill générique propose un phasage plus tardif que le cadrage retenu (Q-07).

### Cited Findings

- **Lot 2 explicite** (note de cadrage §8) : MNT ; AUTO ; IMMO (fiches dédiées, SIG, gestion locative) ; prêts (MVT-03) ; demande d’équipement (ACQ-01) ; signature avancée ; RFID ; OCR ; interfaces achats, SIRH, SIGFiP ; consolidation État ; crédit-bail, refacturation ; états E11–E13 ; webhooks — [docs/01-cadrage/note-de-cadrage.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/01-cadrage/note-de-cadrage.md)
- Must reportés L2 par Q-07 : EF-MNT-02/03/04, EF-AUTO-01/02, EF-IMMO-01 (stories à écrire) — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md)
- Must **non retenus** pour le pilote privé : EF-PUB-01/02/03 — [docs/03-specifications/carte-des-stories.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/carte-des-stories.md)
- Regroupement de biens → L2 (R-02) ; seul éclatement en L1 — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Portail détenteur : demandes/déclarations hors perte-vol → L2 (Q-30) — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Module magasin (stocks consommables) : hors L1 **et** L2 (Q-28) — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- IFRS en **L3** ; plans comptable+fiscal+dérogatoires en L1 (Q-08) — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Lot 3 (Could) : PIL-05, AUTO-05, IMMO-05, PUB-06, ENT-05, anglais, GED externe, télématique — [docs/01-cadrage/note-de-cadrage.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/01-cadrage/note-de-cadrage.md)
- Permissions L2 listées (14 permissions dédiées) — [docs/07-securite/matrice-rbac.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/07-securite/matrice-rbac.md) ; [docs/07-securite/concordance-permissions-api.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/07-securite/concordance-permissions-api.md)
- Incident minimal L1 ; ordre de travail → L2 (Q-55) — [docs/03-specifications/module-mouvement.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/03-specifications/module-mouvement.md)
- Skill générique (référence méthode) place amortissements/inventaire en « Lot 2 » et maintenance/GED en « Lot 3 » — **phasage générique non aligné** sur le cadrage projet retenu — [SKILL_SIGP_COMPLET.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/SKILL_SIGP_COMPLET.md) vs [docs/01-cadrage/note-de-cadrage.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/01-cadrage/note-de-cadrage.md)

### Inferences

- Pour le gap-analyse marché, distinguer : (a) **HORS LOT 1 conçu** (permissions/ADR présents) vs (b) **hors produit pilote** (PUB, magasin).
- Ne pas utiliser le découpage lots du skill générique comme source de vérité projet ; le cadrage Q-07 / note de cadrage prévaut.

### Gaps

- Backlog produit au-delà de L2/L3 (priorisation commerciale, tickets) non trouvé hors docs de conception.
- Contenu détaillé des états E11–E13 non inventorié ici (hors lot 1).

---

## Spécificités comptables / fiscales SYSCOHADA & Côte d’Ivoire déjà modélisées

### Takeaway

Le modèle données et le paramétrage d’entité portent explicitement SYSCOHADA révisé, XOF, plans comptable+fiscal, dérogatoires, prorata/arrondi paramétrables et structure d’états type annexe immobilisations ; les **valeurs fiscales concrètes** (coefficients dégressifs, comptes, maquettes) sont volontairement non livrées et restent à confirmer DAF — le moteur T1 exécute surtout le **linéaire mensuel**.

### Cited Findings

- Pilote privé SYSCOHADA révisé, Côte d’Ivoire — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; Q-01/Q-02 — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Colonne entité `referentiel_comptable` ∈ {`SYSCOHADA_REVISE`, `IFRS`, `PLAN_COMPTABLE_ETAT`} ; défaut `SYSCOHADA_REVISE` ; `type_organisation` PRIVE/PUBLIC — [db/migrations/V003__referentiel.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V003__referentiel.sql)
- `parametre_entite` : `plans_actifs` COMPTABLE/FISCAL/IFRS ; `convention_prorata` / `_fiscal` (JOURS_REELS, TRENTE_360, MOIS_ENTIERS) ; `mode_arrondi` ; journal immobilisations **sans valeur livrée** — [db/migrations/V003__referentiel.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V003__referentiel.sql)
- Q-03 arrondi XOF 0 décimale, demi supérieur, dernière annuité absorbe l’écart — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Q-05 coefficients dégressifs : table paramétrable **vide** ; dégressif indisponible tant que non validée — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md) ; COMMENT table — [db/migrations/V007__comptabilite.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V007__comptabilite.sql)
- Q-08 : plans comptable + fiscal + dérogatoires L1 ; IFRS L3 — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Q-24 : devises XOF (tenue) + EUR + USD ; EUR/XOF parité 655,957 — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Q-79 : structure E02 type notes annexes SYSCOHADA (brut ouverture/mvt/clôture, amortissements, VNC) ; maquette DAF à appliquer en mise en page — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md)
- Création auto plans COMPTABLE/FISCAL à la 1re mise en service selon `plans_actifs` — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; seed démo plans COMPTABLE+FISCAL — [infra/flyway/dev/afterMigrate.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/infra/flyway/dev/afterMigrate.sql)
- US-060 dérogatoires : API GET livrée — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; table `ligne_derogatoire` — [db/migrations/V007__comptabilite.sql](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations/V007__comptabilite.sql)
- Conformité données personnelles : loi ivoirienne 2013-450 / ARTCI dans le pack sécurité — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md) ; [docs/07-securite/protection-donnees-personnelles.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/07-securite/protection-donnees-personnelles.md)
- Synthèse : **33 points DAF/fiscaliste** encore à confirmer (prorata, coefficients, comptes/schémas US-056, export ERP…) ; « paramètres sans valeur livrée » — [docs/00-pilotage/synthese-conception.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/synthese-conception.md)
- Noyau public (CMAT / comptabilité-matières) : modèle prêt, **non développé en L1** — [docs/00-pilotage/registre-des-decisions.md](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/docs/00-pilotage/registre-des-decisions.md) (Q-01, Q-02)

### Inferences

- « Modélisé SYSCOHADA » ≠ « règles fiscales CI pré-chargées » : le produit est un **moteur paramétrable** calé sur le référentiel SYSCOHADA, avec jeu fiscal à saisir.
- Avantage concurrentiel documenté : bi-plan COMPTABLE/FISCAL + dérogatoires + multi-devises XOF dès L1 pour un pilote privé OHADA.
- Risque comparatif : tant que coefficients/comptes ne sont pas validés, un logiciel du marché avec barèmes CI préconfigurés peut paraître plus « prêt fiscal ».

### Gaps

- Liste exhaustive des comptes SYSCOHADA seedés (classe 2 / 28 / 68…) non inventoriée fichier par fichier dans cette note.
- Calcul runtime exact du dérogatoire (génération vs simple lecture) : GET livré ; génération automatique lors des traitements non confirmée ici.
- Maquette PDF officielle E02 SYSCOHADA : structure décidée, rendu PDF non prouvé en T1 (CSV dominant).

---

## Annexe — Matrice synthétique modules × statut (utile gap-analyse)

| Module                    | Statut             | Preuve principale                                                      |
| ------------------------- | ------------------ | ---------------------------------------------------------------------- |
| Identité / admin          | PARTIEL            | US-002/091/095 livrés ; délégations/audit/modeles OpenAPI sans runtime |
| Référentiel               | LIVRÉ              | US-010–019 + UI                                                        |
| Patrimoine / acquisition  | LIVRÉ              | US-020–029, 031 + UI ; US-030 CONÇU NON LIVRÉ                          |
| Mouvements / portail      | PARTIEL            | T1 local + portail ; prêts HORS LOT 1                                  |
| Comptabilité              | PARTIEL            | Linéaire + exercices/écritures ; dégressif/UO modèle vide/non exécuté  |
| Inventaire web            | LIVRÉ (T1)         | Campagnes API+UI                                                       |
| Inventaire mobile         | CONÇU NON LIVRÉ    | ADR-007 ; pas d’app                                                    |
| Sortie / réforme          | LIVRÉ (T1)         | US-080–083                                                             |
| Maintenance / AUTO / IMMO | HORS LOT 1         | Q-07 ; pas de tables                                                   |
| Workflow                  | PARTIEL            | Circuits lecture + tâches ; paramétrage/délégation incomplets          |
| GED                       | PARTIEL            | Dépôt bien + liste ; OCR/modeles L2 ou non livrés                      |
| Reporting / dashboard     | PARTIEL            | TDB + E01–E10/E16/E18 CSV ; US-102/104 non livrés                      |
| Multi-entité              | PARTIEL            | Sélecteur + RLS ; pas consolidation                                    |
| Magasin consommables      | HORS LOT 1 (et L2) | Q-28                                                                   |
| Secteur public CMAT       | HORS LOT 1         | Q-01/Q-02                                                              |

Migrations domaine présentes : V002 identité → V010 workflow/document ; V007 compta ; V008 inventaire ; V009 sortie ; V013 reporting vues ; V030 réversibilité — [db/migrations/](file:///c:/Users/AHOULOU/Desktop/GESTION%20PATRILOINE/db/migrations).
