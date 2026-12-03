# Matrice RBAC — rôles, permissions, périmètres et séparation des tâches

| Champ | Valeur |
|-------|--------|
| Phase | 7 — Sécurité et conformité |
| Version / date | 1.0 — 30/11/2026 |
| Statut | Arrêtée par la MOE (mandat du 30/11/2026) — décisions « À confirmer » signalées |
| Entrées | CDC §3.3, §6.1 (SEC-02, SEC-03), §6.4, §15, F-ADM-02 ; registre des décisions (Q-09, Q-22, Q-23, Q-32, Q-46, D-05, D-11) ; note de cadrage §4.1 ; modèle du domaine §2.1 ; spécifications US-001 à US-047, `module-comptabilite.md`, `module-inventaire.md`, `module-workflow-documents.md`, `module-reporting.md` ; carte des stories (US-080 à US-083) ; dossier d'architecture §4.1, §6.7 |
| Exigences couvertes | ENF-SEC-02, ENF-SEC-03, ENF-ARC-05, EF-ADM-02, RG-T01, RG-DRT-01 |

---

## 0. Conventions

- **Permission** = `objet:action`, en minuscules, `kebab-case`, objets au singulier
  (ex. `piece-mouvement:valider`). Une permission est **atomique** : un cas d'usage exige
  exactement une permission (parfois deux pour les actions composées, indiquées).
- Vocabulaire des actions (CDC F-ADM-02 : consulter, créer, modifier, valider, annuler,
  exporter, imprimer, administrer), précisé ainsi :

| Action | Sens |
|--------|------|
| `lire` | Consulter (listes, fiches, historiques) |
| `creer` | Créer, modifier un brouillon, soumettre, retirer sa pièce non validée |
| `gerer` | Pour un référentiel : créer, modifier, désactiver (pas de cycle de validation) |
| `valider` | Approuver, rejeter ou renvoyer une étape d'un circuit ; toujours ≠ initiateur |
| `approuver` | Valider un acte d'autorité non lié à une pièce saisie (PV de réforme, attribution de profil) |
| `annuler` | Créer une contre-pièce (RG-T04) |
| `exporter`, `imprimer` | Produire un fichier hors de l'application |
| `administrer` | Composer la structure d'un objet de sécurité (profils) |
| autres verbes métier | `signer`, `expedier`, `receptionner`, `cloturer`, `simuler`, `transmettre`… |

- Abréviations des rôles dans la matrice : **ASY** `ADMIN_SYSTEME`, **AFO**
  `ADMIN_FONCTIONNEL`, **DIR** `DIRECTION`, **DPA** `DIRECTEUR_PATRIMOINE`, **GES**
  `GESTIONNAIRE_PATRIMOINE`, **DAF** `DIRECTEUR_FINANCIER`, **CPT** `COMPTABLE`, **CHS**
  `CHEF_SERVICE`, **MNT** `RESPONSABLE_MAINTENANCE`, **PAU** `GESTIONNAIRE_PARC_AUTO`, **INV**
  `AGENT_INVENTAIRE`, **SUP** `SUPERVISEUR_INVENTAIRE`, **COM** `MEMBRE_COMMISSION`, **DET**
  `DETENTEUR`, **AUD** `AUDITEUR`.
- Les décisions de la MOE prises dans ce document sont notées **[MOE]** ; celles qui
  dépendent d'une question nouvelle renvoient à Q-100 à Q-109 (`README.md` §4).

---

## 1. Principes

1. **Refus par défaut.** Toute route de l'API déclare la permission qu'elle exige ; une
   route sans permission déclarée fait échouer la CI (`exigences-securite-asvs.md` V4).
2. **Contrôle côté serveur, à chaque requête**, dans le cas d'usage (permission ×
   périmètre × seuil), puis filtrage des lectures dans les repositories et **Row Level
   Security** PostgreSQL par entité en défense en profondeur (D-11). L'interface ne fait
   que masquer.
3. **Union des attributions, chacune dans son périmètre** (US-003) : un droit porté par
   une attribution ne s'exerce que dans le périmètre de cette attribution.
4. **Séparation des tâches indépendante des profils** : RG-DRT-01 est appliquée par le
   domaine et par une contrainte en base, **non désactivable** pour toute pièce à impact
   patrimonial ou comptable (Q-09).
5. **Administrateur système sans écriture métier** ; cumul avec un profil métier
   interdit (Q-23), sauf le profil de base `DETENTEUR` (§6.2).
6. **Moindre privilège et besoin d'en connaître** : la valorisation, les exports et la
   piste d'audit sont des permissions distinctes de la simple lecture.
7. **Un champ « responsable » ne confère aucun droit** [MOE] : le responsable d'une
   structure ou d'un site (US-010, US-011) n'agit que s'il détient une attribution qui
   porte la permission sur ce périmètre (écart E-10).

---

## 2. Rôles techniques

### 2.1 Rôles métier (15) et correspondance avec le CDC

| Code | Libellé | Acteur CDC §3.3 | Colonne CDC §15 | Mission dans le SIGP | MFA | Profil sensible (approbation Q-46) | Lot |
|------|---------|-----------------|-----------------|----------------------|:---:|:---:|-----|
| `ADMIN_SYSTEME` | Administrateur système | Administrateur système | « Admin. système » | Comptes, attributions, paramètres techniques, supervision ; **aucune écriture métier** (Q-23) | Oui | Oui (second ASY) | L1 |
| `ADMIN_FONCTIONNEL` | Administrateur fonctionnel | — (CDC §6.4) | **Absent** (Q-22) | Référentiels, masques, modèles, circuits, composition des profils | Oui | Oui | L1 |
| `DIRECTION` | Direction générale (DG / ordonnateur) | Direction générale / Ordonnateur | **Absent** | Tableaux de bord, états, consolidation ; approbation des réformes au-delà du seuil DPAT ; approbation des réouvertures demandées par le DAF | Oui | Oui | L1 |
| `DIRECTEUR_PATRIMOINE` | Directeur du patrimoine / logistique | Directeur du patrimoine / Logistique | « Dir. patrim. » | Valide entrées, mouvements, inventaires, réformes ; valide masque et circuits ; approuve les profils sensibles | Oui | Oui | L1 |
| `GESTIONNAIRE_PATRIMOINE` | Gestionnaire patrimoine | Comptable-matières / Gestionnaire patrimoine | « Gest. / compt. mat. » | Saisie des pièces, étiquetage, affectations, préparation des inventaires et des sorties | Non (step-up sur exports massifs) | Non | L1 |
| `DIRECTEUR_FINANCIER` | Directeur financier | Direction financière / Agent comptable | « Dir. financ. » | Valide paramètres comptables, valeurs, dotations, clôtures, sorties comptables | Oui | Oui | L1 |
| `COMPTABLE` | Comptable des immobilisations | Direction financière / Agent comptable (collaborateur) | **Absent** (inclus dans « Dir. financ. ») | Prépare : simulations, opérations de valorisation, schéma comptable, exports ERP, rapprochements ; **ne valide pas** [MOE, Q-101] | Oui | Oui | L1 |
| `CHEF_SERVICE` | Chef de service (valideur de proximité) | — (exemple CDC F-ADM-02) | **Absent** | Affectations et transferts de sa structure, validation sous seuil, signature des affectations collectives | Oui | Oui | L1 |
| `RESPONSABLE_MAINTENANCE` | Responsable maintenance | Responsable maintenance / services techniques | « Resp. maint. » | Ordres de travail, plans préventifs, avis technique de réforme | Oui | Oui | **L2** (lecture L1) |
| `GESTIONNAIRE_PARC_AUTO` | Gestionnaire du parc automobile | Gestionnaire de parc auto | « Parc auto » | Fiches véhicules, carburant, missions, sinistres, mouvements de véhicules | Oui | Oui | **L2** (saisie véhicule L1 en attributs dynamiques) |
| `AGENT_INVENTAIRE` | Inventoriste | Agent inventoriste | « Invent. » | Scan et constats sur les zones assignées (mobile) | Step-up au téléchargement de zone | Non | L1 |
| `SUPERVISEUR_INVENTAIRE` | Chef d'équipe d'inventaire | — (RG-INV-03) | **Absent** | Encadrement d'équipe sur ses campagnes : comptage, arbitrage des conflits, double comptage, validation de zone (`module-inventaire.md` §0.5) | Oui | Oui | L1 |
| `MEMBRE_COMMISSION` | Membre de commission (réception, inventaire, réforme) | Membres de commissions | **Absent** | Avis et signature des PV sur les dossiers auxquels il est désigné | Oui | Oui | L1 |
| `DETENTEUR` | Détenteur / affectataire (profil de base) | Détenteur / Affectataire | « Détent. » | Portail : ses biens, signature de ses PV, déclaration de perte ou vol | Non (activable) | Non | L1 |
| `AUDITEUR` | Auditeur / contrôleur / CAC | Auditeur / Contrôleur | « Audit. » | Lecture seule globale dans son périmètre, piste d'audit, revue des habilitations | Oui | Oui | L1 |

- Le CDC §15 compte **9 profils** ; le SIGP en livre **15** : les 6 ajouts sont justifiés à
  l'écart E-02 (§7).
- `DIRECTION` est le code unique retenu pour « DIRECTEUR_GENERAL / DIRECTION » [MOE].
- **Profil de base** : `DETENTEUR` est attribué d'office à tout compte rattaché à un agent
  (US-002, import AD) ; les autres rôles s'y ajoutent.
- **Variantes par périmètre, pas par rôle** : un « auditeur groupe » (US-006) ou un « DAF
  groupe » (US-104) est le même rôle attribué sur plusieurs entités.
- Le qualificatif public `COMPTABLE_MATIERES` (note de cadrage §4.1) n'est pas instancié
  pour le pilote privé (EF-PUB-01/02 en W) ; la ligne « Comptabilité-matières » du CDC §15
  sera reprise si une entité publique est déployée.

### 2.2 Comptes de service (non humains)

| Compte | Usage | Authentification | Droits |
|--------|-------|------------------|--------|
| `SVC_WORKER` | Workers BullMQ : application des effets des pièces validées, dotations, états, imports | Identité de pod, secret court issu du coffre (Q-104) | Agit **au nom** de l'utilisateur à l'origine du traitement (identifiant porté par la tâche et tracé) ; aucune route HTTP |
| `SVC_ERP` | Accusés d'intégration de l'ERP (`POST /exports-comptables/{id}/accuses`) | OAuth 2.0 *client credentials* + mTLS | `export-comptable:accuser` sur les entités déclarées, rien d'autre |
| `SVC_BI` | Outil BI | Rôle PostgreSQL en lecture seule | Schéma `reporting` uniquement, RLS par entité (dossier d'architecture §6.6) ; aucune donnée personnelle hors nom du détenteur (minimisation) |

---

## 3. Modèle d'autorisation et de périmètre

### 3.1 Attribution

Une attribution (`utilisateur_profil`) porte : utilisateur, profil, **périmètre**, seuil de
montant, dates de début et de fin, statut d'approbation (Demandée → Approuvée / Rejetée →
Active → Retirée / Expirée).

| Dimension | Code | Contenu | Règle d'évaluation |
|-----------|------|---------|-------------------|
| Entité | E | Une ou plusieurs entités | Obligatoire ; l'objet doit appartenir à l'une d'elles ; l'entité de travail transmise par le client (US-007) doit en faire partie |
| Site | S | Sites (et leurs bâtiments, locaux) | Vide = tous les sites des entités ; sinon le site de l'objet doit être couvert |
| Structure | St | Structures et leurs descendantes (historisées, RG-ADM-03) | Vide = toutes ; sinon la structure de l'objet doit descendre d'une structure de l'attribution |
| Catégorie | C | Familles, sous-familles, catégories (et descendantes) | Vide = toutes |
| Seuil de montant | M | Montant maximal en devise de tenue | Pour les permissions marquées « M » : montant de référence de la pièce ≤ seuil (Q-32 : VNC cumulée, valeur d'origine si pas encore amorti) ; au-delà, la tâche monte au niveau supérieur du circuit |
| Propre | P | Soi-même | Objet dont l'utilisateur (son agent) est détenteur actuel, ancien détenteur pour la période de sa détention, signataire, déclarant, ou délégant |
| Désignation | Z | Zones de campagne, dossiers ou pièces auxquels l'utilisateur est désigné | Équipe de la zone (campagne Ouverte ou En cours), membre désigné de la commission, valideur d'une tâche en cours |
| Groupe | G | Groupe de rattachement | Référentiels partagés (Q-43) et consolidation (US-104) |

### 3.2 Objets à double périmètre

- **Transfert inter-sites / inter-services** : les étapes « cédant » sont évaluées sur
  l'origine, les étapes « receveur » (réception, validation de réception, signature) sur la
  destination (US-041).
- **Transfert inter-entités** : l'utilisateur doit être habilité sur l'entité de l'étape
  qu'il traite ; aucune lecture de l'autre entité au-delà de la pièce elle-même.
- **Pièce multi-biens** : la permission doit couvrir **tous** les biens de la pièce ; un
  seul bien hors périmètre ⇒ refus de la pièce entière.

### 3.3 Codes de réponse [MOE]

| Situation | Réponse | Code métier |
|-----------|---------|-------------|
| Non authentifié, session expirée ou compte suspendu | `401` | — |
| Objet **hors périmètre** de lecture | `404` (existence non révélée, RG-T01) | — |
| Objet lisible, permission absente | `403` | `ACCES_REFUSE` |
| Initiateur, bénéficiaire ou valideur d'une autre étape | `403` | `SEPARATION_DES_TACHES` |
| Montant supérieur au seuil de l'attribution | `403` | `SEUIL_DEPASSE` |
| Ré-authentification exigée (step-up) | `401` + défi MFA | `REAUTHENTIFICATION_REQUISE` |

Tout refus `403`/`404` sur une ressource identifiée est tracé dans la piste d'audit
(RG-T01, ASVS 7.2.2).

### 3.4 Listes, recherches, exports, états

Le filtre de périmètre est compilé à partir des attributions portant la permission de
lecture concernée et appliqué **dans la requête SQL** (jamais en post-filtrage) ; les
exports (`bien:exporter`), états (`etat:produire`), le BI et la recherche globale
appliquent le même filtre (US-003, RG-T01). Les colonnes de valorisation ne sont projetées
que si l'utilisateur détient `bien:lire-valorisation` sur l'objet.

---

## 4. Catalogue des permissions

Colonnes : **Portée** = dimensions applicables (§3.1) ; **Sens.** : `S1` = permission
sensible (MFA obligatoire pour tout profil qui la contient et attribution soumise à
approbation, Q-46) ; `S2` = ré-authentification MFA de moins de 5 minutes exigée au moment
de l'action (step-up, ASVS 3.7.1) ; **Lot** = lot de la story.

### 4.A Identité, habilitations, administration, audit

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 001 | `utilisateur:lire` | Liste et fiche des comptes, connexions, sessions | US-002 | E | — | L1 |
| 002 | `utilisateur:creer` | Créer, modifier, importer (AD, CSV) | US-002 | E | S1 | L1 |
| 003 | `utilisateur:suspendre` | Suspendre, réactiver, fermer les sessions | US-002 | E | S1 | L1 |
| 004 | `utilisateur:deverrouiller` | Déverrouiller, réinitialiser le mot de passe local et le second facteur, forcer la MFA | US-001, US-002 | E | S1 | L1 |
| 005 | `profil:lire` | Consulter profils et matrice | US-003 | — | — | L1 |
| 006 | `profil:administrer` | Créer, dupliquer, modifier un profil personnalisé | US-003 | — | S1 | L1 |
| 007 | `attribution:creer` | Attribuer, modifier, retirer un profil et son périmètre | US-002, US-003 | E | S1 | L1 |
| 008 | `attribution:approuver` | Approuver / rejeter une attribution ou un profil sensible | US-003 (Q-46) | E | S1, S2 | L1 |
| 009 | `habilitation:exporter` | Export « Revue des habilitations » | US-003 | E | S2 | L1 |
| 010 | `delegation:creer` | Déléguer ses propres droits `valider` / `approuver` | US-004 | P | — | L1 |
| 011 | `delegation:creer-pour-tiers` | Créer une délégation au nom d'un absent | US-004 | E | S1, S2 | L1 |
| 012 | `parametre-entite:lire` | Consulter les paramètres de l'entité | US-005 | E | — | L1 |
| 013 | `parametre-entite:modifier` | Modifier identité, seuils, délais, sécurité fonctionnelle ; proposer les paramètres comptables | US-005 | E | S1 | L1 |
| 014 | `parametre-comptable:valider` | Valider paramètres comptables d'entité, de catégorie, schéma comptable | US-005, US-012, US-056 | E | S1 | L1 |
| 015 | `parametre-technique:modifier` | Messagerie, passerelle SMS, fournisseur d'identité, politique de session technique | US-005 | — | S1 | L1 |
| 016 | `audit:lire` | Piste d'audit, journaux des connexions, traitements, échanges | US-006 | E | S1 | L1 |
| 017 | `audit:exporter` | Export E18 et extraits | US-006 | E | S1, S2 | L1 |
| 018 | `audit:verifier-integrite` | Recalcul du chaînage sur une période | US-006 | E | S1 | L1 |

### 4.B Référentiel

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 019 | `structure:lire` | Arborescence organisationnelle | US-010 | E, St | — | L1 |
| 020 | `structure:gerer` | Créer, modifier, déplacer, désactiver | US-010 | E | — | L1 |
| 021 | `localisation:lire` | Localisations | US-011 | E, S | — | L1 |
| 022 | `localisation:gerer` | Créer, modifier, désactiver | US-011 | E, S | — | L1 |
| 023 | `localisation:imprimer-qr` | Imprimer les QR de local | US-011 | E, S | — | L1 |
| 024 | `categorie:lire` | Nomenclature | US-012 | E, C | — | L1 |
| 025 | `categorie:gerer` | Créer, modifier, désactiver ; soumettre les paramètres comptables (validés par 014) | US-012 | E, C | — | L1 |
| 026 | `attribut-dynamique:gerer` | Attributs par catégorie | US-013 | E, C | — | L1 |
| 027 | `fournisseur:lire` | Fournisseurs, fabricants, marques, modèles | US-014 | G | — | L1 |
| 028 | `fournisseur:gerer` | Créer, modifier, désactiver | US-014 | G | — | L1 |
| 029 | `fournisseur:fusionner` | Fusion de doublons | US-014 | G | — | L1 |
| 030 | `contrat:lire` | Contrats et garanties | US-015 | E, S, C | — | L1 |
| 031 | `contrat:gerer` | Créer, modifier, rattacher aux biens | US-015 | E, S, C | — | L1 |
| 032 | `liste-valeur:gerer` | Référentiels secondaires, devises | US-016 | E | — | L1 |
| 033 | `taux-change:saisir` | Saisir ou importer des taux | US-016 | E | — | L1 |
| 034 | `agent:lire` | Référentiel du personnel | US-017 | E, St, P | — | L1 |
| 035 | `agent:gerer` | Créer, modifier, enregistrer un départ | US-017 | E, St | — | L1 |
| 036 | `masque-code:lire` | Masque de code | US-018 | E | — | L1 |
| 037 | `masque-code:modifier` | Proposer un masque | US-018 | E | S1 | L1 |
| 038 | `masque-code:valider` | Valider le masque | US-018 | E | S1 | L1 |
| 039 | `modele-etiquette:gerer` | Modèles d'étiquettes | US-018 | E | — | L1 |
| 040 | `import-referentiel:executer` | Import en masse des référentiels | US-019 | E | — | L1 |
| 041 | `import:lire` | Historique et rapports d'import | US-019 | E | — | L1 |

### 4.C Acquisition et patrimoine

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 042 | `commande:lire` | Commandes et marchés | US-020 | E, S | — | L1 |
| 043 | `commande:gerer` | Créer, modifier, solder, annuler, importer | US-020 | E, S | — | L1 |
| 044 | `piece-entree:lire` | PV de réception et pièces d'entrée | US-021, US-022, US-024 | E, S, Z | — | L1 |
| 045 | `piece-entree:creer` | Brouillon, soumission, retrait | US-021, US-022, US-024 | E, S | — | L1 |
| 046 | `piece-entree:valider` | Valider / rejeter / renvoyer une pièce d'entrée, une mise en service d'IEC (1re étape) | US-021, US-022, US-024 | E, S, M, Z | S1 | L1 |
| 047 | `piece-entree:valider-valeur` | Valider la valeur d'une entrée hors achat, d'un décompte d'IEC, d'une mise en service d'IEC (2e étape) | US-022, US-024 | E, M | S1 | L1 |
| 048 | `immobilisation-en-cours:gerer` | Ouvrir un dossier, saisir décomptes et mises en service | US-024 | E | — | L1 |
| 049 | `immobilisation-en-cours:cloturer` | Clôturer un dossier abandonné | US-024 | E | S1 | L1 |
| 050 | `etiquette:imprimer` | Imprimer, réimprimer (motif) | US-023 | E, S | — | L1 |
| 051 | `etiquette:confirmer` | Confirmer l'étiquetage par scan (T02, ou sans transition) | US-023 | E, S, Z | — | L1 |
| 052 | `bien:lire` | Liste, recherche, fiche, historique du bien | US-027, US-028, US-044 | E, S, St, C, P, Z | — | L1 |
| 053 | `bien:lire-valorisation` | Onglets valorisation et amortissement, colonnes de valeur | US-028 | E, S, St, C, Z | — | L1 |
| 054 | `bien:modifier` | Champs libres, modification en masse | US-029 | E, S, C | — | L1 |
| 055 | `bien:exporter` | Export de listes et d'historiques | US-027, US-044 | E, S, St, C | S2 au-delà de 10 000 lignes | L1 |
| 056 | `vue-liste:partager` | Partager une vue enregistrée | US-027 | E | — | L1 |
| 057 | `composant:rattacher` | Rattacher, détacher un composant | US-025 | E, S | — | L1 |
| 058 | `decomposition:creer` | Saisir, soumettre une décomposition | US-025 | E | — | L1 |
| 059 | `decomposition:valider` | Valider une décomposition | US-025 | E | S1 | L1 |
| 060 | `correction-acquisition:creer` | Demander une correction d'acquisition | US-029 | E | — | L1 |
| 061 | `correction-acquisition:valider` | Valider une correction | US-029 | E | S1 | L1 |
| 062 | `eclatement:creer` | Saisir, soumettre un éclatement / regroupement | US-030 | E | — | L1 |
| 063 | `eclatement:valider` | Valider (DPA ; DAF en 2e étape si immobilisation) | US-030 | E, M | S1 | L1 |
| 064 | `document:lire` | Consulter, télécharger (URL signée) | US-026 | Hérité de l'objet | — | L1 |
| 065 | `document:deposer` | Déposer, versionner | US-026 | Hérité, Z | — | L1 |
| 066 | `document:retirer` | Retirer un document (motif, jamais supprimé) | US-026 | Hérité | — | L1 |
| 067 | `reprise:executer` | Déposer, contrôler à blanc, rapprocher | US-031 | E | — | L1 |
| 068 | `reprise:valider-totaux` | Valider les totaux, date de bascule, clôture de reprise | US-031 | E | S1 | L1 |
| 069 | `reprise:autoriser-chargement` | Autoriser le chargement définitif | US-031 | E | S1, S2 | L1 |
| 070 | `reprise:lire` | Consulter les reprises et rapports | US-031 | E | — | L1 |

### 4.D Mouvements et portail détenteur

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 071 | `piece-mouvement:lire` | Pièces de mouvement, bordereaux, PV | US-040 à US-046 | E, S, St, P | — | L1 |
| 072 | `piece-mouvement:creer` | Créer, soumettre, retirer ; panier par scan | US-040, US-041, US-042, US-045 | E, S, St | — | L1 (prêt : L2) |
| 073 | `piece-mouvement:valider` | Valider une étape (dont validation de la réception, contre-pièce) | US-040, US-041, US-042, US-046 | E, S, St, M | S1 | L1 |
| 074 | `piece-mouvement:valider-sans-impact` | Valider un changement de local sans changement de structure ; T12 « bien retrouvé » | US-041 ; modèle T12 | E, S | — | L1 |
| 075 | `piece-mouvement:expedier` | Confirmer l'expédition | US-041 | E, S | — | L1 |
| 076 | `piece-mouvement:receptionner` | Constater la réception | US-041 | E, S | — | L1 |
| 077 | `piece-mouvement:signer` | Signer / refuser un PV | US-040, US-041, US-042, US-047 | P, St | — | L1 |
| 078 | `piece-mouvement:recueillir-signature` | Signature sur tablette, PV papier scanné, relance | US-040 | E, S | — | L1 |
| 079 | `piece-mouvement:annuler` | Créer une contre-pièce | US-046 | E, S | — | L1 |
| 080 | `attestation:demander` | Demander l'attestation de non-détention | US-042 | E, St | — | L1 |
| 081 | `attestation:signer` | Signer l'attestation | US-042 | E | S1 | L1 |
| 082 | `detenteur:lire` | Fiche détenteur, état E08 | US-043 | E, St, P | — | L1 |
| 083 | `portail:consulter` | Mes biens, mes documents, mes pièces à signer, mon attestation | US-047 | P | — | L1 |
| 084 | `incident:declarer` | Déclarer un incident (écart à réception en L1, Q-55) | US-041 ; L2 MNT | E, S, P | — | L1 / L2 |
| 085 | `incident:lire` | Consulter les incidents | US-041 | E, S, St | — | L1 |

### 4.E Comptabilité des immobilisations (stories identifiées, permissions à reporter à leur rédaction)

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 086 | `exercice:lire` | Exercices, périodes et leur statut | US-007, US-050 | E | — | L1 |
| 087 | `exercice:gerer` | Créer exercices et périodes | US-050 | E | — | L1 |
| 088 | `periode:cloturer` | Clôture mensuelle (verrouillage) | US-058 | E | S1 | L1 |
| 089 | `cloture-exercice:creer` | Préparer et demander la clôture annuelle (contrôles pré-clôture) | US-058 | E | — | L1 |
| 090 | `cloture-exercice:valider` | Valider la clôture annuelle | US-058 | E | S1, S2 | L1 |
| 091 | `reouverture:creer` | Demander la réouverture d'une période ou d'un exercice (motif) | US-058 | E | S1 | L1 |
| 092 | `reouverture:valider` | Approuver la réouverture | US-058 | E | S1, S2 | L1 |
| 093 | `plan-amortissement:lire` | Plans et lignes | US-051, US-028 | E, S, C | — | L1 |
| 094 | `plan-amortissement:simuler` | Simulation non persistée | US-052 | E | — | L1 |
| 095 | `traitement-dotation:creer` | Lancer une simulation, demander le passage en définitif ou l'annulation | US-053, US-060 | E | — | L1 |
| 096 | `traitement-dotation:valider` | Comptabiliser le définitif ; valider une annulation (RG-CPT-05) | US-053 | E | S1, S2 | L1 |
| 097 | `operation-valorisation:creer` | Saisir révision, dépréciation, reprise, réévaluation, dépense ultérieure, valeur d'expert | US-054, US-055 | E, C | — | L1 |
| 098 | `operation-valorisation:valider` | Valider (RG-CPT-07) | US-054, US-055 | E | S1 | L1 |
| 099 | `schema-comptable:lire` | Schéma comptable | US-056 | E | — | L1 |
| 100 | `schema-comptable:modifier` | Proposer comptes et événements (validés par 014) | US-056 | E | S1 | L1 |
| 101 | `ecriture:lire` | Écritures et lots d'export | US-057 | E | — | L1 |
| 102 | `ecriture:generer` | Générer / regénérer un lot d'écritures | US-057 | E | — | L1 |
| 103 | `export-comptable:transmettre` | Transmettre un lot à l'ERP | US-057 | E | S1 | L1 |
| 104 | `export-comptable:accuser` | Accuser l'intégration (compte `SVC_ERP` uniquement) | US-057 | E | — | L1 |
| 105 | `rapprochement-comptable:executer` | Rapprochement avec la balance | US-059 | E | — | L1 |
| 106 | `consolidation:lire` | États consolidés multi-sociétés | US-104 | G | — | L1 |

### 4.F Inventaire physique

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 107 | `campagne:lire` | Campagnes, avancement en temps réel | US-070, US-076 | E, S, Z | — | L1 |
| 108 | `campagne:creer` | Créer, zones, équipes, assignations | US-070 | E, S | — | L1 |
| 109 | `campagne:ouvrir` | Ouvrir et figer la photographie théorique | US-071 | E, S | S1 | L1 |
| 110 | `zone:telecharger` | Télécharger le paquet hors ligne | US-072 | Z | S2 | L1 |
| 111 | `constat:saisir` | Scan, constat, photo, géolocalisation, fiche provisoire | US-073, US-074 | Z | — | L1 |
| 112 | `synchronisation:arbitrer` | Arbitrer les conflits, valider le double comptage | US-075 | Z | S1 | L1 |
| 113 | `ecart:traiter` | Proposer décision et justification | US-078 | E, S | — | L1 |
| 114 | `ecart:valider` | Valider les décisions (dont T11 sur écart manquant) | US-078 | E, S, M | S1 | L1 |
| 115 | `ecart:valider-valeur` | Valider l'impact en valeur des régularisations | US-078 | E | S1 | L1 |
| 116 | `pv-inventaire:signer` | Signer le PV de campagne | US-079 | Z | S1 | L1 |
| 117 | `campagne:cloturer` | Valider et clôturer la campagne | US-079 | E, S | S1 | L1 |
| 118 | `auto-declaration:confirmer` | Confirmer la présence de ses biens (campagne légère) | CDC §14 | P | — | **L2** (Q-30) |

### 4.G Sortie et réforme

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 119 | `dossier-sortie:lire` | Dossiers de sortie, avis, PV | US-080 à US-083 | E, S, C, Z | — | L1 |
| 120 | `dossier-sortie:creer` | Proposer à la sortie (T13 / T14) | US-080 | E, S, C | — | L1 |
| 121 | `avis-reforme:emettre` | Émettre un avis (réformer, réparer, réaffecter) | US-081 | Z | S1 | L1 |
| 122 | `pv-reforme:approuver` | Approuver le PV de réforme (T17) | US-081 | E, M | S1 | L1 |
| 123 | `sortie:executer` | Saisir l'exécution (acte, prix, date) | US-082 | E, S | — | L1 |
| 124 | `sortie:valider` | Valider l'exécution (T18, T19) et ses écritures | US-082, US-083 | E | S1, S2 | L1 |
| 125 | `perte-vol:declarer` | Déclarer une perte ou un vol | US-083 | E, S, P | — | L1 |
| 126 | `perte-vol:qualifier` | Qualifier une déclaration (T11) | US-083 | E, S | — | L1 |

### 4.H Workflow et documents

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 127 | `circuit:lire` | Définitions de circuits et seuils | US-090 | E | — | L1 |
| 128 | `circuit:modifier` | Proposer une définition de circuit ou de seuil | US-090 | E | S1 | L1 |
| 129 | `circuit:valider` | Valider une définition de circuit ou de seuil, ou une version de modèle de document (Q-109) | US-090 | E | S1 | L1 |
| 130 | `modele-document:gerer` | Modèles de PV, bordereaux, attestations | US-093 | E | S1 | L1 |

Le traitement des tâches (US-091), la signature (US-094) et les notifications (US-095)
n'ont **pas** de permission propre : ils exigent la permission de l'action portée par la
tâche (ex. `piece-mouvement:valider`).

### 4.I Pilotage, états, réversibilité

| N° | Permission | Actions couvertes | Stories | Portée | Sens. | Lot |
|----|-----------|-------------------|---------|--------|-------|-----|
| 131 | `tableau-bord:lire` | Tableau de bord du profil | US-100 | E, S, St, C, P | — | L1 |
| 132 | `etat:produire` | États E01–E18 (chaque état exige en plus la lecture de ses données : E18 ⇒ `audit:lire`, états en valeur ⇒ `bien:lire-valorisation`) | US-101 | E, S, St, C, P | S2 au-delà de 10 000 lignes | L1 |
| 133 | `rapport:construire` | Construire, enregistrer, planifier un rapport | US-102 | E, S, St, C | — | L1 |
| 134 | `export-reversibilite:creer` | Demander l'export intégral (données + documents) | US-103 | E | S1, S2 | L1 |
| 135 | `export-reversibilite:valider` | Approuver l'export intégral (2 approbateurs, Q-106) | US-103 | E | S1, S2 | L1 |

### 4.J Lot 2 (couverture des lignes du CDC §15 ; stories à écrire)

| N° | Permission | Actions couvertes | Ligne CDC §15 | Portée | Sens. | Lot |
|----|-----------|-------------------|---------------|--------|-------|-----|
| 136 | `demande-equipement:lire` | Demandes d'équipement | Demande d'équipement | E, St, P | — | L2 |
| 137 | `demande-equipement:creer` | Exprimer un besoin | Demande d'équipement | E, St, P | — | L2 |
| 138 | `demande-equipement:valider` | Valider un besoin | Demande d'équipement | E, St, M | S1 | L2 |
| 139 | `ordre-travail:lire` | OT, interventions, coûts | Ordres de travail | E, S, C | — | L2 |
| 140 | `ordre-travail:creer` | Ouvrir, clôturer un OT (T09 / T10) | Ordres de travail | E, S, C | — | L2 |
| 141 | `ordre-travail:valider` | Valider un OT, une clôture | Ordres de travail | E, S, C, M | S1 | L2 |
| 142 | `plan-maintenance:gerer` | Plans préventifs | Ordres de travail | E, C | — | L2 |
| 143 | `exploitation-vehicule:lire` | Carburant, missions, sinistres | Carburant, missions, sinistres | E, S | — | L2 |
| 144 | `exploitation-vehicule:creer` | Saisir / demander (mission, carburant, sinistre) | Carburant, missions, sinistres | E, S, P | — | L2 |
| 145 | `exploitation-vehicule:valider` | Valider missions, bons, sinistres | Carburant, missions, sinistres | E, S | S1 | L2 |
| 146 | `immobilier:lire` | Fiches immeubles, baux, contentieux | Immobilier et baux | E, S | — | L2 |
| 147 | `immobilier:gerer` | Saisir fiches, baux, occupations | Immobilier et baux | E, S | — | L2 |
| 148 | `immobilier:valider` | Valider baux et actes | Immobilier et baux | E, S | S1 | L2 |

Le prêt (EF-MVT-03, L2) est un type de `piece-mouvement` et réutilise 071 à 077.

**Total : 148 permissions** — 134 livrées en L1 (certaines avec des droits complémentaires
en L2, note 4 du §5) et 14 propres au L2 (118, 136 à 148) — pour 15 rôles métier et 3 comptes de
service.

---

## 5. Matrice permission × rôle

Légende : `●` accordé dans le périmètre de l'attribution (E, S, St, C) · `$` dans la limite du
seuil de montant · `St` limité aux structures de l'attribution · `P` soi-même (ses biens,
ses pièces, ses droits) · `Z` objets auxquels l'utilisateur est désigné · `G` niveau groupe ·
`v` véhicules seulement · `T` volet technique ou non financier seulement · `H` hérité de la
lecture de l'objet rattaché · `—` aucun droit · chiffre en exposant = note sous le tableau.

| N° | Permission | ASY | AFO | DIR | DPA | GES | DAF | CPT | CHS | MNT | PAU | INV | SUP | COM | DET | AUD |
|----|-----------|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 001 | `utilisateur:lire` | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — | ● |
| 002 | `utilisateur:creer` | ● | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 003 | `utilisateur:suspendre` | ● | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 004 | `utilisateur:deverrouiller` | ● | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 005 | `profil:lire` | ● | ● | — | ● | — | — | — | — | — | — | — | — | — | — | ● |
| 006 | `profil:administrer` | — | ●¹ | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 007 | `attribution:creer` | ● | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 008 | `attribution:approuver` | ●² | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 009 | `habilitation:exporter` | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — | ● |
| 010 | `delegation:creer` | — | — | P | P | P | P | — | P | P | P | — | P | — | — | — |
| 011 | `delegation:creer-pour-tiers` | ●³ | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 012 | `parametre-entite:lire` | — | ● | — | ● | — | ● | ● | — | — | — | — | — | — | — | ● |
| 013 | `parametre-entite:modifier` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 014 | `parametre-comptable:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 015 | `parametre-technique:modifier` | T | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 016 | `audit:lire` | ● | — | — | ● | — | ● | — | — | — | — | — | — | — | — | ● |
| 017 | `audit:exporter` | ● | — | — | ● | — | ● | — | — | — | — | — | — | — | — | ● |
| 018 | `audit:verifier-integrite` | ● | — | — | ● | — | ● | — | — | — | — | — | — | — | — | ● |
| 019 | `structure:lire` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | P | ● |
| 020 | `structure:gerer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 021 | `localisation:lire` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | P | ● |
| 022 | `localisation:gerer` | — | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 023 | `localisation:imprimer-qr` | — | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 024 | `categorie:lire` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | P | ● |
| 025 | `categorie:gerer` | — | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 026 | `attribut-dynamique:gerer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 027 | `fournisseur:lire` | G | G | G | G | G | G | G | G | G | G | G | G | G | — | G |
| 028 | `fournisseur:gerer` | — | G | — | — | G | — | — | — | — | — | — | — | — | — | — |
| 029 | `fournisseur:fusionner` | — | G | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 030 | `contrat:lire` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | — | ● |
| 031 | `contrat:gerer` | — | — | — | — | ● | — | — | — | ●⁴ | v | — | — | — | — | — |
| 032 | `liste-valeur:gerer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 033 | `taux-change:saisir` | — | ● | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 034 | `agent:lire` | ● | ● | ● | ● | ● | ● | ● | St | ● | ● | ● | ● | ● | P | ● |
| 035 | `agent:gerer` | — | ● | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 036 | `masque-code:lire` | — | ● | — | ● | ● | — | — | — | — | — | — | — | — | — | ● |
| 037 | `masque-code:modifier` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 038 | `masque-code:valider` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 039 | `modele-etiquette:gerer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 040 | `import-referentiel:executer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 041 | `import:lire` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | ● |
| 042 | `commande:lire` | — | — | — | ● | ● | ● | ● | — | — | — | — | — | — | — | ● |
| 043 | `commande:gerer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 044 | `piece-entree:lire` | — | — | — | ● | ● | ● | ● | — | — | — | — | — | Z | — | ● |
| 045 | `piece-entree:creer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 046 | `piece-entree:valider` | — | — | — | $ | — | — | — | — | — | — | — | — | Z | — | — |
| 047 | `piece-entree:valider-valeur` | — | — | — | — | — | $ | — | — | — | — | — | — | — | — | — |
| 048 | `immobilisation-en-cours:gerer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 049 | `immobilisation-en-cours:cloturer` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 050 | `etiquette:imprimer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 051 | `etiquette:confirmer` | — | — | — | — | ● | — | — | — | — | — | Z⁵ | — | — | — | — |
| 052 | `bien:lire` | ● | ● | ● | ● | ● | ● | ● | St | ● | ● | ● | ● | Z | P | ● |
| 053 | `bien:lire-valorisation` | — | — | ● | ● | ● | ● | ● | St | ● | v | — | ● | Z | — | ● |
| 054 | `bien:modifier` | — | — | — | — | ● | — | — | — | — | v | — | — | — | — | — |
| 055 | `bien:exporter` | — | — | ● | ● | ● | ● | ● | St | ● | v | — | ● | — | — | ● |
| 056 | `vue-liste:partager` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 057 | `composant:rattacher` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 058 | `decomposition:creer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 059 | `decomposition:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 060 | `correction-acquisition:creer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 061 | `correction-acquisition:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 062 | `eclatement:creer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 063 | `eclatement:valider` | — | — | — | $ | — | $ | — | — | — | — | — | — | — | — | — |
| 064 | `document:lire` | H | H | H | H | H | H | H | H | H | H | H | H | H | H | H |
| 065 | `document:deposer` | — | — | — | Z | ● | Z | — | Z | ● | v | — | — | Z | — | — |
| 066 | `document:retirer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 067 | `reprise:executer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 068 | `reprise:valider-totaux` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 069 | `reprise:autoriser-chargement` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 070 | `reprise:lire` | — | — | — | ● | ● | ● | ● | — | — | — | — | — | — | — | ● |
| 071 | `piece-mouvement:lire` | — | — | — | ● | ● | ● | ● | St | — | v | — | — | — | P | ● |
| 072 | `piece-mouvement:creer` | — | — | — | — | ● | — | — | St | — | v | — | — | — | — | — |
| 073 | `piece-mouvement:valider` | — | — | — | $ | — | $⁶ | — | St $ | — | — | — | — | — | — | — |
| 074 | `piece-mouvement:valider-sans-impact` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 075 | `piece-mouvement:expedier` | — | — | — | — | ● | — | — | — | — | v | — | — | — | — | — |
| 076 | `piece-mouvement:receptionner` | — | — | — | — | ● | — | — | — | — | v | — | — | — | — | — |
| 077 | `piece-mouvement:signer` | — | — | — | — | ●⁷ | — | — | St | — | — | — | — | — | P | — |
| 078 | `piece-mouvement:recueillir-signature` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 079 | `piece-mouvement:annuler` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 080 | `attestation:demander` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 081 | `attestation:signer` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 082 | `detenteur:lire` | — | — | — | ● | ● | ● | — | St | — | — | — | — | — | P | ● |
| 083 | `portail:consulter` | — | — | — | — | — | — | — | — | — | — | — | — | — | P | — |
| 084 | `incident:declarer` | — | — | — | — | ● | — | — | — | ●⁴ | v | — | — | — | P⁴ | — |
| 085 | `incident:lire` | — | — | — | ● | ● | — | — | St | ● | v | — | — | — | — | ● |
| 086 | `exercice:lire` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | — | ● |
| 087 | `exercice:gerer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 088 | `periode:cloturer` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 089 | `cloture-exercice:creer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 090 | `cloture-exercice:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 091 | `reouverture:creer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 092 | `reouverture:valider` | — | — | ●¹⁰ | — | — | ●¹⁰ | — | — | — | — | — | — | — | — | — |
| 093 | `plan-amortissement:lire` | — | — | — | ● | ● | ● | ● | — | — | — | — | — | — | — | ● |
| 094 | `plan-amortissement:simuler` | — | — | — | — | ● | ● | ● | — | — | — | — | — | — | — | — |
| 095 | `traitement-dotation:creer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 096 | `traitement-dotation:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 097 | `operation-valorisation:creer` | — | — | — | ● | ●⁸ | — | ● | — | — | — | — | — | — | — | — |
| 098 | `operation-valorisation:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 099 | `schema-comptable:lire` | — | ● | — | — | — | ● | ● | — | — | — | — | — | — | — | ● |
| 100 | `schema-comptable:modifier` | — | ● | — | — | — | — | ● | — | — | — | — | — | — | — | — |
| 101 | `ecriture:lire` | — | — | — | ● | — | ● | ● | — | — | — | — | — | — | — | ● |
| 102 | `ecriture:generer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 103 | `export-comptable:transmettre` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 104 | `export-comptable:accuser` | — | — | — | — | — | — | ●¹¹ | — | — | — | — | — | — | — | — |
| 105 | `rapprochement-comptable:executer` | — | — | — | — | — | ● | ● | — | — | — | — | — | — | — | — |
| 106 | `consolidation:lire` | — | — | G | — | — | G | — | — | — | — | — | — | — | — | G |
| 107 | `campagne:lire` | — | — | ● | ● | ● | ● | — | — | — | — | Z | Z | Z | — | ● |
| 108 | `campagne:creer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 109 | `campagne:ouvrir` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 110 | `zone:telecharger` | — | — | — | — | — | — | — | — | — | — | Z | Z | — | — | — |
| 111 | `constat:saisir` | — | — | — | — | — | — | — | — | — | — | Z | Z | — | — | — |
| 112 | `synchronisation:arbitrer` | — | — | — | — | — | — | — | — | — | — | — | Z | — | — | — |
| 113 | `ecart:traiter` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 114 | `ecart:valider` | — | — | — | $ | — | — | — | — | — | — | — | — | — | — | — |
| 115 | `ecart:valider-valeur` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 116 | `pv-inventaire:signer` | — | — | — | — | — | — | — | — | — | — | — | — | Z | — | — |
| 117 | `campagne:cloturer` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |
| 118 | `auto-declaration:confirmer` | — | — | — | — | — | — | — | — | — | — | — | — | — | P | — |
| 119 | `dossier-sortie:lire` | — | — | ● | ● | ● | ● | ● | — | ● | v | — | — | Z | — | ● |
| 120 | `dossier-sortie:creer` | — | — | — | — | ● | — | — | — | ●⁴ | v | — | — | — | — | — |
| 121 | `avis-reforme:emettre` | — | — | — | — | — | — | — | — | ●⁴ | — | — | — | Z | — | — |
| 122 | `pv-reforme:approuver` | — | — | $ | $ | — | — | — | — | — | — | — | — | — | — | — |
| 123 | `sortie:executer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 124 | `sortie:valider` | — | — | — | — | — | ● | — | — | — | — | — | — | — | — | — |
| 125 | `perte-vol:declarer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | P | — |
| 126 | `perte-vol:qualifier` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 127 | `circuit:lire` | — | ● | — | ● | — | ● | — | — | — | — | — | — | — | — | ● |
| 128 | `circuit:modifier` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 129 | `circuit:valider` | — | — | — | ● | — | ●⁹ | — | — | — | — | — | — | — | — | — |
| 130 | `modele-document:gerer` | — | ● | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 131 | `tableau-bord:lire` | T | — | ● | ● | ● | ● | ● | St | ● | v | — | — | — | P | ● |
| 132 | `etat:produire` | T | — | ● | ● | ● | ● | ● | St | ● | v | — | — | — | P | ● |
| 133 | `rapport:construire` | — | — | ● | ● | ● | ● | ● | — | — | — | — | — | — | — | ●¹² |
| 134 | `export-reversibilite:creer` | ● | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 135 | `export-reversibilite:valider` | — | — | — | ● | — | ● | — | — | — | — | — | — | — | — | — |
| 136 | `demande-equipement:lire` | — | — | — | ● | ● | ● | — | St | — | — | — | — | — | P | ● |
| 137 | `demande-equipement:creer` | — | — | — | — | ● | — | — | St | — | — | — | — | — | P | — |
| 138 | `demande-equipement:valider` | — | — | — | $ | — | — | — | St $ | — | — | — | — | — | — | — |
| 139 | `ordre-travail:lire` | — | — | — | ● | ● | ● | — | — | ● | v | — | — | — | — | ● |
| 140 | `ordre-travail:creer` | — | — | — | — | — | — | — | — | ● | v | — | — | — | — | — |
| 141 | `ordre-travail:valider` | — | — | — | — | — | — | — | — | $ | v | — | — | — | — | — |
| 142 | `plan-maintenance:gerer` | — | — | — | — | — | — | — | — | ● | — | — | — | — | — | — |
| 143 | `exploitation-vehicule:lire` | — | — | — | ● | — | ● | — | — | — | v | — | — | — | — | ● |
| 144 | `exploitation-vehicule:creer` | — | — | — | — | — | — | — | — | — | v | — | — | — | P | — |
| 145 | `exploitation-vehicule:valider` | — | — | — | — | — | — | — | — | — | v | — | — | — | — | — |
| 146 | `immobilier:lire` | — | — | — | ● | ● | ● | — | — | ● | — | — | — | — | — | ● |
| 147 | `immobilier:gerer` | — | — | — | — | ● | — | — | — | — | — | — | — | — | — | — |
| 148 | `immobilier:valider` | — | — | — | ● | — | — | — | — | — | — | — | — | — | — | — |

**Notes**

1. Un profil personnalisé qui contient une permission `S1` n'est attribuable qu'après
   approbation (permission 008) ; la composition d'un profil ne peut pas lever une règle
   de séparation des tâches ni une incompatibilité (§6).
2. Un `ADMIN_SYSTEME` n'approuve que s'il n'est ni l'auteur ni le bénéficiaire de
   l'attribution (US-002 : pas d'action sur son propre compte).
3. Délégation au nom d'un absent : effective seulement après approbation par le
   `DIRECTEUR_PATRIMOINE` (droits patrimoniaux) ou le `DIRECTEUR_FINANCIER` (droits
   comptables) ; écart E-18.
4. Lot 2 (maintenance, contrats de maintenance, déclaration d'incident par le détenteur
   depuis le portail, Q-30) ; en L1, `RESPONSABLE_MAINTENANCE` n'a que des lectures.
5. Confirmation d'étiquetage **sans transition** (bien déjà en stock ou en service) dans
   la zone assignée (US-023).
6. `DIRECTEUR_FINANCIER` : uniquement l'étape « finances » du cédant d'un transfert
   inter-entités (CDC F-MVT-02, écart E-06).
7. Signature du PV de décharge **en l'absence du détenteur**, conjointement avec le
   `CHEF_SERVICE` (double signature, motif obligatoire) — US-042.
8. `GESTIONNAIRE_PATRIMOINE` : types « révision de base », « dépense ultérieure » et
   « valorisation d'un bien ancien / valeur d'expert » (US-054, US-055) seulement ;
   révision de durée, dépréciation, reprise et réévaluation réservées à
   `DIRECTEUR_PATRIMOINE` et `COMPTABLE` (écart E-08, Q-102).
9. `DIRECTEUR_FINANCIER` : circuits des pièces à impact comptable (valorisation,
   dotation, sortie, immobilisation en cours, valeurs d'entrée) ; les autres circuits sont
   validés par le `DIRECTEUR_PATRIMOINE` (Q-109).
10. Réouverture : validée par le `DIRECTEUR_FINANCIER` lorsque la demande vient du
    `COMPTABLE` ; par la `DIRECTION` lorsque le `DIRECTEUR_FINANCIER` est lui-même le
    demandeur (Q-101, écart E-20).
11. Accusé **manuel** seulement (ERP sans retour automatique) : motif et pièce jointe
    obligatoires ; refusé à l'auteur de la transmission du lot (R-SOD-04) — écart E-21.
12. `AUDITEUR` : construction et enregistrement sans partage ni planification d'envoi.
    Le partage d'un rapport avec un **profil** exige en plus `profil:administrer`
    (`ADMIN_FONCTIONNEL`) ; le destinataire reçoit la définition, jamais les données
    (US-102) — écart E-22.

**Contrôle de cohérence avec le CDC §15** : chaque cellule A, V, C, L, « Signer »,
« Déclarer », « Confirmer », « Demander » du CDC est couverte par au moins une permission du
rôle correspondant ; les cellules qui diffèrent sont listées au §7.

---

## 6. Séparation des tâches

### 6.1 Règles au niveau de la pièce (non désactivables, Q-09)

Appliquées dans le domaine (agrégat) **et** par une contrainte en base (déclencheur sur
les tables d'étapes de validation : `valideur_id <> initiateur_id`, `valideur_id` distinct
des autres étapes de la même pièce). Le contrôle porte sur la **personne** (agent), pas sur
le compte : deux comptes d'un même agent sont une seule personne.

| ID | Règle | Objets concernés | Code de refus |
|----|-------|------------------|---------------|
| R-SOD-01 | L'initiateur d'une pièce n'en valide aucune étape, y compris par délégation (RG-DRT-01) | Toute pièce validée (entrée, mouvement, décomposition, correction, éclatement, valorisation, dotation, clôture annuelle, réouverture, écart, sortie, circuit, masque, paramètre comptable, attribution, export intégral) | `SEPARATION_DES_TACHES` |
| R-SOD-02 | Une même personne ne valide pas deux étapes d'une même pièce (ex. DPA puis DAF sur une mise en service d'IEC) | Pièces à circuit multi-étapes | `SEPARATION_DES_TACHES` |
| R-SOD-03 | Le **bénéficiaire** d'une pièce ne la valide pas : détenteur de destination d'une affectation ou d'un transfert, agent imputé d'une perte, bénéficiaire d'une attribution ou d'une délégation | Mouvements, pertes, attributions | `SEPARATION_DES_TACHES` |
| R-SOD-04 | Le lanceur d'une simulation de dotation ne la comptabilise pas ; le demandeur d'une annulation de traitement ne la valide pas | `TraitementDotation` | `SEPARATION_DES_TACHES` |
| R-SOD-05 | Sortie : proposant ≠ membre émettant un avis ≠ approbateur du PV ; saisisseur de l'exécution ≠ valideur de l'exécution ; déclarant d'une perte ≠ qualifiant ≠ valideur de la sortie | `DossierSortie`, déclaration de perte | `SEPARATION_DES_TACHES` |
| R-SOD-06 | Inventaire : l'auteur d'un constat n'arbitre pas le conflit qui le concerne ; le proposant d'une décision d'écart ne la valide pas ; un inventoriste n'est pas affecté à une zone où il est détenteur de biens (avertissement bloquant levable par le DPA avec motif) | `CampagneInventaire` | `SEPARATION_DES_TACHES` |
| R-SOD-07 | Reprise : déposant ≠ valideur des totaux ≠ autorisant du chargement (US-031) | Reprise | `SEPARATION_DES_TACHES` |
| R-SOD-08 | Réouverture d'une période ou d'un exercice : demandeur ≠ approbateur ; demande du `COMPTABLE` approuvée par le DAF, demande du DAF approuvée par la `DIRECTION` (quatre yeux, Q-101) | Réouverture | `SEPARATION_DES_TACHES` |
| R-SOD-09 | Paramétrage : auteur d'un masque, d'un circuit, d'un seuil, d'un paramètre comptable ≠ son valideur | Paramètres | `SEPARATION_DES_TACHES` |
| R-SOD-10 | Le moteur de workflow refuse tout circuit de pièce à impact sans au moins une étape de validation, ou dont une étape ne peut être tenue que par l'initiateur (invariant vérifié à la validation du circuit, Q-109) | `DefinitionCircuit` | `CIRCUIT_INVALIDE` |

La **signature** du détenteur n'est pas une validation (module mouvement §0.2) : un
détenteur peut signer une pièce qu'il a demandée.

### 6.2 Incompatibilités de rôles (contrôle à l'attribution)

| Paire | Niveau | Justification |
|-------|--------|---------------|
| `ADMIN_SYSTEME` × tout rôle métier sauf `DETENTEUR` | **Interdit** (`CUMUL_DE_PROFILS_INTERDIT`) | Q-23 ; l'administrateur pourrait s'octroyer puis exercer des droits ; `DETENTEUR` toléré car il ne donne que des droits sur ses propres biens |
| `AUDITEUR` × tout rôle portant `creer`, `gerer`, `valider`, `approuver` | **Interdit** | Indépendance du contrôle |
| `ADMIN_SYSTEME` × `AUDITEUR` | **Interdit** | Le contrôlé ne se contrôle pas |
| `ADMIN_FONCTIONNEL` × `GESTIONNAIRE_PATRIMOINE` sur la même entité | Dérogation (approbation DPA, revue trimestrielle) | L'AFO règle les contrôles (catégories, seuils d'immobilisation, circuits) appliqués aux saisies du GES |
| `GESTIONNAIRE_PATRIMOINE` × `DIRECTEUR_PATRIMOINE` sur la même entité | Dérogation | Saisie et validation dans le même service ; R-SOD-01 reste bloquante |
| `COMPTABLE` × `DIRECTEUR_FINANCIER` sur la même entité | Dérogation | Annule l'intérêt du rôle `COMPTABLE` ; R-SOD-04 reste bloquante |
| `GESTIONNAIRE_PATRIMOINE` × `MEMBRE_COMMISSION` (réforme) | Dérogation | R-SOD-05 reste bloquante au niveau du dossier |
| `AGENT_INVENTAIRE` × `GESTIONNAIRE_PATRIMOINE` sur un même site | Dérogation | Principe de l'inventaire contradictoire ; R-SOD-06 |

Une **dérogation** est une attribution qui ne devient active qu'après approbation
(permission 008) avec motif et date de fin obligatoires (12 mois au plus), et qui figure en
tête de l'export de revue des habilitations.

### 6.3 Approbation des profils sensibles (Q-46)

- Est sensible toute attribution d'un profil contenant au moins une permission `S1`
  (§4), toute dérogation (§6.2) et toute délégation pour un tiers.
- Circuit : création par `ADMIN_SYSTEME` → approbation par le `DIRECTEUR_PATRIMOINE` **ou**
  un second `ADMIN_SYSTEME` → activation. Si le bénéficiaire est le `DIRECTEUR_PATRIMOINE`
  ou un `ADMIN_SYSTEME`, seule l'approbation d'un second `ADMIN_SYSTEME` est recevable et la
  `DIRECTION` est notifiée.
- Ni l'auteur ni le bénéficiaire ne peuvent approuver (R-SOD-01, R-SOD-03) ; l'approbation
  exige une ré-authentification MFA (S2).
- L'activation n'a lieu qu'après enrôlement du second facteur par le bénéficiaire.
- Compte de secours (« bris de glace ») du royaume Keycloak : identifiants scellés, usage
  déclenchant une alerte immédiate et une revue a posteriori.

### 6.4 Délégation (US-004)

- Seules les permissions `valider` et `approuver` sont délégables, dans le périmètre du
  délégant, sans redélégation ; durée maximale 60 jours [MOE].
- **Interdit** de déléguer à une personne pour qui la délégation créerait une
  incompatibilité du niveau « Interdit » (§6.2), ou à un compte sans MFA si la permission
  est `S1`.
- R-SOD-01 à R-SOD-10 s'appliquent au délégataire comme à un titulaire.

### 6.5 Revue et détection

- Revue trimestrielle des habilitations par le DPA et l'auditeur (export 009) ; une
  attribution non confirmée est signalée, pas supprimée automatiquement.
- Suspension automatique au départ d'un agent (US-017 → US-002) ; attributions des
  prestataires à date de fin obligatoire.
- Alertes (`analyse-risques.md` M-11) : dérogations actives, attributions sensibles
  approuvées hors heures ouvrées, utilisation du compte de secours, refus
  `SEPARATION_DES_TACHES` répétés par un même utilisateur.

---

## 7. Écarts entre le CDC §15, la note de cadrage, le modèle du domaine et les stories — arbitrages

| ID | Écart constaté | Source A | Source B | Décision MOE |
|----|----------------|----------|----------|--------------|
| E-01 | Paramétrage métier par l'administrateur système | CDC §15 : ASY « A » sur paramétrage (nomenclatures, seuils, comptes) | Q-23, stories (référentiel §0.1) : aucune écriture métier | **Q-23 appliquée** : ASY limité à `parametre-technique:modifier` ; paramétrage métier par AFO, validé par DPA / DAF |
| E-02 | Six rôles absents de la matrice §15 | CDC §15 (9 profils) | CDC §3.3 (DG), §6.4 (AFO), F-ADM-02 (chef de service), RG-INV-03 (chef d'équipe), commissions (§4.4, §4.9), note de cadrage §4.1 | **Ajoutés** : `ADMIN_FONCTIONNEL` (Q-22), `DIRECTION`, `CHEF_SERVICE`, `SUPERVISEUR_INVENTAIRE`, `MEMBRE_COMMISSION`, `COMPTABLE` (Q-101) ; leurs droits sont dérivés de ces sources et ne dépassent jamais ceux de la colonne CDC la plus proche |
| E-03 | Qui compose les profils | US-003 Permissions : ASY crée les profils personnalisés | CDC §6.4 (droits paramétrés par l'AFO) ; carte des stories US-003 « Administrateur fonctionnel » | **Partage** : composition des profils (`profil:administrer`) par l'AFO ; attribution aux comptes (`attribution:creer`) par l'ASY (CDC §15 « A » sur utilisateurs et rôles) ; approbation Q-46. Corriger la section Permissions d'US-003 |
| E-04 | Export de la liste des biens par l'ASY | US-027 : ASY « rechercher, lister, exporter » | CDC §15 : ASY « L » sur la fiche bien ; F-ADM-02 distingue « exporter » | **Lecture seule** pour l'ASY, sans export (moindre privilège, scénario de fuite SO-03) |
| E-05 | Onglet Valorisation | US-028 : « tous sauf DETENTEUR » | Besoin d'en connaître | **Exclus** aussi : `ADMIN_SYSTEME`, `ADMIN_FONCTIONNEL`, `AGENT_INVENTAIRE` ; tableaux de bord et états de l'ASY limités aux indicateurs non financiers (`T`) |
| E-06 | Validation des transferts par le DAF | CDC §15 : DAF « L » sur affectation / transfert | CDC F-MVT-02 « + finances », US-041 | **V conservé**, limité aux transferts inter-entités (impact comptable) — note 6 |
| E-07 | Validations par un gestionnaire | CDC §15 : GES « C » | Module mouvement §0.3 (changement de local validé par un autre GES) ; modèle T11 / T12 validés par GEST | **Permission distincte** `piece-mouvement:valider-sans-impact` (changement de local, T12) ; T11 : sur déclaration → `perte-vol:qualifier` (GES ≠ déclarant) ; sur écart d'inventaire → `ecart:valider` (DPA, CDC « Régularisation d'écarts : V ») |
| E-08 | Révision / dépréciation | CDC §15 : GES « — », DPA « C », DAF « V » | US-054 « Gestionnaire / DAF », US-055 « Gestionnaire » | **Q-102**, aligné sur `module-comptabilite.md` §0.2 : DPA et CPT saisissent toutes les opérations ; GES limité à la révision de base, à la dépense ultérieure et à la valorisation d'un bien ancien ; DAF valide toujours |
| E-09 | DAF « V / C » sur amortissements et clôtures | CDC §15 | RG-DRT-01 (même personne ne crée et ne valide pas) | **Q-60** (spécifications) et **Q-101** : rôle `COMPTABLE` qui prépare ; DAF valide (≠ initiateur) |
| E-10 | « Responsable du site receveur », « responsable de la structure détentrice » | US-041, US-042, US-047, modèle T06 | Aucune colonne CDC, aucun rôle | **Aucun droit implicite** (principe 7) : ces étapes sont tenues par un titulaire de `piece-mouvement:valider` ou `:signer` sur le site / la structure (`CHEF_SERVICE` ou `DIRECTEUR_PATRIMOINE`) ; lié à Q-56 |
| E-11 | DAF valideur des valeurs d'entrée, corrections, décompositions | CDC §15 : DAF « L » sur réception et entrée, fiche bien | RG-CPT-07, US-022, US-024, US-025, US-029 | **V conservé** (RG-CPT-07 : toute opération de valorisation est validée par la direction financière) via des permissions séparées (047, 059, 061) |
| E-12 | Lecture de la fiche bien par l'inventoriste | CDC §15 : INV « L » (périmètre du profil) | Méthode : « L (campagne) » | **CDC retenu** (lecture dans le périmètre de l'attribution) ; le paquet mobile est limité à la zone et exclut la valorisation |
| E-13 | Tableau de bord de l'inventoriste | CDC §15 : INV « — » | US-100 « Utilisateur » | **CDC retenu** ; l'avancement de sa zone est affiché dans l'application mobile (`campagne:lire` Z) |
| E-14 | Détenteur : « Confirmer » (inventaire), « Demander » (carburant, équipement), « Déclarer » (OT) | CDC §15 et §14 | Q-30 (L1 : consultation, signature, perte / vol) | **L2** pour ces droits (118, 137, 144, 084 portail) ; seule la déclaration de perte / vol est en L1 |
| E-15 | Historique du bien vs piste d'audit | CDC §15 : GES « — » sur piste d'audit | US-044 : historique consultable par tous les lecteurs de la fiche | **Pas d'écart** : l'historique métier (événements, pièces) est distinct de la piste d'audit ; il n'expose ni adresse IP ni valeurs techniques avant / après |
| E-16 | Validation DPA sur le paramétrage | CDC §15 : DPA « V » sur paramétrage | Stories : structures, localisations, catégories (hors paramètres comptables) sans validation | **Interprétation** : « V » s'exerce là où une validation est prévue — masque (US-018), circuits et seuils (Q-109) ; les autres référentiels sont tracés et revus |
| E-17 | Seuils de montant | CDC F-ADM-02 (exemple chef de service) | US-003, Q-32 | Seuils portés par l'**attribution** et appliqués aux permissions marquées `M` ; aucune valeur livrée |
| E-18 | Délégation créée par l'ASY pour un absent | US-004 : ASY sans approbation | Q-23 (pas de pouvoir métier à l'ASY) | **Approbation obligatoire** par DPA ou DAF selon les droits délégués (note 3) |
| E-19 | Double facteur | US-001 : ASY, AFO, DPA, DAF, tout droit « valider » | Analyse de risques (SO-03, SO-04) | **Étendu** à `AUDITEUR` et `COMPTABLE` (lecture globale, exports, transmission ERP) ; step-up pour les actions S2 |
| E-20 | Approbateur de la réouverture | `module-comptabilite.md` §0.2 : DAF valide la réouverture demandée par CPT ou DAF | Pilote : un seul DAF ; réouverture = scénario SO-02 | **Q-101** : demande CPT → validation DAF ; demande DAF → approbation `DIRECTION` (note 10) |
| E-21 | Accusé d'intégration ERP | Architecture : client technique seul | `module-comptabilite.md` §0.2 : accusé manuel par le `COMPTABLE` | **Spécification retenue** avec garde-fous (note 11) |
| E-22 | Partage de rapports, accès des équipes d'inventaire aux états | Version initiale de cette matrice : SUP avec tableaux de bord et états | `module-reporting.md` §0.4 : partage par l'AFO ; INV et SUP sans état (CDC §15 « — ») | **Spécification retenue** : 131 et 132 retirés au SUP (indicateurs de campagne via `campagne:lire`) ; partage par profil réservé à l'AFO (note 12) |
| E-23 | Préparation de campagne et décisions d'écart | Version initiale : SUP crée et propose | `module-inventaire.md` §0.5 : GES seul crée et propose ; SUP limité à ses campagnes (arbitrage, validation de zone) ; DIRECTION en lecture | **Spécification retenue** : 108 et 113 réservés au GES ; 107 en `Z` pour le SUP, ouvert à la `DIRECTION` |

---

## 8. Reports à effectuer dans les spécifications (sans modification par la phase 7)

| Fichier | Story | Report |
|---------|-------|--------|
| `module-identite-administration.md` | US-003 | Composition des profils par l'AFO (E-03) ; incompatibilités du §6.2 ; dérogations |
| `module-identite-administration.md` | US-004 | Approbation de la délégation pour un tiers (E-18) ; durée maximale ; interdiction de déléguer créant une incompatibilité |
| `module-identite-administration.md` | US-001 | MFA étendue à `AUDITEUR`, `COMPTABLE` ; step-up S2 (E-19) |
| `module-patrimoine-acquisition.md` | US-027, US-028 | ASY sans export ; valorisation fermée à ASY, AFO, INV (E-04, E-05) |
| `module-mouvement.md` | §0.3, §0.4, US-041 | Permission `valider-sans-impact` ; « responsable de site » = titulaire d'attribution (E-07, E-10) ; R-SOD-03 (bénéficiaire) |
| `module-comptabilite.md` | §0.2, US-058 | Réouverture demandée par le DAF approuvée par la `DIRECTION` (E-20, R-SOD-08) ; accusé manuel ≠ auteur de la transmission (E-21) |
| `module-workflow-documents.md` | §0.4, US-093 | Approbation des versions de modèles de documents rattachée à `circuit:valider` (129) |
| `module-inventaire.md` | §0.5 | Aucun report : matrice alignée (E-23) ; PIN conforme à Q-75 |
| `module-reporting.md` | §0.4 | Aucun report : matrice alignée (E-22) |
| Stories sortie (à rédiger) | US-080 à US-083 | Reprendre les permissions 119 à 126 et R-SOD-05 |

---

## 9. Vérification

- **Tests d'accès paramétrés** générés depuis cette matrice : route × rôle × situation
  (dans le périmètre, hors entité, hors site, hors structure, au-delà du seuil, autre
  détenteur, initiateur) — détail dans `exigences-securite-asvs.md` §V4.
- Source unique : la matrice est transcrite en phase 8 dans un fichier versionné
  `packages/contracts/rbac.yaml` (permissions, rôles, portées, sensibilité) ; l'OpenAPI
  porte `x-permission` sur chaque opération ; un test de CI vérifie la concordance des
  trois (matrice, YAML, OpenAPI).
