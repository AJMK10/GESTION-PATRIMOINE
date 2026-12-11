| col1 | col2 | col3 |
| ---- | ---- | ---- |
|      |      |      |
|      |      |      |

# Manuel d'utilisation — SIGP (Système d'Information de Gestion du Patrimoine)

SIGP est la plateforme de gestion de patrimoine de Burinfort SA : de la découverte sur le site
vitrine à la gestion quotidienne du parc (biens, utilisateurs, comptabilité), en passant par
l'inscription en libre-service. Ce manuel suit pas à pas une organisation fictive, « Ivoire
Équipements », qui découvre SIGP et immatricule son premier bien.

Chaque étape est illustrée par une capture d'écran réelle de l'application.

## Sommaire

1. [Découvrir SIGP et créer son espace](#1-découvrir-sigp-et-créer-son-espace)
2. [Première connexion](#2-première-connexion)
3. [Préparer le référentiel](#3-préparer-le-référentiel)
4. [Gérer les utilisateurs](#4-gérer-les-utilisateurs)
5. [Entrer un bien dans le patrimoine](#5-entrer-un-bien-dans-le-patrimoine)
6. [Consulter la fiche d&#39;un bien et ajouter une photo](#6-consulter-la-fiche-dun-bien-et-ajouter-une-photo)
7. [Pour aller plus loin](#7-pour-aller-plus-loin)

---

## 1. Découvrir SIGP et créer son espace

La page d'accueil du site vitrine présente la solution ; la page **Tarifs** compare les offres
disponibles (Essentiel, Professionnel, Entreprise) selon le nombre de biens et d'utilisateurs.

![Page d'accueil du site vitrine](images/01-site-accueil.png)

![Page des tarifs](images/02-site-tarifs.png)

Pour créer son espace, l'organisation renseigne en une seule fois :

- son identité (nom, type — entreprise privée ou administration publique —, pays) ;
- l'offre souhaitée et la périodicité de facturation ;
- les informations du compte administrateur (prénom, nom, e-mail professionnel qui servira
  d'identifiant de connexion, mot de passe).

![Formulaire d'inscription](images/03-inscription-formulaire-vide.png)

Aucune carte bancaire n'est demandée : l'essai gratuit dure 14 jours. Dès la validation du
formulaire, l'espace est créé — isolé des autres clients — avec un **code client** et
l'**identifiant de connexion** de l'administrateur.

![Espace prêt après inscription](images/05-inscription-espace-pret.png)

> **Astuce.** Conservez le code client : il est demandé par le support en cas de besoin.

## 2. Première connexion

La connexion se fait via la page d'authentification SIGP (SSO OIDC). Identifiant = l'adresse
e-mail renseignée à l'inscription.

![Écran de connexion](images/06-connexion-keycloak.png)

À la toute première connexion, un e-mail de vérification d'adresse peut être envoyé : il suffit
de suivre le lien reçu pour confirmer le compte avant d'accéder au tableau de bord.

Un espace tout juste créé est vide : aucun bien, aucun référentiel. C'est le point de départ.

![Tableau de bord vide](images/07-tableau-de-bord-vide.png)

## 3. Préparer le référentiel

Avant d'enregistrer des biens, deux référentiels doivent exister :

### Les localisations

Une arborescence **pays → ville → site → bâtiment → local** décrit où se trouvent les biens.
Chaque niveau se crée depuis *Référentiel → Localisations*, en choisissant le niveau, un code,
un libellé, et — sauf pour le pays — le parent auquel le rattacher.

![Arborescence des localisations](images/13-localisations-arborescence.png)

### La nomenclature

Une seconde arborescence, **famille → sous-famille → catégorie**, classe les biens par nature
(informatique, mobilier, véhicules…). Chaque catégorie porte ses paramètres comptables SYSCOHADA
(comptes, durée d'amortissement, seuil d'immobilisation).

![Arborescence de la nomenclature](images/15-nomenclature-arborescence.png)

Les paramètres comptables d'une catégorie sont saisis puis **soumis** par leur auteur : conforme
au principe de séparation des tâches, ils devront être validés par une autre personne (le
directeur financier, par exemple) avant d'être utilisables.

![Paramètres comptables d'une catégorie](images/16-parametres-comptables-remplis.png)

### Les fournisseurs

Chaque fournisseur du patrimoine (code et raison sociale a minima) est enregistré depuis
*Référentiel → Fournisseurs*.

![Fiche fournisseur créée](images/19-fournisseur-cree.png)

## 4. Gérer les utilisateurs

La page *Administration → Utilisateurs* liste les comptes de l'organisation.

![Liste des utilisateurs](images/20-utilisateurs-liste.png)

Un nouvel utilisateur est créé avec son identité, son identifiant de connexion, son e-mail et un
**profil initial** (Directeur financier, Gestionnaire patrimoine, Auditeur…). Aucun mot de passe
n'est saisi par l'administrateur : un e-mail d'invitation permet à la personne de choisir
elle-même le sien.

![Création d'un nouvel utilisateur](images/21-utilisateurs-nouveau-compte.png)

Certains profils, dits sensibles (Directeur financier, Membre de commission…), nécessitent une
**approbation** avant de devenir actifs — une sécurité supplémentaire tracée dans l'historique.

![Profils approuvés sur la fiche utilisateur](images/23-utilisateurs-profils-approuves.png)

Côté invité, le lien reçu par e-mail ouvre un formulaire d'activation où il choisit son mot de
passe ; il peut ensuite se connecter normalement.

![Formulaire d'activation d'un compte invité](images/24-activation-formulaire.png)

> **Pourquoi deux comptes au minimum ?** SIGP applique la séparation des tâches sur les
> opérations sensibles (validation d'une réception, d'un paramètre comptable…) : la personne qui
> crée une opération ne peut pas la valider elle-même. Une organisation a donc besoin d'au moins
> un second utilisateur habilité à valider.

## 5. Entrer un bien dans le patrimoine

Les biens sont immatriculés automatiquement à la validation d'une **réception** rattachée à une
**commande**. La commande précise le fournisseur, la catégorie, la désignation, la quantité et le
prix unitaire hors taxes.

![Formulaire de commande](images/30-commande-formulaire.png)

À la réception de la marchandise, un procès-verbal (PV) de réception est créé : local de
réception, commande d'origine, quantité effectivement conforme.

![Formulaire de réception](images/32-reception-formulaire.png)

Le PV est ensuite **soumis**, puis doit être **validé par une autre personne** que son auteur
(principe des quatre yeux). Tant qu'il n'est pas traité, il apparaît « à valider ».

![Réception en attente de validation](images/34-reception-a-valider.png)

Dès la validation, les biens sont créés et immatriculés automatiquement (code bien, QR code,
code-barres) et apparaissent dans le registre *Biens*.

![Registre des biens](images/36-biens-registre.png)

## 6. Consulter la fiche d'un bien et ajouter une photo

Chaque bien dispose d'une fiche détaillée, organisée en onglets : Identification, Étiquette,
Localisation, Composants, Décomposition, Éclatement, Documents, **Photos**, Amortissement,
Historique, Maintenance.

![Fiche d'un bien — onglet Identification](images/37-fiche-bien-identification.png)

L'onglet **Photos** permet d'illustrer la fiche avec une ou plusieurs images (JPEG, PNG ou
WEBP, 10 photos maximum par bien). Un simple clic sur « Choisir un fichier » puis « Ajouter la
photo » suffit.

![Onglet Photos avant ajout](images/38-fiche-bien-photos-vide.png)

![Photo ajoutée sur la fiche du bien](images/40-fiche-bien-photos-ajoutee.png)

## 7. Pour aller plus loin

Ce manuel couvre le parcours minimal, de l'inscription à l'entrée du premier bien. SIGP couvre
par ailleurs, selon l'offre souscrite : les mouvements (affectation, transfert, prêt, mise à
disposition), l'inventaire et les campagnes de rapprochement, la réforme et la sortie des biens
(cession, mise au rebut, perte/vol), la comptabilité complète (exercices, écritures, dotations
d'amortissement, valorisation, rapprochement comptable), la maintenance (GMAO), les assurances,
la flotte automobile, l'immobilier (baux, loyers, contentieux), et les imports en masse.

Pour une démonstration guidée pas à pas depuis un terminal, voir [`docs/DEMO.md`](../DEMO.md).
