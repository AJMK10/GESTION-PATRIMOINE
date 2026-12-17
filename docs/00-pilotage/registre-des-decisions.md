# Registre des décisions — SIGP

| Champ | Valeur |
|-------|--------|
| Version / date | 1.1 — 01/12/2026 (ajout des questions Q-47 à Q-109, revue de cohérence R-01 à R-11, arbitrages D-14 à D-18) |
| Statut | **En vigueur** — référence unique pour les phases 3 à 7 |
| Mandat | Le maître d'ouvrage a délégué à la MOE, le 30/11/2026, les décisions nécessaires pour terminer la conception |

## 0. Lecture

- **Origine** : `MOA` = décision du maître d'ouvrage ; `MOE` = décision prise par la MOE par
  délégation.
- **À confirmer** : une décision MOE qui touche une règle comptable, fiscale ou juridique
  est **applicable pour la conception** mais doit être confirmée par l'interlocuteur
  indiqué **avant la recette**. Le logiciel est conçu pour que ces valeurs soient des
  **paramètres** : leur confirmation ou leur changement ne remet pas en cause la conception.
- Règle de conception qui en découle : **aucune valeur comptable ou fiscale n'est codée en
  dur**, et aucune valeur fiscale (coefficients, seuils) n'est livrée par défaut.

## 1. Décisions

| ID | Sujet | Décision | Origine | À confirmer par |
|----|-------|----------|---------|-----------------|
| Q-01 | Type d'organisation du pilote | Entreprise privée, SYSCOHADA révisé ; modèle prêt pour le public, non développé en L1 | MOA | — |
| Q-02 | Pays et textes | Côte d'Ivoire (loi 2013-450, ARTCI) ; comptabilité-matières hors pilote | MOE | MOA |
| Q-03 | Montants et arrondi | Stockage `NUMERIC(18,2)` ; arrondi selon la devise (0 décimale en XOF, 2 sinon), mode « demi supérieur », à chaque ligne d'amortissement ; la dernière dotation absorbe l'écart (RG-CPT-02). Mode d'arrondi = paramètre d'entité | MOE | DAF |
| Q-04 | Prorata temporis | Le moteur supporte trois conventions : **jours réels** (formule CDC F-CPT-02), 30/360, mois entiers. Valeur proposée au paramétrage : jours réels. Paramètre d'entité, validé par la DAF (US-005) | MOE | DAF |
| Q-05 | Coefficients dégressifs | Table paramétrable (durée min., durée max., coefficient) par entité et par type de plan ; **aucune valeur livrée** ; le dégressif est indisponible tant que la table n'est pas validée | MOE | DAF / fiscaliste |
| Q-06 | Périodicité | Périodes mensuelles ; clôture mensuelle = verrouillage des mouvements à impact comptable ; traitement de dotation lançable par mois, trimestre ou année ; clôture annuelle = gel des dotations | MOE | DAF |
| Q-07 | Périmètre du lot 1 | Proposition MOE retenue (REF, ACQ, MVT, INV, CPT, PIL, SOR, WKF, ADM, sécurité ; MNT/AUTO/IMMO en L2) | MOA | — |
| Q-08 | Plans multiples | Plans comptable et fiscal + dérogatoires en L1 ; IFRS en L3 ; modèle multi-plans dès L1 | MOA | — |
| Q-09 | Séparation des tâches | Non désactivable pour les sorties, la comptabilité, les habilitations et les transferts entre entités ; au choix de chaque entité pour les mouvements internes et les inventaires (révisé le 17/12/2026, V066) | MOA | — |
| Q-10 | Immobilisation en cours | Agrégat `ImmobilisationEnCours` distinct ; fiches biens créées à la mise en service (totale ou partielle) ; non amortie (RG-CPT-06) | MOE | DAF |
| Q-11 | Statut avant PV de réforme | « Proposé à la réforme » jusqu'au PV approuvé ; rejet ou avis « réaffecter / réparer » ⇒ retour au statut antérieur (mémorisé) | MOE | MOA |
| Q-12 | Réception → service direct | Interdit (CDC) ; parcours enchaîné dans l'interface (réception, étiquetage, affectation) | MOE | — |
| Q-13 | Capacité hors ligne | Dimensionnement : 50 000 biens et 5 000 photos par terminal ; durée portée à 7 jours par Q-75 (R-07) | MOE | RSSI |
| Q-14 | RFID | L1 : code 128 et QR ; RFID UHF en L2 via SDK des lecteurs retenus | MOE | MOA |
| Q-15 | Hébergement | Sur site (datacenter du MOA) ou cloud souverain ivoirien ; architecture conteneurisée portable ; pas de SaaS hors pays | MOE | DSI |
| Q-16 | Interface ERP | L1 : export fichier CSV normé + API REST d'accusé d'intégration ; connecteur spécifique en L2 quand l'ERP sera connu | MOE | DAF / DSI |
| Q-17 | Annuaire et SSO | Keycloak fédéré avec l'AD (LDAP) ; OIDC pour le SIGP ; SAML 2.0 disponible côté Keycloak | MOE | DSI |
| Q-18 | Signature | L1 : signature simple (validation authentifiée horodatée) + manuscrite sur tablette ; avancée en L2 | MOE | MOA |
| Q-19 | Volumétrie | Valeurs CDC : 500 000 biens, 2 000 nommés, 300 simultanés | MOE | MOA |
| Q-20 | Mode d'acquisition | Développement spécifique, code cédé au MOA | MOE | MOA |
| Q-21 | Durée d'usage et seuils | Durée d'utilité portée par la catégorie, surchargeable par bien ; **seuils saisis par la DAF** au paramétrage, sans valeur livrée | MOE | DAF |
| Q-22 | Administrateur fonctionnel | Profil ajouté, distinct de l'administrateur système | MOE | — |
| Q-23 | Droits de l'administrateur système | Aucune écriture métier ; cumul avec un profil métier interdit | MOE | — |
| Q-24 | Devises et taux | XOF (tenue), EUR, USD ; EUR/XOF à la parité fixe 655,957 ; autres taux saisis ou importés par date ; taux proposé = dernier connu à la date de facture | MOE | DAF |
| Q-25 | Alerte coût de maintenance | 50 % de la VNC, paramétrable par catégorie (L2) | MOE | — |
| Q-26 | Conservation | Pièces et écritures : 10 ans ; données personnelles d'un agent parti : conservées tant qu'un bien ou une pièce le cite, puis anonymisées 5 ans après le départ | MOE | DPO / juriste |
| Q-27 | Identité MOA | Sans objet pour la conception | — | MOA |
| Q-28 | Module magasin | Hors L1 et L2 | MOE | — |
| Q-29 | OCR | L2 ; L1 : recherche plein texte sur PDF natifs et métadonnées | MOE | — |
| Q-30 | Portail détenteur | L1 : consultation de ses biens et signature des PV ; demandes et déclarations en L2, sauf déclaration de perte / vol en L1 (US-083) | MOE | — |
| Q-31 | Éclatement d'un lot | Répartition égale de la valeur et des cumuls ; écart d'arrondi sur la dernière unité ; répartition modifiable avant validation | MOE | DAF |
| Q-32 | Seuils de validation | Paramétrables par circuit et par profil ; le montant de référence est la VNC (valeur d'origine si pas encore amorti) | MOE | MOA |
| Q-33 | Transfert d'un bien en stock | Autorisé (T20 / T21) | MOA | — |
| Q-34 | Réforme d'un bien en stock | Interdite | MOA | — |
| Q-35 | Bien en stock manquant | Pas de changement de statut ; écart justifié | MOA | — |
| Q-36 | Transfert inter-sociétés | Nouveau code chez le receveur ; fiches liées | MOA | — |
| Q-37 | Taux de vétusté | Cumul des amortissements (plan comptable) ÷ base amortissable | MOE | DAF |
| Q-38 | Écriture d'acquisition | À la validation du PV de réception / de la pièce d'entrée | MOA | — |
| Q-39 | Amortissement d'un bien manquant | Continue jusqu'à la date de sortie retenue dans le dossier de perte | MOE | DAF |
| Q-40 | Réforme pendant un inventaire | Avertissement, non bloquant ; RG-INV-02 s'applique | MOE | — |
| Q-41 | Mouvement partiel d'un lot | Interdit : éclatement préalable | MOE | — |
| Q-42 | Paramètres sans effet rétroactif | RG-REF-01 adoptée ; validation DAF des paramètres comptables, DPAT du masque | MOE | — |
| Q-43 | Référentiels partagés | Fournisseurs, marques, modèles partagés au niveau du groupe | MOE | — |
| Q-44 | Taille des imports | 50 000 lignes par fichier (référentiels), 100 000 pour la reprise du patrimoine | MOE | — |
| Q-45 | Seconds facteurs | TOTP ; OTP SMS en secours | MOE | RSSI |
| Q-46 | Profils sensibles | Approbation par le directeur du patrimoine ou un second administrateur système | MOE | — |

## 2. Décisions de conception transverses (phases 4 à 7)

| ID | Sujet | Décision | Détail |
|----|-------|----------|--------|
| D-01 | Style d'architecture | Monolithe modulaire, architecture hexagonale par module | ADR-001 |
| D-02 | Pile technique | TypeScript : NestJS (API), React + Vite (web), React Native / Expo (mobile), PostgreSQL 16 + PostGIS | ADR-002 |
| D-03 | Migrations | Scripts SQL versionnés exécutés par Flyway | ADR-003 |
| D-04 | Attributs dynamiques | Colonne `JSONB` validée par JSON Schema généré depuis la catégorie, index GIN | ADR-004 |
| D-05 | Identité | Keycloak (OIDC), fédération AD | ADR-005 |
| D-06 | Événements | Outbox transactionnelle + BullMQ / Redis | ADR-006 |
| D-07 | Mobile hors ligne | SQLite chiffrée, synchronisation par lots idempotents, serveur maître | ADR-007 |
| D-08 | Documents | Stockage objet S3 (MinIO), PDF par Gotenberg | ADR-008 |
| D-09 | Recherche | PostgreSQL plein texte + `pg_trgm` (pas d'OpenSearch à 500 000 biens) | ADR-009 |
| D-10 | Montants | `decimal.js` côté code, `NUMERIC` en base, chaînes décimales dans l'API | ADR-010 |
| D-11 | Cloisonnement | `entite_id` sur toute table métier ; filtrage applicatif + Row Level Security | ADR-011 |
| D-12 | Moteur de workflow | Moteur interne paramétrable (définitions en base), pas de BPMN externe | ADR-012 |
| D-13 | Hébergement | Conteneurs sur Kubernetes (k3s / RKE2) sur site ; Docker Compose en développement | ADR-013 |

## 3. Questions des phases 3 à 7 (Q-47 à Q-109)

Questions ouvertes pendant la rédaction des spécifications, du modèle de données, du contrat
d'API et du dossier de sécurité. La décision indiquée est celle appliquée dans les livrables ;
« Révisée (revue) » signale une décision modifiée par la revue de cohérence (§4). Les numéros
Q-57 à Q-59 n'ont pas été attribués.

| ID | Question | Décision appliquée | Statut | À confirmer par | Source |
|----|----------|--------------------|--------|-----------------|--------|
| Q-47 | Le modèle du domaine ne prévoit aucune transition vers `SORTI` depuis `EN_STOCK`, `EN_SERVICE`, `RECEPTIONNE` ou `EN_TRANSIT` hors réforme (T18) et perte (T19). Or Q-36 impose la sortie chez le cédant d'un transfert inter-entités, et le regroupement de biens comme l'annulation d'un PV de réception exigent une sortie technique. Faut-il ajouter une transition « T22 — sortie technique » (modes `TRANSFERT_SORTANT`, `REGROUPEMENT`, `ANNULATION_RECEPTION`), sans résultat de cession et exclue de l'état E06 ? | T22 (`EN_TRANSIT` → `SORTI`, mode `TRANSFERT_SORTANT`) pour le seul transfert inter-entités ; regroupement reporté en L2 (R-02) ; annulation d'une réception validée hors L1 (pièce de régularisation) | Révisée (revue) | MOA / DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-48 | RG-ACQ-04 exige une étiquette confirmée par scan avant la mise en service : impossible pour un bien incorporel. Une confirmation d'immatriculation sans scan est-elle acceptée pour les incorporels ? | Oui, acte tracé du gestionnaire ; valeur « Aucune (incorporel) » à ajouter au type d'étiquette de la catégorie (US-012) | Appliquée | MOA | `03-specifications/module-patrimoine-acquisition.md` |
| Q-49 | Pour un bien géré en lot, le seuil d'immobilisation (RG-BIEN-01) s'apprécie-t-il sur la valeur de la fiche (lot) ou sur la valeur unitaire ? | Valeur de la fiche, lettre de RG-BIEN-01 | Appliquée | DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-50 | Traitement comptable du crédit-bail en L1 (au bilan ou hors bilan) en attendant EF-ENT-03 (L2) ? | Paramètre d'entité à créer, sans valeur livrée ; mode crédit-bail indisponible tant qu'il n'est pas validé | Appliquée | DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-51 | La TVA non récupérable doit-elle entrer dans la valeur d'origine ? Les biens de faible valeur donnent-ils lieu à une écriture produite par le SIGP ? | Valeur d'origine = HT + frais (CDC F-BIEN-03) ; écriture « faible valeur » seulement si le schéma comptable de l'entité la définit | Appliquée | DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-52 | Événements comptables des immobilisations en cours (comptabilisation de chaque décompte, virement à la mise en service, abandon) et de la correction de valeur avant la première dotation | Événements `COUT_IMMOBILISATION_EN_COURS`, `MISE_EN_SERVICE_IEC`, `CORRECTION_ACQUISITION` paramétrés dans le schéma comptable, sans compte livré | Appliquée | DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-53 | La reprise du patrimoine génère-t-elle une écriture (ex. à-nouveaux) ou aucune ? | Aucune écriture ; concordance assurée par le rapprochement des totaux validé par la DAF | Appliquée | DAF | `03-specifications/module-patrimoine-acquisition.md` |
| Q-54 | Un bien constaté « non reçu » à la réception d'un transfert inter-sites n'a pas de transition prévue (`EN_TRANSIT` → `MANQUANT` absente ; T11 ne part que de `EN_SERVICE`). Quelle issue ? | **Révisée par R-01** : après enquête, non-réception confirmée ⇒ T24 `EN_TRANSIT` → `MANQUANT`, puis dossier de perte (T19) ; le bien reste à la charge du cédant (RG-MVT-02) | Révisée (revue) | MOA | `03-specifications/module-mouvement.md` |
| Q-55 | RG-MVT-03 (L1) ouvre un incident, alors que l'agrégat `Incident` relève du contexte maintenance (L2) | Enregistrement `Incident` minimal en L1 (constat, photos, statut Déclaré / Clos), sans ordre de travail ; enrichi en L2 | Appliquée | MOA | `03-specifications/module-mouvement.md` |
| Q-56 | Le circuit inter-sites du CDC (F-MVT-02) et les transitions T20 / T21 font intervenir un « responsable logistique » qui n'a pas de rôle dans la note de cadrage ni dans la matrice §15 | Étape assignée au responsable du site cédant (US-011) ou au `DIRECTEUR_PATRIMOINE` (« Directeur du patrimoine / Logistique », CDC §3.3), au choix du paramétrage du circuit (US-090) | Appliquée | MOA | `03-specifications/module-mouvement.md` |
| Q-60 | Le comptable des immobilisations dispose-t-il d'un profil distinct du directeur financier ? | Oui : profil `COMPTABLE` avec les droits C de la ligne « Amortissements et clôtures » du CDC §15, sans droit de validation ; toute validation revient à `DIRECTEUR_FINANCIER` | Appliquée | DAF | `03-specifications/module-comptabilite.md` |
| Q-61 | Définition opératoire des conventions de prorata (bornes incluses, base 30/360, mois commencé) ; même convention pour les plans comptable et fiscal ? ; prorata de l'exercice de sortie en dégressif fiscal ? | Définitions du §0.4 ; convention paramétrable par type de plan, celle du plan fiscal valant par défaut celle du plan comptable ; exercice de sortie en dégressif proratisé selon la convention du plan (à confirmer) | Appliquée | DAF, expert-comptable | `03-specifications/module-comptabilite.md` |
| Q-62 | Grain des lignes et méthode d'arrondi infra-annuelle ; méthode de calcul du dérogatoire | Lignes mensuelles, arrondi cumulatif dans l'exercice, solde au dernier exercice ; dérogatoire cumulatif par bien à chaque traitement ; volumétrie à réestimer (environ 12 fois l'hypothèse annuelle de la note de cadrage) | Appliquée | DAF, MOE | `03-specifications/module-comptabilite.md` |
| Q-63 | Le traitement définitif exige-t-il la clôture préalable des périodes ? Que faire des biens en anomalie bloquante ? | Oui, clôture préalable ; exclusion confirmée par l'initiateur, visible du valideur, puis traitement complémentaire ; clôture annuelle bloquée tant qu'il reste des exclus | Appliquée | DAF | `03-specifications/module-comptabilite.md` |
| Q-64 | Règle de ventilation analytique des dotations d'un bien transféré en cours de mois ; niveau de détail de l'export ERP | Paramètres d'entité ; valeurs proposées : centre de coût en fin de période ; export agrégé par compte, centre de coût et événement | Appliquée | DAF | `03-specifications/module-comptabilite.md` |
| Q-65 | Présentation de la réévaluation, plafond de la reprise de dépréciation, traitement d'une correction de base après la première dotation | Écart ajouté au brut, cumul conservé (autre présentation paramétrable), plan fiscal inchangé ; reprise plafonnée à la VNC hors dépréciation ; rattrapage immédiat en ligne de régularisation | Appliquée | DAF, expert-comptable | `03-specifications/module-comptabilite.md` |
| Q-66 | Enregistrement d'un bien ancien valorisé et contrepartie comptable | Valeur retenue = valeur d'origine, cumul 0, durée résiduelle saisie ; événement `VALORISATION_BIEN_ANCIEN` avec compte de contrepartie à renseigner par la DAF, ou déclaré « sans écriture » | Appliquée | DAF | `03-specifications/module-comptabilite.md` |
| Q-67 | Quand et comment enregistrer l'indemnité d'assurance (à l'exécution, en complément, plusieurs versements) ? Quels comptes ? | Saisie à l'exécution ou en complément tant que le dossier n'est pas clôturé, validée par la DAF ; écriture `INDEMNITE_ASSURANCE` distincte du résultat de sortie ; comptes à renseigner par la DAF | Appliquée | DAF | `03-specifications/module-sortie.md` |
| Q-68 | Le prix de cession est-il saisi hors taxes ? Comment répartir un prix global entre plusieurs biens ? | Prix hors taxes, TVA facturée hors SIGP ; répartition au prorata des VNC (des valeurs d'origine si toutes les VNC sont nulles), modifiable à total constant | Appliquée | DAF | `03-specifications/module-sortie.md` |
| Q-69 | Comment sortir un bien `EN_STOCK` ou `EN_TRANSIT` perdu ou volé, alors que Q-35 et Q-54 maintiennent son statut et qu'aucune transition vers `MANQUANT` ou `SORTI` n'existe depuis ces statuts (voir aussi Q-47 et Q-71 de `module-inventaire.md`, même lacune côté inventaire) ? | **Débloquée par R-01** : déclaration qualifiée ⇒ T23 (stock) ou T24 (transit) vers `MANQUANT`, puis dossier de perte / vol (US-083, T19) | Révisée (revue) | DPAT, DAF | `03-specifications/module-sortie.md` |
| Q-70 | Le CDC (F-INV-01) cite « entités » dans le périmètre d'une campagne. Une campagne peut-elle couvrir plusieurs sociétés, alors que toute donnée appartient à une seule entité (RG-T01) ? | Une campagne = une entité ; un inventaire de groupe = campagnes parallèles suivies ensemble (vue « toutes mes entités ») | Appliquée | — | `03-specifications/module-inventaire.md` |
| Q-71 | Le modèle ne prévoit le passage `MANQUANT` que depuis `EN_SERVICE` (T11). Que faire d'un manquant au statut `EN_STOCK` (Q-35), `RECEPTIONNE`, `PROPOSE_REFORME`, `REFORME` (et `EN_PRET` / `EN_MAINTENANCE` en L2) ? Conséquence : un bien en stock réellement perdu ne peut jamais sortir de l'actif | Q-35 maintenue : un écart d'inventaire seul ne change pas le statut (mention « non localisé ») ; si l'enquête conclut à une perte ou un vol d'un bien en stock, déclaration qualifiée ⇒ T23 (R-01) ; `PROPOSE_REFORME` / `REFORME` : information du dossier de sortie en cours | Révisée (revue) | MOA | `03-specifications/module-inventaire.md` |
| Q-72 | Le traitement « transfert de régularisation » d'un bien déplacé (F-INV-04) n'est décrit ni dans `module-mouvement.md` ni dans RG-INV-02 (qui bloquerait ce transfert pendant la campagne) | `BORDEREAU_TRANSFERT` de motif `REGULARISATION_INVENTAIRE`, sans transit ni signature, créé validé au titre du lot `LRI` approuvé ; exempté de RG-INV-02 ; même détenteur ; un bien d'une autre entité passe par un transfert inter-entités ordinaire | Appliquée | — | `03-specifications/module-inventaire.md` |
| Q-73 | Qui valide les décisions d'écart ? Le modèle du domaine (T11) indique le gestionnaire ; le CDC §15 indique « Régularisation d'écarts : directeur du patrimoine V, directeur financier V (valeur) » | CDC §15 retenu : lot de décisions d'écart approuvé par le directeur du patrimoine ; valeur validée par le directeur financier dans les pièces aval. Modèle du domaine aligné (T11) le 01/12/2026 | Révisée (revue) | — | `03-specifications/module-inventaire.md` |
| Q-74 | Quel code imprimer sur l'étiquette d'une fiche provisoire créée hors ligne, alors que le code bien n'est attribué qu'à la validation (RG-ADM-04, RG-T07) ? | Identifiant provisoire `PROV-<entité>-<terminal>-<n°>` (QR + code 128, mention « provisoire ») ; étiquette définitive imprimée et confirmée après la régularisation d'entrée (US-023) | Appliquée | — | `03-specifications/module-inventaire.md` |
| Q-75 | Combien de temps l'application peut-elle fonctionner hors ligne après la dernière authentification en ligne, et que faire après des PIN erronés ? | 7 jours calendaires (couvre 5 jours de collecte), paramétrable de 5 à 10 jours ; verrouillage après 5 PIN erronés sans perte des constats. **Remplace la durée de 5 jours de Q-13** (R-07) | Révisée (revue) | RSSI | `03-specifications/module-inventaire.md` |
| Q-76 | Jusqu'à quand s'applique RG-INV-02 (« pendant la campagne ») : la validation ou la clôture ? | Jusqu'à la **validation** : à ce stade tous les écarts sont régularisés ; seule la collecte des signatures reste à faire | Appliquée | MOA | `03-specifications/module-inventaire.md` |
| Q-77 | Le CDC (F-WKF-01) ne dit pas : (a) qui approuve la modification d'un circuit, (b) ce que deviennent les instances en cours quand un circuit change, (c) si un renvoi pour correction relance tout le circuit, (d) si une même personne peut approuver deux étapes d'une même pièce | (a) Approbation par le directeur du patrimoine (directeur financier pour les pièces comptables), mécanisme fixe ; (b) les instances en cours terminent sur leur version ; (c) le renvoi termine l'instance, la nouvelle soumission repart de la première étape ; (d) non, une personne approuve au plus une étape par instance (renforcement de RG-DRT-01) | Appliquée | MOA | `03-specifications/module-workflow-documents.md` |
| Q-78 | EF-ENT-01 demande une « consolidation de groupe » multi-devises. S'agit-il d'une consolidation au sens comptable (éliminations, retraitements, conversion) ou d'un cumul de gestion ? Quelle règle de conversion des entités tenues dans une autre devise ? | Cumul de gestion sans élimination ni retraitement, mention explicite ; mouvements intra-groupe présentés en « dont » ; entités d'une autre devise présentées séparément sans conversion tant que la DAF n'a pas arrêté la règle | Appliquée | DAF | `03-specifications/module-reporting.md` |
| Q-79 | Le CDC ne fixe pas la maquette des états E02 (tableau des immobilisations et des amortissements, annexe) et E04. Faut-il reproduire exactement la présentation des notes annexes SYSCOHADA utilisées par la DAF ? | Structure par compte : brut ouverture, augmentations, diminutions, brut clôture ; amortissements ouverture, dotations, reprises, clôture ; VNC ; contrôles de cohérence en pied. La DAF fournit sa maquette de référence, appliquée en mise en page sans changer les calculs | Appliquée | DAF | `03-specifications/module-reporting.md` |
| Q-80 | Quel est le périmètre exact de la RLS : valeurs système communes, référentiels partagés au niveau du groupe (Q-43), pièces inter-entités, tables de plateforme ? | RLS sur toute table portant `entite_id` ; valeurs système à `entite_id` NULL lisibles par tous, non modifiables ; référentiels partagés filtrés par le groupe ; pièces inter-entités visibles des deux entités ; tables `identite` et techniques hors RLS, protégées par l'application et les privilèges | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-81 | Comment garantir l'inaltérabilité de la piste d'audit sous concurrence ? | Chaînage SHA-256 **par entité**, tête de chaîne verrouillée par `FOR UPDATE` dans un trigger `SECURITY DEFINER` ; fonction de vérification | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-82 | Comment traduire en base la transition T22 proposée par Q-47 et les statuts de création ? | T22 `EN_TRANSIT → SORTI` (événement `TRANSFERT_SORTANT`) ajoutée ; table `creation_autorisee` pour les statuts initiaux par origine | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-83 | Quelles tables partitionner, et comment gérer les références vers elles ? | 4 tables partitionnées par an (§6) ; la PK inclut la clé ; pas de FK vers une table partitionnée ; partitions accessibles via la mère seulement | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-84 | Comment annuler un traitement de dotation définitif sans supprimer de lignes ? | Nouveau traitement lié (`traitement_annule_id`) produisant des lignes `EXTOURNE` négatives ; le traitement initial passe `ANNULE` ; l'exclusion RG-CPT-05 ne porte que sur les traitements actifs | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-85 | Comment matérialiser l'approbation groupée des écarts d'inventaire et l'avancement par zone ? | Table `lot_decision_ecart` (LRI-) avec SoD ; statuts de zone `A_COMPTER → EN_COMPTAGE → COMPTEE → VALIDEE` ou `RETIREE` | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-86 | Les paramètres comptables d'entité ont-ils une valeur par défaut ? | Non : colonnes NULL, version validée par la DAF obligatoire ; le traitement de dotation et la création de plan sont bloqués tant que convention et arrondi ne sont pas validés | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-87 | Comment stocker l'aperçu figé d'une exécution de sortie (« par bien et par plan ») et les sorties sans résultat ? | Une ligne par bien **et par type de plan** ; `calcul_resultat = false` pour `TRANSFERT_SORTANT` et `RESTITUTION` (résultat NULL, exclu de E06) ; indemnité d'assurance dans une table distincte, sans effet sur le résultat (Q-67) | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-88 | Quelles garanties pour la reprise initiale ? | Double validation comptable + métier par deux personnes distinctes de l'initiateur ; tailles maximales (Q-44) ; empreinte de fichier unique ; aucune écriture (Q-53) | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-89 | Comment concilier reporting, RLS et performance ? | Vues propriétaires filtrées explicitement, `security_barrier` ; vues matérialisées privées rafraîchies par `reporting.rafraichir()` ; états « à date » calculés par l'application | Appliquée | — | `05-donnees/modele-donnees.md` |
| Q-90 | Quelle URL de suivi pour les traitements longs ? | `Location: /api/v1/taches-asynchrones/{id}` partout ; `/taches` réservé au workflow. Spécifications patrimoine, comptabilité et référentiel corrigées le 01/12/2026 | Révisée (revue) | — | `06-api/guide-api.md` |
| Q-91 | Quels noms de ressources retenir quand le CDC §17 et le dossier d'architecture diffèrent des spécifications ? | Vocabulaire du glossaire et des spécifications : `/pieces-mouvement`, `/campagnes-inventaire`, `/biens/par-code/{codeBien}`, `/lots-export/{id}/accuses` ; `/ecritures` et `/amortissements` du CDC conservés en lecture. Dossier d'architecture à mettre à jour | Appliquée | — | `06-api/guide-api.md` |
| Q-92 | Faut-il harmoniser les codes d'erreur et leurs statuts HTTP ? | Code unique `SEUIL_DE_VALIDATION_DEPASSE` ; `CAMPAGNE_STATUT_INCOMPATIBLE` conservé pour l'inventaire. Statuts : `SEPARATION_DES_TACHES` et seuils → 403, `BIEN_DEJA_ENGAGE` et doublons → 409, `If-Match` absent → 428, périmé → 412, règle de gestion → 422 (§6.1) | Appliquée | — | `06-api/guide-api.md` |
| Q-93 | Quels statuts communs pour les pièces soumises au circuit ? | Énumération unique `StatutPiece` : `BROUILLON`, `SOUMISE`, `EN_VALIDATION`, `VALIDEE`, `EXPEDIEE`, `RECEPTIONNEE`, `CLOTUREE`, `REJETEE`, `ANNULEE` ; le renvoi ramène à `BROUILLON` avec le motif tracé (pas de statut `RENVOYEE`) | Appliquée | — | `06-api/guide-api.md` |
| Q-94 | Comment concilier `X-Entite-Id` obligatoire et la vue « toutes mes entités » ? | Valeur `X-Entite-Id: TOUTES` admise sur les seules routes de consultation (`XEntiteIdConsultation`), combinable avec `?entites=` ; aucune écriture consolidée. Pour `/entites/{id}/…`, l'identifiant du chemin doit être égal à l'en-tête (`403` sinon) | Appliquée | — | `06-api/guide-api.md` |
| Q-95 | Les façades de validation des modules sont-elles maintenues à côté de `/taches/{id}/…` ? | Façades conservées (mêmes contrôles que `/taches/{id}/…`, documentées dans chaque opération) ; signature canonique `POST /taches/{id}/signature` | Appliquée | — | `06-api/guide-api.md` |
| Q-96 | Faut-il garder les routes contextuelles ou génériques des spécifications ? | `/receptions-attendues?siteId=` ; fusions concrètes `/referentiels/fournisseurs/{id}/fusion`, `/referentiels/marques/{id}/fusion`, `/referentiels/modeles/{id}/fusion` ; `/parametres/masque-code` conservé ; commentaires génériques avec énumération fermée d'objets ; aucune route de regroupement tant que Q-47 n'est pas tranchée | Appliquée | — | `06-api/guide-api.md` |
| Q-97 | Quand et comment gérer les abonnements aux webhooks ? | Format des 4 événements figé (`x-lot: L2`), signature HMAC-SHA256 ; aucune route d'abonnement en L1 | Appliquée | — | `06-api/guide-api.md` |
| Q-98 | Les écarts aux conventions imposées par les spécifications sont-ils acceptés ? | Écarts conservés et documentés (§7, §8, §9) ; à confirmer par l'architecte avant la génération des clients | Appliquée | — | `06-api/guide-api.md` |
| Q-99 | Faut-il compléter le modèle du domaine avec les statuts introduits par les spécifications ? | Statuts des spécifications repris dans le contrat (`StatutDossierSortie`, `ZoneInventaire.statut`, `StatutPlan`, `StatutTraitementDotation`, `StatutDefinitionCircuit`) ; `StatutBien` strictement identique au modèle du domaine | Appliquée | — | `06-api/guide-api.md` |
| Q-100 | Comment appliquer Q-26 (anonymisation 5 ans après le départ) alors que les pièces citant l'agent sont conservées 10 ans et que la piste d'audit est chaînée ? | Anonymisation à la plus tardive des dates : départ + 5 ans, fin de conservation de la dernière pièce citant l'agent ; dans l'audit, champs personnels chiffrés par personne et effacés par destruction de la clé (la chaîne reste vérifiable) ; partitions d'audit purgées après 10 ans | Appliquée | DPO / juriste | `07-securite/README.md` |
| Q-101 | Qui prépare, valide et rouvre les clôtures ? (CDC §15 : DAF « V / C ») | Rôle `COMPTABLE` qui prépare (cohérent avec Q-60) ; clôture annuelle demandée par CPT ou DAF, validée par le DAF ≠ demandeur ; clôture mensuelle par le DAF ; réouverture demandée par le CPT validée par le DAF, demandée par le DAF approuvée par la `DIRECTION` | Appliquée | DAF | `07-securite/README.md` |
| Q-102 | Qui saisit les opérations de valorisation (révision, dépréciation…) ? | DPA et CPT : tous types ; GES : révision de base, dépense ultérieure, valorisation d'un bien ancien ; validation toujours par le DAF (aligné sur `module-comptabilite.md` §0.2) | Appliquée | DAF | `07-securite/README.md` |
| Q-103 | Expiration des mots de passe à 90 jours (CDC RG-ADM-02) contraire à ASVS 2.1.10 | Paramètre conservé, 90 jours par défaut pour les comptes locaux conformément au CDC ; écart ASVS déclaré ; recommandation de le désactiver pour les comptes protégés par MFA | Appliquée | RSSI | `07-securite/README.md` |
| Q-104 | Où et comment gérer les secrets et clés ? | Coffre OpenBao (compatible Vault) en haute disponibilité, descellement par parts DSI / RSSI, External Secrets Operator, etcd chiffré, chiffrement MinIO par KES, clés de sauvegarde en séquestre hors ligne | Appliquée | DSI | `07-securite/README.md` |
| Q-105 | Durées non fixées par Q-26 (journaux, photos, exports, notifications) | Journaux de connexion 12 mois ; journaux techniques 30 jours ; photos et positions de constats conformes 3 ans après la campagne, sinon durée de la pièce ; exports temporaires 7 jours ; notifications 1 an | Appliquée | DPO | `07-securite/README.md` |
| Q-106 | Qui peut déclencher l'export intégral de réversibilité ? | Demande par l'ASY, approbation par le DPA **et** le DAF, archive chiffrée, lien à usage unique, tracé | Appliquée | MOA | `07-securite/README.md` |
| Q-107 | Forme de la signature manuscrite sur tablette | Image statique uniquement ; aucune donnée biométrique dynamique | Appliquée | DPO | `07-securite/README.md` |
| Q-108 | Encadrement de la télémaintenance par la MOE | Bastion en Côte d'Ivoire, comptes nominatifs avec MFA, accès sur ticket approuvé, sessions enregistrées, aucune extraction de données, jeux pseudonymisés pour le diagnostic | Appliquée | MOA / DSI / DPO | `07-securite/README.md` |
| Q-109 | Qui modifie les circuits de validation et les seuils ? | L'AFO propose ; le DPA valide (le DAF pour les circuits comptables) ; invariant : au moins un valideur distinct de l'initiateur | Appliquée | MOA | `07-securite/README.md` |


## 4. Décisions de la revue de cohérence (01/12/2026)

| ID | Sujet | Décision | Questions liées | Documents mis à jour | À confirmer par |
|----|-------|----------|-----------------|----------------------|-----------------|
| R-01 | Perte ou vol d'un bien en stock ou en transit | Trois transitions ajoutées : T23 `EN_STOCK` → `MANQUANT` et T24 `EN_TRANSIT` → `MANQUANT` sur déclaration qualifiée (plainte ou constat signé, enquête close), validées par le directeur du patrimoine ; T25 `MANQUANT` → `EN_STOCK` si le bien est retrouvé. Un écart d'inventaire seul ne change toujours pas le statut (Q-35) | Q-35, Q-54, Q-69, Q-71 | `modele-domaine.md` §2, migration `V014` | MOA |
| R-02 | Regroupement de biens | Reporté en L2 ; seul l'éclatement de lot est livré en L1 (US-030) | Q-47 | `modele-domaine.md` §2.2, carte des stories | MOA |
| R-03 | Valideur des décisions d'écart | Directeur du patrimoine (CDC §15) ; T11 alignée | Q-73 | `modele-domaine.md` §2.1 | — |
| R-04 | Avis « réparer » en L1 | La maintenance étant en L2, l'avis « réparer » ramène le bien à son statut antérieur (T15) et ouvre un incident ; T16 vers `EN_MAINTENANCE` est inactive en L1 | Q-11, Q-55 | `modele-domaine.md` §2.1 | — |
| R-05 | Incident en L1 | Enregistrement `Incident` minimal (constat, photos, Déclaré / Clos) sans ordre de travail | Q-55 | déjà appliqué (`V004`, US-043) | MOA |
| R-06 | « Responsable logistique » | Pas de nouveau rôle : étape de circuit confiée au responsable du site ou au directeur du patrimoine, par paramétrage | Q-56 | déjà appliqué | MOA |
| R-07 | Durée hors ligne | 7 jours (Q-75) remplace les 5 jours de Q-13 | Q-13, Q-75 | ce registre | RSSI |
| R-08 | URL des traitements longs | `/taches-asynchrones/{id}` partout | Q-90 | specs patrimoine, comptabilité, référentiel ; dossier d'architecture | — |
| R-09 | Délégation au nom d'un absent | Créée par l'administrateur système, effective après approbation du directeur du patrimoine ou du directeur financier ; 60 jours maximum | Q-23 | US-004 | — |
| R-10 | Taux de vétusté | Cumul des amortissements du plan comptable ÷ base amortissable, partout | Q-37 | glossaire, modèle du domaine | DAF |
| R-11 | Noms de ressources dans l'architecture | `/pieces-mouvement`, `/lots-export`, authentification du web via le BFF | Q-90 à Q-99 | dossier d'architecture | — |

## 5. Arbitrages techniques complémentaires (dette des ADR)

| ID | Sujet | Décision | Détail | À confirmer par |
|----|-------|----------|--------|-----------------|
| D-14 | Emplacement de PostgreSQL | Hors du cluster Kubernetes, sur 3 VM dédiées : Patroni + etcd, 1 réplica synchrone en mode non strict (repli asynchrone automatique si le réplica tombe ; RPO ≤ 15 min garanti par l'archivage continu pgBackRest), 1 réplica asynchrone dédié aux états lourds et à l'entrepôt | Exploitation plus simple pour la DSI, sans dépendance à un opérateur Kubernetes ; lève la dette d'ADR-013 | DSI |
| D-15 | File d'attente | Valkey 8 (licence BSD) à la place de Redis ; l'outbox reste la source de vérité : un relais republie tout événement non acquitté, la perte de Valkey ne perd aucun événement | Lève la dette de licence d'ADR-006 | DSI |
| D-16 | Stockage objet | Le code n'utilise que l'API S3. Production : MinIO sous souscription commerciale (images maintenues, *object lock*) ; alternative qualifiée : Ceph RGW. La suite d'intégration est jouée sur les deux | Lève la dette d'ADR-008 ; anonymisation et pièces verrouillées traitées par Q-100 | MOA (budget), DSI |
| D-17 | Arrondi des montants négatifs | Demi « s'éloignant de zéro » (`ROUND_HALF_UP` de `decimal.js`), symétrique pour les reprises et les annulations | Paramètre d'entité comme Q-03 | DAF |
| D-18 | Volumétrie des lignes d'amortissement | Lignes mensuelles (module comptabilité) : ≈ 12 M lignes par an et par plan à 500 000 biens, soit ≈ 120 M lignes à 5 ans pour 2 plans ; table partitionnée par exercice, ≈ 40 Go index compris | Dossier d'architecture §7 mis à jour | — |
