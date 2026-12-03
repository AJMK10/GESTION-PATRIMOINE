# Modèle du domaine — contextes délimités et cycle de vie du bien

| Champ | Valeur |
|-------|--------|
| Phase | 2 — Modélisation du domaine métier |
| Version / date | 1.0 — 30/11/2026 |
| Statut | **Validé** (décisions Q-33 à Q-36 et Q-38 du 30/11/2026) |
| Hypothèses de cadrage | Pilote **entreprise privée** (SYSCOHADA révisé) ; lot 1 validé ; séparation des tâches non désactivable |

---

## 1. Contextes délimités

| Contexte (module) | Responsabilité | Agrégats principaux | Exigences | Lot |
|-------------------|----------------|---------------------|-----------|-----|
| `identite` | Utilisateurs, profils, périmètres, délégations, authentification | `Utilisateur`, `Profil`, `Delegation` | EF-ADM-01/02, ENF-SEC-01/02/10 | L1 |
| `referentiel` | Entités, structures, localisations, agents, catégories, attributs, fournisseurs, référentiels secondaires, masques | `Entite`, `Structure`, `Localisation`, `Agent`, `Categorie`, `Fournisseur` | EF-REF-01 à 07, EF-ADM-03/04 | L1 |
| `patrimoine` | Fiche bien, codification, étiquetage, nature, composants, lots, immobilisations en cours | `Bien`, `ImmobilisationEnCours` | EF-ACQ-04/06/07, EF-BIEN-01 à 03 | L1 |
| `acquisition` | Commandes / marchés, réception et PV, autres modes d'entrée | `Commande`, `PieceEntree` | EF-ACQ-02/03/05 | L1 (EF-ACQ-01 en L2) |
| `mouvement` | Pièces de mouvement (affectation, transfert, restitution, prêt), affectations, panier, quitus | `PieceMouvement`, `Affectation` | EF-MVT-01 à 07 | L1 (prêt en L2) |
| `inventaire` | Campagnes, zones, photographie théorique, constats, synchronisation, rapprochement, écarts, PV | `CampagneInventaire` | EF-INV-01 à 07 | L1 |
| `comptabilite` | Plans d'amortissement, opérations de valorisation, traitements de dotation, exercices et périodes, clôtures, écritures, export, rapprochement | `PlanAmortissement`, `Exercice`, `TraitementDotation`, `Ecriture`, `LotExport` | EF-CPT-01 à 10, EF-ENT-01/02 | L1 |
| `sortie` | Propositions, commissions de réforme, dossiers de sortie, exécution | `DossierSortie`, `CommissionReforme` | EF-SOR-01 à 05 | L1 |
| `workflow` | Définitions et instances de circuits, tâches, délégation, escalade | `DefinitionCircuit`, `InstanceCircuit` | EF-WKF-01 | L1 |
| `document` | GED, modèles, génération PDF, signature simple, numérotation des pièces | `Document`, `ModeleDocument` | EF-WKF-02 à 04, EF-ACQ-08 | L1 |
| `audit` | Piste d'audit chaînée, journaux de connexion, de traitements et d'échanges | `EntreeAudit` | ENF-SEC-04, EF-ADM-05 | L1 |
| `notification` | Alertes in-app, e-mail, SMS ; préférences ; récapitulatif quotidien | `Notification` | EF-PIL-04 | L1 |
| `reporting` | Tableaux de bord, états E01–E18, générateur de rapports, exports | (lecture seule) | EF-PIL-01 à 06, EF-CPT-07 | L1 |
| `portail` | Libre-service détenteur | (façade sur `mouvement`, `patrimoine`) | EF-PORT-01 | L1 |
| `maintenance` | Incidents, OT, plans préventifs, contrats, garanties | `Incident`, `OrdreTravail`, `Contrat` | EF-MNT-01 à 05 | L2 |
| `parc_auto` | Véhicules, carburant, missions, sinistres | `Vehicule` (extension), `BonCarburant`, `Mission` | EF-AUTO-01 à 05 | L2 |
| `immobilier` | Fiches immeubles, occupations, baux, contentieux, SIG | `Immeuble` (extension), `Bail` | EF-IMMO-01 à 05 | L2 |

### 1.1 Carte des contextes

```mermaid
flowchart LR
    identite --> referentiel
    referentiel --> patrimoine
    acquisition -->|BienReceptionne| patrimoine
    patrimoine --> mouvement
    mouvement -->|BienAffecte, BienTransfere| comptabilite
    patrimoine -->|BienMisEnService| comptabilite
    inventaire -->|EcartRegularise| mouvement
    inventaire -->|ManquantConstate| sortie
    sortie -->|SortieExecutee| comptabilite
    sortie -->|SortieExecutee| patrimoine
    workflow -.->|PieceValidee| mouvement
    workflow -.->|PieceValidee| acquisition
    workflow -.->|PieceValidee| sortie
    workflow -.->|PieceValidee| comptabilite
    comptabilite -->|LotExport| ERP[(ERP / comptabilité)]
    AD[(Annuaire AD)] --> identite
    patrimoine & mouvement & inventaire & comptabilite & sortie --> reporting
    patrimoine & mouvement & comptabilite & sortie & workflow --> audit
    workflow --> notification
```

Règles de collaboration :

- un module ne lit ni n'écrit jamais les tables d'un autre ; il passe par son API
  applicative ou réagit à ses événements (publiés via outbox transactionnelle) ;
- `workflow` est **générique** : il ne connaît pas les règles métier ; il notifie le module
  propriétaire de la pièce (« pièce validée / rejetée ») qui applique les effets ;
- seul `patrimoine` modifie le statut d'un bien, sur demande d'un autre module porteur
  d'une pièce validée (RG-CYC-01).

### 1.2 Événements de domaine

| Événement | Émetteur | Consommateurs | Effet principal |
|-----------|----------|---------------|-----------------|
| `BienReceptionne` | acquisition | patrimoine, comptabilite | Création des fiches ; écriture d'acquisition (Q-38) |
| `BienEtiquete` | patrimoine | — | Passage En stock |
| `BienMisEnService` | patrimoine | comptabilite | Création / activation des plans d'amortissement |
| `BienAffecte`, `BienRestitue` | mouvement | patrimoine, notification, comptabilite (analytique) | Changement de statut et de détenteur |
| `TransfertExpedie`, `TransfertReceptionne` | mouvement | patrimoine, comptabilite | En transit / changement de structure et de centre de coût |
| `ManquantConstate`, `BienRetrouve` | inventaire | patrimoine, sortie | Statut Manquant / retour |
| `EcartRegularise` | inventaire | mouvement, acquisition | Mouvement ou entrée de régularisation |
| `ReformeProposee`, `ReformeApprouvee`, `ReformeRejetee` | sortie | patrimoine | Statuts Proposé à la réforme / Réformé / retour |
| `SortieExecutee` | sortie | patrimoine, comptabilite | Statut Sorti ; dotation jusqu'à la date de sortie ; écritures de sortie |
| `OperationValorisationValidee` | comptabilite | reporting | Recalcul du plan |
| `DotationsComptabilisees`, `PeriodeCloturee`, `ExerciceCloture` | comptabilite | reporting, mouvement | Gel des dotations ; refus des mouvements antérieurs |
| `PieceSoumise`, `PieceValidee`, `PieceRejetee` | workflow | module propriétaire, notification | Application ou abandon des effets |

---

## 2. Cycle de vie du bien (machine à états)

Statuts conformes au CDC p. 16. Le statut ne change **que** par une pièce validée
(RG-CYC-01). Les états terminaux sont en lecture seule.

```mermaid
stateDiagram-v2
    [*] --> RECEPTIONNE : T01 PV de réception validé / autre pièce d'entrée validée
    RECEPTIONNE --> EN_STOCK : T02 étiquetage confirmé par scan
    EN_STOCK --> EN_SERVICE : T03 PV de prise en charge validé
    EN_SERVICE --> EN_STOCK : T04 PV de décharge validé
    EN_SERVICE --> EN_TRANSIT : T05 bordereau inter-sites expédié
    EN_TRANSIT --> EN_SERVICE : T06 bordereau réceptionné
    EN_STOCK --> EN_TRANSIT : T20 bordereau inter-sites expédié (stock)
    EN_TRANSIT --> EN_STOCK : T21 bordereau réceptionné (stock)
    EN_SERVICE --> EN_PRET : T07 fiche de prêt validée (L2)
    EN_PRET --> EN_SERVICE : T08 retour constaté (L2)
    EN_SERVICE --> EN_MAINTENANCE : T09 OT ouvert (L2)
    EN_MAINTENANCE --> EN_SERVICE : T10 OT clôturé (L2)
    EN_SERVICE --> MANQUANT : T11 écart « manquant » validé / déclaration de perte ou vol
    MANQUANT --> EN_SERVICE : T12 bien retrouvé
    EN_SERVICE --> PROPOSE_REFORME : T13 proposition de sortie
    EN_MAINTENANCE --> PROPOSE_REFORME : T14 proposition de sortie
    PROPOSE_REFORME --> EN_SERVICE : T15 rejet / avis « réaffecter » (Q-11)
    PROPOSE_REFORME --> EN_MAINTENANCE : T16 avis « réparer » (L2)
    PROPOSE_REFORME --> REFORME : T17 PV de réforme approuvé
    REFORME --> SORTI : T18 exécution de la sortie validée
    MANQUANT --> SORTI : T19 dossier de perte / vol validé
    EN_TRANSIT --> SORTI : T22 sortie technique (transfert inter-entités)
    EN_STOCK --> MANQUANT : T23 perte / vol déclarée et qualifiée
    EN_TRANSIT --> MANQUANT : T24 non-réception confirmée / perte / vol
    MANQUANT --> EN_STOCK : T25 bien retrouvé (statut antérieur En stock / En transit)
    SORTI --> [*]
```

Statuts :

| Statut | Libellé CDC | Disponible pour l'usage | Amorti (si immobilisation mise en service) | Affectable |
|--------|-------------|:-----------------------:|:------------------------------------------:|:----------:|
| `RECEPTIONNE` | Réceptionné | Non | Non (pas encore mis en service) | Non |
| `EN_STOCK` | En stock | Non | Oui, s'il a déjà été mis en service | **Oui** |
| `EN_SERVICE` | En service | Oui | Oui | **Oui** (réaffectation) |
| `EN_TRANSIT` | En transit | Non | Oui | Non |
| `EN_PRET` | En prêt | Oui (emprunteur) | Oui | Non |
| `EN_MAINTENANCE` | En maintenance | Non | Oui | Non |
| `MANQUANT` | Manquant | Non | Oui, jusqu'à la sortie (**À CONFIRMER**, Q-39) | Non |
| `PROPOSE_REFORME` | Proposé à la réforme | Non | Oui | Non (RG-SOR-01) |
| `REFORME` | Réformé | Non | Oui, jusqu'à la date de sortie (RG-CPT-03) | Non |
| `SORTI` | Sorti de l'actif | — | Arrêté à la date de sortie | Non — lecture seule |

### 2.1 Table des transitions

Rôles : `GEST` = gestionnaire patrimoine, `DPAT` = directeur du patrimoine, `DAF` = directeur
financier, `INV` = inventoriste, `CEQ` = chef d'équipe d'inventaire, `DET` = détenteur,
`CHS` = chef de service, `COM` = commission de réforme, `MNT` = responsable maintenance.
« Initie » et « Valide » sont toujours deux utilisateurs différents (RG-DRT-01).

| ID | De → Vers | Déclencheur (pièce) | Initie | Valide | Préconditions | Effets |
|----|-----------|---------------------|--------|--------|---------------|--------|
| T01 | ∅ → `RECEPTIONNE` | PV de réception (achat) ou pièce d'entrée (don, apport, production, transfert entrant, crédit-bail, mise à disposition, régularisation) | GEST | DPAT | RG-ACQ-02 ; catégorie active ; RG-BIEN-02 ; doublon RG-BIEN-07 | Création des fiches (une par unité ou un lot, RG-ACQ-03) ; code bien généré (RG-ADM-04) ; nature calculée (RG-BIEN-01) ; écriture d'acquisition générée **à la validation de la pièce d'entrée** si immobilisation (décision Q-38) ; ordre d'entrée numéroté ; audit |
| T02 | `RECEPTIONNE` → `EN_STOCK` | Confirmation d'étiquetage par scan | GEST | — (acte technique) | Étiquette imprimée ; scan correspondant au code bien | `identifiantEtiquette` confirmé ; audit |
| T03 | `EN_STOCK` → `EN_SERVICE` | PV de prise en charge (affectation) | GEST / CHS | DPAT ou CHS selon circuit + signature DET | RG-ACQ-04 (étiquette, localisation, date de mise en service) ; RG-MVT-01 ; période ouverte (RG-T06) ; RG-INV-02 | Affectation active créée (RG-BIEN-03) ; à la **première** mise en service : `dateMiseEnService` fixée et plans d'amortissement créés (RG-CPT-01) ; notification DET |
| T04 | `EN_SERVICE` → `EN_STOCK` | PV de décharge (restitution) | GEST | DPAT + signature DET | Constat d'état ; RG-MVT-01 | Affectation clôturée ; si bien manquant ou endommagé → incident / dossier de perte (RG-MVT-04) ; quitus si plus aucun bien détenu |
| T05 | `EN_SERVICE` → `EN_TRANSIT` | Bordereau de transfert inter-sites expédié | GEST (cédant) | Circuit : service cédant → service receveur → patrimoine + logistique | RG-MVT-01 ; périmètre sur les deux structures | Bien à la charge du cédant (RG-MVT-02) ; bordereau d'expédition |
| T06 | `EN_TRANSIT` → `EN_SERVICE` | Bordereau réceptionné | GEST (receveur) | Responsable du site receveur | Constat d'état à réception | Nouvelle affectation ; changement de structure et centre de coût (événement analytique) ; écart → incident (RG-MVT-03) |
| T20 / T21 | `EN_STOCK` → `EN_TRANSIT` → `EN_STOCK` | Bordereau inter-sites expédié puis réceptionné, entre deux magasins | GEST (cédant) | Responsable logistique + patrimoine | RG-MVT-01 ; périmètre sur les deux sites | Comme T05 / T06, sans affectation à un détenteur ; le statut d'arrivée est toujours le statut de départ (décision Q-33) |
| — | `EN_SERVICE` → `EN_SERVICE` | Transfert sans transit (changement de local, inter-services même site) ; réaffectation | GEST | Selon type (F-MVT-02) | RG-MVT-01 | Affectation clôturée et nouvelle créée ; événement analytique si centre de coût différent |
| T07 / T08 | `EN_SERVICE` ↔ `EN_PRET` | Fiche de prêt / retour constaté | GEST | DPAT | Date de retour prévue | **L2** (EF-MVT-03) |
| T09 / T10 | `EN_SERVICE` ↔ `EN_MAINTENANCE` | OT ouvert / OT clôturé | MNT | MNT + validation demandeur | — | **L2** (EF-MNT-02) ; RG-MNT-01 |
| T11 | `EN_SERVICE` → `MANQUANT` | Décision sur écart « manquant » validée (inventaire) ou déclaration de perte / vol par le détenteur, qualifiée | CEQ / DET | DPAT (lot de décisions d'écart, CDC §15 — Q-73) ; GEST pour une déclaration hors inventaire | Écart justifié (RG-INV-05) | Ouverture d'un dossier de sortie motif PERTE / VOL ; imputation à l'agent si applicable (RG-MVT-04) |
| T12 | `MANQUANT` → `EN_SERVICE` | Bien retrouvé (scan ou constat) | GEST / INV | GEST (≠ initiateur) | Dossier de perte non exécuté | Dossier de perte annulé ; régularisation de localisation |
| T13 / T14 | `EN_SERVICE` / `EN_MAINTENANCE` → `PROPOSE_REFORME` | Proposition de sortie | GEST / MNT | — (soumise à la commission) | RG-MVT-01 ; pas de campagne ouverte non traitée sur le bien (méthode RG-014, Q-40) | Bien non affectable (RG-SOR-01) ; si bien parent → proposition des composants (RG-BIEN-05) |
| T15 | `PROPOSE_REFORME` → `EN_SERVICE` | Avis « réaffecter » ou « réparer » (en L1), ou rejet du dossier | COM | DPAT | — | Retour au statut antérieur à la proposition (Q-11) ; avis « réparer » : incident ouvert (Q-55) |
| T16 | `PROPOSE_REFORME` → `EN_MAINTENANCE` | Avis « réparer » avec ordre de travail | COM | DPAT | — | **L2** (EF-MNT-02), inactive en L1 |
| T17 | `PROPOSE_REFORME` → `REFORME` | PV de réforme approuvé par l'autorité compétente (seuils par montant) | COM | DPAT / DG selon seuil (Q-32) | Avis « réformer » | Bien en attente de sortie |
| T18 | `REFORME` → `SORTI` | Exécution de la sortie (acte de cession, PV d'adjudication, acte de don, certificat de destruction, PV de restitution) | GEST | DAF | Période ouverte à la date de sortie (RG-T06) | Dotation jusqu'à la date de sortie (RG-CPT-03) ; VNC et résultat de cession (RG-SOR-02) ; écritures de sortie ; ordre de sortie ; affectation clôturée ; code gelé (RG-SOR-03) |
| T19 | `MANQUANT` → `SORTI` | Dossier de perte / vol validé (plainte, déclaration d'assurance, indemnité) | GEST | DAF | Période ouverte | Comme T18, avec indemnité d'assurance comme produit (comptes **À CONFIRMER**) |
| T22 | `EN_TRANSIT` → `SORTI` | Réception validée chez l'entité receveuse d'un transfert inter-entités (dossier technique, mode `TRANSFERT_SORTANT`) | GEST (cédant) | DAF cédant | Période ouverte des deux entités | Sortie sans résultat de cession, hors état E06 ; création du bien receveur (Q-36) ; décision Q-47 / Q-82 |
| T23 | `EN_STOCK` → `MANQUANT` | Déclaration de perte / vol qualifiée (plainte ou constat signé), **pas** un simple écart d'inventaire | GEST | DPAT | Enquête close ; Q-35 respecté | Ouverture du dossier de perte (US-083) ; décision R-01 |
| T24 | `EN_TRANSIT` → `MANQUANT` | Non-réception confirmée par le receveur après enquête, ou perte / vol déclarée | GEST (receveur) | DPAT | Incident de transit ouvert (RG-MVT-03) | Bien à la charge du cédant (RG-MVT-02) ; dossier de perte ; décision R-01 (Q-54, Q-69) |
| T25 | `MANQUANT` → `EN_STOCK` | Bien retrouvé dont le statut antérieur était `EN_STOCK` ou `EN_TRANSIT` | GEST / INV | GEST (≠ initiateur) | Dossier de perte non exécuté | Comme T12, retour en magasin ; décision R-01 |

Toute autre transition est **interdite** et lève l'erreur métier `BIEN_TRANSITION_INTERDITE`.

### 2.2 Cas particuliers modélisés

| Cas | Modélisation retenue | Statut |
|-----|----------------------|--------|
| Reprise initiale (import) | Le bien est créé directement dans son statut constaté (`EN_SERVICE` ou `EN_STOCK`) avec affectation et cumul d'amortissement repris ; pièce « rapport d'import » | Hypothèse, conforme à F-ACQ-05 « utilisé une seule fois » |
| Transfert inter-entités | Sortie chez le cédant (`SORTI`, mode `TRANSFERT_SORTANT`) + création d'un nouveau bien chez le receveur (mode `TRANSFERT_ENTRANT`, valeur brute et cumul repris), lien `bienOrigineId` ; nouveau code car le masque contient `{ENTITE}` | **Décidé** (Q-36) |
| Immobilisation en cours | Agrégat `ImmobilisationEnCours` séparé ; à la mise en service, création de fiches au statut `EN_STOCK` ou `EN_SERVICE` | Hypothèse (Q-10) |
| Bien en stock transféré entre sites | Autorisé : T20 / T21 | **Décidé** (Q-33) |
| Bien en stock à réformer | Interdit (CDC strict) : le bien doit d'abord être mis en service, ou la MOA fait évoluer la règle | **Décidé** (Q-34) |
| Bien en stock constaté manquant à l'inventaire | Interdit comme transition (CDC strict) : l'écart « manquant » sur un bien en stock reste un écart d'inventaire à justifier (RG-INV-05) sans changement de statut, et le traitement passe par une décision du superviseur. Si l'enquête conclut à une perte ou un vol, une déclaration qualifiée déclenche T23 | **Décidé** (Q-35, R-01) |
| Regroupement de biens | Reporté en **L2** (Q-47) : seul l'éclatement de lot est livré en L1 | **Décidé** (R-02) |
| Composant | Bien enfant suivant son propre cycle de vie ; la sortie du parent propose celle des enfants (RG-BIEN-05) | CDC |
| Lot | Un seul statut pour le lot ; éclatement préalable obligatoire avant tout mouvement partiel (Q-41) | Hypothèse |

---

## 3. Agrégats et invariants

| Agrégat | Invariants garantis dans le domaine |
|---------|-------------------------------------|
| `Bien` | Code immuable ; transitions conformes à §2.1 ; au plus un engagement de pièce en cours ; au plus une affectation active ; `dateMiseEnService ≥ dateAcquisition` ; champs comptables verrouillés après la première dotation comptabilisée (RG-BIEN-04) ; lecture seule si `SORTI` |
| `PieceMouvement` | Numéro sans trou ; statut Brouillon → Soumis → En validation → Validé → (Expédié → Réceptionné) → Clôturé, ou Rejeté / Annulé ; validée ⇒ verrouillée (RG-T04) ; valideur ≠ initiateur |
| `CampagneInventaire` | Photographie figée à l'ouverture ; Préparation → Ouverte → En cours → Comptage terminé → Rapprochement → Validée → Clôturée ; validation impossible tant qu'un écart n'a pas de décision (RG-INV-05) |
| `PlanAmortissement` | Σ dotations ≤ base − valeur résiduelle ; dernière dotation ramène la VNC à la valeur résiduelle (RG-CPT-02) ; lignes comptabilisées en insertion seule (RG-DATA-01) ; révision ⇒ nouvelle version du plan, jamais de modification rétroactive |
| `Exercice` / `Periode` | Ouverte → En clôture → Clôturée ; aucun mouvement à impact comptable daté dans une période clôturée (RG-T06) ; réouverture motivée et tracée |
| `TraitementDotation` | Simulation → Définitif ; un définitif par période, sauf annulation complète tracée (RG-CPT-05) |
| `DossierSortie` | Proposé → En examen → Approuvé / Rejeté → Exécuté → Clôturé ; exécution ⇒ résultat de cession calculé |

---

## 4. Questions ouvertes issues de la phase 2

Numérotation à la suite de la note de cadrage.

| ID | Question | Hypothèse retenue en attendant | Destinataire |
|----|----------|-------------------------------|--------------|
| Q-33 | Un bien **en stock** peut-il être transféré entre sites (entrepôt → entrepôt) ? Le CDC ne prévoit le transit que depuis « En service ». | **Tranchée** : oui (T20 / T21) | MOA |
| Q-34 | Un bien **en stock** (jamais ou plus utilisé) peut-il être proposé à la réforme ? | **Tranchée** : non, CDC strict | MOA |
| Q-35 | Un bien **en stock** ou **réceptionné** peut-il être constaté « Manquant » à l'inventaire ? | **Tranchée** : non, CDC strict (écart traité sans changement de statut) | MOA |
| Q-36 | Le transfert inter-entités crée-t-il un nouveau code bien chez le receveur ? | **Tranchée** : oui (sortie + nouvelle entrée liée) | MOA / DAF |
| Q-37 | Définition exacte du taux de vétusté : cumul ÷ valeur d'origine, ou durée écoulée ÷ durée d'utilité ? | Cumul des amortissements ÷ base amortissable (registre des décisions, Q-37) | DAF |
| Q-38 | À quel moment l'écriture d'acquisition (classe 2 / 481) est-elle générée : à la validation du PV de réception, ou à la réception de la facture ? | **Tranchée** : à la validation du PV de réception (ou de la pièce d'entrée), pour la valeur d'origine | DAF |
| Q-39 | Un bien « Manquant » continue-t-il d'être amorti jusqu'à la validation du dossier de perte ? | Oui, jusqu'à la date de sortie retenue dans le dossier | DAF |
| Q-40 | La règle de la méthode « pas de proposition de réforme pendant une campagne d'inventaire ouverte non traitée » est-elle retenue ? Elle n'est pas dans le CDC. | Non bloquante : simple avertissement, RG-INV-02 s'applique | MOA |
| Q-41 | Un lot peut-il faire l'objet d'un mouvement partiel (ex. transférer 10 chaises sur 50) sans éclatement préalable ? | Non : éclatement obligatoire avant | MOA |
