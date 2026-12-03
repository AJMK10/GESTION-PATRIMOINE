# Protection des données à caractère personnel — SIGP

| Champ | Valeur |
|-------|--------|
| Phase | 7 — Sécurité et conformité |
| Version / date | 1.0 — 30/11/2026 |
| Statut | Proposition MOE — **validation DPO / juriste requise** avant mise en production |
| Cadre | Loi n° 2013-450 du 19 juin 2013 relative à la protection des données à caractère personnel (Côte d'Ivoire) ; autorité de contrôle : ARTCI (CDC §3.4, §6.1 SEC-08) |
| Entrées | Q-15 (hébergement en Côte d'Ivoire), Q-26 (conservation), Q-45 (OTP SMS), D-07 (mobile chiffré) ; ENF-SEC-05, ENF-SEC-08, ENF-DON-04 ; `modele-domaine.md` ; `exigences-securite-asvs.md` ; `analyse-risques.md` |

> **Avertissement.** Ce document ne cite volontairement aucun numéro d'article. Les
> obligations sont formulées de façon générale ; tout ce qui relève d'une interprétation
> juridique est marqué **« à confirmer par le DPO / juriste »**. La MOE n'émet pas d'avis
> juridique.

---

## 1. Rôles

| Rôle | Titulaire | Remarque |
|------|-----------|----------|
| Responsable du traitement | L'entreprise pilote (chaque entité juridique pour ses propres agents, si le groupe en compte plusieurs) | Répartition entre entités : **à confirmer par le DPO / juriste** |
| Correspondant / délégué à la protection des données (DPO) | À désigner par l'entreprise | Point de contact des personnes concernées et de l'ARTCI |
| Sous-traitant(s) | Hébergeur en Côte d'Ivoire (Q-15) ; MOE pour la maintenance (Q-108) ; opérateur SMS (Q-45) | Contrat comportant des clauses de protection des données (sécurité, confidentialité, sous-traitance ultérieure, restitution / destruction) — **à confirmer par le DPO / juriste** |

---

## 2. Registre des traitements

| N° | Traitement | Finalité | Personnes concernées | Catégories de données | Destinataires | Base légale envisagée |
|----|-----------|----------|----------------------|----------------------|---------------|----------------------|
| T-01 | Gestion des comptes et habilitations | Authentifier, attribuer les droits, séparer les tâches | Utilisateurs (salariés, prestataires) | Identité, matricule, courriel, téléphone (OTP), rattachement, profils, facteurs d'authentification (secret TOTP chiffré), sessions | ASY, AFO, AUD | Exécution du contrat de travail / intérêt légitime (sécurité du SI) — **à confirmer par le DPO / juriste** |
| T-02 | Gestion des détenteurs et des affectations | Savoir qui détient quel bien ; responsabilité individuelle ; restitution au départ | Agents détenteurs (y compris partis) | Nom, prénoms, matricule, fonction, structure, site, date de départ, biens affectés, PV, signatures | DPA, GES, CHS (périmètre), DAF, AUD ; l'agent pour ses biens | Intérêt légitime (protection du patrimoine) et obligations comptables — **à confirmer par le DPO / juriste** |
| T-03 | Inventaire physique | Constater la présence et l'état des biens | Agents d'inventaire, détenteurs | Identité de l'agent, horodatage, **géolocalisation du constat**, **photos** (peuvent montrer des personnes ou des bureaux), signature des PV | SUP, DPA, GES, AUD, COM | Intérêt légitime / obligation légale de tenue de l'inventaire — **à confirmer par le DPO / juriste** |
| T-04 | Signatures de remise et de restitution | Preuve de remise d'un bien | Détenteurs, gestionnaires | **Image de signature manuscrite** (statique, Q-107), nom, date | Mêmes que T-02 | Intérêt légitime (preuve) — **à confirmer par le DPO / juriste** |
| T-05 | Sinistres, pertes et vols | Instruire, réformer, imputer | Déclarant, détenteur, tiers éventuels | Récit, pièces (dépôt de plainte), constat d'assurance | DPA, GES, DAF, COM, AUD | Intérêt légitime / obligations légales — **à confirmer par le DPO / juriste** |
| T-06 | Piste d'audit et journaux de connexion | Traçabilité, détection des fraudes, preuve | Utilisateurs | Identité, actions, valeurs avant / après, adresse IP, appareil, horodatage | AUD, DPA, ASY (journaux de connexion seulement) | Obligation comptable de traçabilité et intérêt légitime (sécurité) — **à confirmer par le DPO / juriste** |
| T-07 | Notifications | Informer des tâches et échéances | Utilisateurs | Courriel, téléphone, contenu de la notification | Messagerie interne, opérateur SMS (OTP de secours) | Intérêt légitime |
| T-08 | Parc automobile (L2) | Gestion des véhicules, carburant | Conducteurs | Identité, permis (n°, validité), affectations de véhicule, consommations | PAU, DPA, DAF | **À confirmer par le DPO / juriste** — traitement à instruire avant le L2 ; données de localisation de véhicule **exclues** sans étude d'impact préalable |

> Le traitement T-03 produit des données de **localisation** : uniquement la position au
> moment du constat (pas de suivi continu, pas de localisation en arrière-plan,
> `exigences-securite-asvs.md` §V10). Le caractère éventuellement soumis à une formalité
> renforcée est **à confirmer par le DPO / juriste**.

---

## 3. Minimisation

| Principe | Application dans le SIGP |
|----------|--------------------------|
| Données strictement nécessaires | Aucune donnée de santé, d'opinion, de situation familiale, ni de rémunération ; pas de date de naissance ; pas d'adresse personnelle |
| Champs libres | Avertissement dans l'interface (« ne saisissez pas d'information personnelle non nécessaire ») sur les commentaires, motifs et descriptions |
| Photos | Consigne de cadrage sur le bien ; suppression des métadonnées EXIF au ré-encodage (SIGP-13) |
| Géolocalisation | Capturée au seul constat, précision arrondie à 10 m [MOE], facultative si le site est déjà connu (paramètre de campagne) |
| Signature | Image statique ; aucune donnée biométrique dynamique (vitesse, pression) — Q-107 |
| Accès | Besoin d'en connaître : `matrice-rbac.md` (périmètre, valorisation séparée, AUD en lecture) ; le détenteur ne voit que ses propres biens |
| Paquet mobile | Limité à la zone désignée ; noms des détenteurs seulement (pas de courriel ni de téléphone) ; expiration 7 jours |
| Exports | Colonnes personnelles exclues par défaut des exports de masse, incluses seulement sur demande explicite et tracée |

---

## 4. Durées de conservation

| Donnée | Durée active | Sort final | Source |
|--------|-------------|------------|--------|
| Pièces justificatives, écritures, PV, registre (y compris les noms qui y figurent) | 10 ans après clôture de l'exercice concerné | Archivage puis destruction ou versement | Q-26 |
| Fiche de l'agent parti (détenteur) | Tant qu'un bien ou une pièce en conservation le cite | **Anonymisation** à la plus tardive des deux dates : départ + 5 ans, fin de conservation de la dernière pièce le citant | Q-26, **Q-100** |
| Compte utilisateur | Désactivé au départ | Identifiants de connexion et facteurs supprimés à 3 mois [MOE] ; identité suit la règle de l'agent | Q-100 |
| Piste d'audit | 10 ans (partition annuelle) | Purge de la partition ; données personnelles chiffrées par personne et rendues illisibles par destruction de clé à l'anonymisation de la personne | Q-100 |
| Journaux de connexion | 12 mois | Suppression | **Q-105** |
| Journaux techniques (`Loki`) | 30 jours | Suppression | Q-105 |
| Photos et géolocalisation de constats « conformes » | 3 ans après clôture de la campagne | Suppression | Q-105 |
| Photos et géolocalisation justifiant un écart, une perte ou une sortie | Suivent la pièce (10 ans) | Comme la pièce | Q-105 |
| Exports temporaires | 7 jours | Suppression automatique | Q-105, SIGP-14 |
| Notifications | 1 an | Suppression | Q-105 |
| Données locales du terminal mobile | Jusqu'à synchronisation réussie, au plus 7 jours après expiration du paquet | Effacement local ; effacement à distance à la révocation | D-07 |
| Sauvegardes | 90 jours | Rotation | `exigences-securite-asvs.md` §15.2 |

> Toutes les durées ci-dessus (hors Q-26 déjà décidé) sont des **propositions MOE à
> confirmer par le DPO / juriste**. Une donnée anonymisée en base peut subsister dans une
> sauvegarde au plus 90 jours ; à la restauration, la tâche d'anonymisation est rejouée
> avant remise en service.

---

## 5. Mesures techniques

### 5.1 Anonymisation à 5 ans après le départ (Q-26, Q-100)

1. Tâche planifiée mensuelle (`WRK`) : sélectionne les agents dont la date de départ
   est dépassée de 5 ans **et** qui ne sont plus cités par une pièce en conservation.
2. Remplacement irréversible : nom, prénoms, matricule, fonction, coordonnées remplacés par
   `Agent anonymisé n° <aléatoire>` ; liaisons conservées (les historiques restent
   cohérents, le bien garde « un détenteur » sans identité).
3. Signatures manuscrites et photos d'identité éventuelles supprimées.
4. Piste d'audit : les champs personnels des événements sont chiffrés avec une **clé par
   personne** ; l'anonymisation détruit la clé (effacement cryptographique). La chaîne
   d'empreintes porte sur le chiffré : elle reste vérifiable (RG-DATA-01).
5. Journal de l'opération (nombre d'agents traités, sans identité) et rapport au DPO.
6. Test automatisé : après exécution, aucune requête ni export ne restitue l'identité ;
   la vérification d'intégrité de l'audit reste « conforme ».

> Le maintien du nom dans les pièces comptables conservées 10 ans est une conséquence de
> l'obligation de conservation ; la conciliation des deux règles est **à confirmer par le
> DPO / juriste** (Q-100).

### 5.2 Pseudonymisation hors production

| Environnement | Données |
|---------------|---------|
| Développement, intégration | Jeu synthétique (aucune donnée réelle) |
| Recette | Reprise pseudonymisée |
| Préproduction | Copie de production pseudonymisée |

Règles de l'outil de pseudonymisation (versionné, exécuté **dans la zone de production**
avant toute copie) :

- noms, prénoms → valeurs fictives cohérentes (même agent ⇒ même pseudonyme dans la copie) ;
  matricules → identifiants re-générés ; courriels → `agentNNN@exemple.invalid` ;
  téléphones → numéros fictifs ;
- signatures, photos de constats → remplacées par des images neutres ;
- géolocalisations → déplacées au centroïde du site ;
- secrets TOTP, sessions, journaux de connexion → non copiés ;
- champs libres → vidés ou remplacés ;
- les montants et la structure du patrimoine sont conservés (nécessaires aux tests) ;
  leur sensibilité commerciale justifie le même contrôle d'accès qu'en production ;
- contrôle automatique après pseudonymisation : recherche d'échantillons de noms réels ;
  échec ⇒ copie bloquée.

### 5.3 Autres mesures

| Mesure | Référence |
|--------|-----------|
| Chiffrement en transit (TLS 1.3) et au repos (AES-256, SQLCipher sur mobile) | ENF-SEC-05, `exigences-securite-asvs.md` V6, V9 |
| Contrôle d'accès par périmètre, journalisation des consultations sensibles | `matrice-rbac.md`, ASVS 8.3.5 |
| Hébergement et sauvegardes en Côte d'Ivoire | Q-15 |
| Télémaintenance encadrée, sans extraction de données | Q-108 |
| Effacement à distance des terminaux mobiles | D-07, M-15 |
| Sensibilisation des utilisateurs (charte d'utilisation, mention dans la formation) | Plan de conduite du changement |

---

## 6. Droits des personnes

| Droit | Modalité dans le SIGP | Délai cible |
|-------|----------------------|-------------|
| Information | Mention d'information à la première connexion et dans la charte ; affichage dans l'application mobile avant le premier constat géolocalisé | — |
| Accès | Le détenteur consulte ses biens dans le portail (US-04x) ; demande complète au DPO ⇒ extraction par le DPA, tracée | **À confirmer par le DPO / juriste** |
| Rectification | Données d'identité : système RH / annuaire source ; données SIGP : DPA ou GES sur demande | Idem |
| Opposition / effacement | Limités par les obligations de conservation (Q-26) ; examinés par le DPO | Idem |
| Réclamation | Auprès du DPO, puis de l'ARTCI | — |

---

## 7. Transferts et sous-traitance

- **Hébergement** : en Côte d'Ivoire, sur infrastructure de l'entreprise ou d'un hébergeur
  local (Q-15) ; sauvegardes et site de secours également en Côte d'Ivoire.
- **Aucun transfert hors de Côte d'Ivoire prévu** en exploitation : pas de service SaaS
  étranger (télémétrie, rapport de plantage, cartographie en ligne, traduction).
- **Points d'attention** :
  - magasins d'applications mobiles et notifications push : aucune donnée personnelle
    dans le contenu des notifications push ; distribution par MDM privilégiée ;
  - opérateur SMS : numéro et code OTP seulement ; vérifier sa localisation ;
  - télémaintenance de la MOE (Q-108) : accès depuis la Côte d'Ivoire par bastion ; si un
    intervenant est situé hors du pays, l'accès à distance peut être assimilé à un
    transfert — **à confirmer par le DPO / juriste**.
- Tout transfert futur hors du pays nécessite une analyse préalable et, le cas échéant,
  une autorisation de l'ARTCI — **à confirmer par le DPO / juriste**.

---

## 8. Formalités auprès de l'ARTCI

| Action | Responsable | Échéance | Statut |
|--------|-------------|----------|--------|
| Déterminer le régime applicable à chaque traitement T-01 à T-08 (déclaration, autorisation ou dispense) | DPO / juriste | Avant la recette | **À confirmer par le DPO / juriste** |
| Accomplir les formalités préalables auprès de l'ARTCI | DPO | Avant la mise en production | À faire |
| Désignation / déclaration du correspondant à la protection des données, si applicable | Direction | Avant la mise en production | **À confirmer par le DPO / juriste** |
| Information des représentants du personnel, si requise par le droit du travail | DRH | Avant le déploiement mobile | **À confirmer par le DPO / juriste** |
| Procédure de notification des violations de données (à l'autorité et aux personnes) | DPO + RSSI | Avant la mise en production | Modèle fourni par la MOE ; délais **à confirmer par le DPO / juriste** |
| Tenue à jour du registre (§2) | DPO | Permanente | Base fournie |

---

## 9. Analyse d'impact

Une analyse d'impact est recommandée par la MOE pour T-03 (géolocalisation et photos)
et T-08 (L2, conducteurs) : traitement à grande échelle de données de localisation de
salariés. Son caractère obligatoire est **à confirmer par le DPO / juriste**.
`analyse-risques.md` fournit les éléments de sécurité (scénarios SO-03, SO-05, SO-16).

---

## 10. Violations de données

1. Détection (alertes M-11, M-14, journal) → qualification par RSSI et DPO sous 24 h.
2. Confinement (révocation de comptes ou de terminaux, rotation de secrets).
3. Évaluation du risque pour les personnes ; notification à l'ARTCI et information des
   personnes selon le droit applicable — **à confirmer par le DPO / juriste**.
4. Registre interne des violations, tenu même sans notification.
