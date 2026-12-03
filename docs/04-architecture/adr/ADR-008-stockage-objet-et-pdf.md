# ADR-008 — Stockage objet S3 (MinIO) et génération PDF par Gotenberg

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | EF-ACQ-08, EF-WKF-02, EF-WKF-03, EF-WKF-04, EF-ACQ-04, EF-PIL-03, ENF-PI-01, ENF-DON-04, ENF-SEC-05, ENF-SEC-08, ENF-EXP-04, ENF-SEC-09 |

## Contexte

Le SIGP gère des volumes importants de fichiers : pièces justificatives et GED
versionnée (EF-ACQ-08, EF-WKF-02), photos d'inventaire, PDF générés — PV de réception,
de prise en charge, de réforme, bordereaux, étiquettes, états (EF-WKF-04, EF-ACQ-04,
EF-PIL-03) —, fichiers d'import et d'export. Volume estimé à 5 ans : **3 à 5 To**
(§7 du dossier). Contraintes : PDF, JPG, PNG, DOCX, XLSX jusqu'à 20 Mo (ENF-PI-01,
RG-T11) ; conservation 10 ans des pièces (ENF-DON-04, Q-26) ; documents validés
verrouillés (RG-T04) ; PDF numérotés avec QR d'authenticité (EF-WKF-04) ; modèles
personnalisables par l'administrateur fonctionnel ; chiffrement AES-256 au repos
(ENF-SEC-05) ; hébergement souverain (ENF-SEC-08) ; export complet pour réversibilité
(ENF-EXP-04).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Fichiers dans PostgreSQL (`bytea` / large objects) + PDF par Puppeteer intégré à l'API | Un seul système ; transactions communes | Base gonflée de plusieurs To : sauvegardes et restaurations incompatibles avec RTO ≤ 4 h ; Chromium dans l'image API (sécurité, mémoire) | Élevé |
| B — Système de fichiers partagé (NFS) + JasperReports | Simple ; Jasper riche pour les états tabulaires | Pas d'URL signées, ni versionnement, ni verrouillage WORM natifs ; NFS fragile sous Kubernetes ; Jasper impose une JVM et un concepteur spécifique peu accessible à l'administrateur fonctionnel | Modéré à élevé |
| C — Stockage objet S3 souverain (**MinIO** distribué, *erasure coding*) + **Gotenberg 8** (HTML/CSS → PDF via Chromium, conteneur sans état) | API S3 standard (portable vers Ceph RGW ou un S3 de cloud souverain) ; versionnement, *object lock*, chiffrement côté serveur, réplication de site ; URL signées ; modèles HTML + CSS d'impression éditables ; Gotenberg isolé et mis à l'échelle à part | Deux composants supplémentaires ; Chromium consomme de la mémoire ; politique de distribution de l'édition communautaire de MinIO à surveiller | Faible à modéré |
| D — Stockage objet d'un cloud public étranger (S3, Azure Blob) | Aucune exploitation | Contraire à Q-15 / ENF-SEC-08 | Rédhibitoire |

## Décision

**Option C retenue** (D-08).

**Stockage (MinIO)** :

- production : 4 nœuds distribués, *erasure coding* (EC:2), 2 To utiles au départ ;
  développement : une instance Docker Compose ;
- buckets : `documents` (GED, versionnement activé — EF-WKF-02), `pieces-validees`
  (PDF signés et pièces verrouillées, **object lock en mode *compliance*, rétention
  10 ans** — ENF-DON-04, RG-T04), `photos`, `echanges` (imports / exports, cycle de vie
  90 jours), `quarantaine` ;
- clé d'objet opaque (`<entite_id>/<annee>/<uuid>`), métadonnées métier en base
  (`document.document`, `document.version_document` : type MIME vérifié, taille,
  SHA-256, auteur, entité) ; l'empreinte SHA-256 est inscrite dans la piste d'audit ;
- dépôt via l'API : liste blanche MIME vérifiée par signature (magic bytes), 20 Mo
  (paramétrable), **analyse ClamAV** avant acceptation ; lecture par **URL signées de
  5 minutes** générées après contrôle d'autorisation (§6.7) ; aucun bucket public ;
- chiffrement côté serveur SSE (AES-256-GCM) avec clés gérées par un KMS (MinIO KES
  adossé à OpenBao / Vault) ; TLS entre l'API et MinIO ;
- réplication de site (*site replication* / *bucket replication*) vers le site distant
  (ENF-SEC-09).

**PDF (Gotenberg 8)** :

- modèles HTML + CSS d'impression (`@page`, en-têtes / pieds) stockés en base,
  versionnés, éditables par l'administrateur fonctionnel avec aperçu ; rendu par un
  moteur de gabarits sans logique (Handlebars) côté worker puis appel
  `POST /forms/chromium/convert/html` ;
- chaque PDF officiel porte son **numéro définitif** (RG-T07), un **QR d'authenticité**
  encodant l'URL de vérification `/verification/{uuid}` et l'empreinte SHA-256, et est
  déposé dans `pieces-validees` ;
- génération asynchrone par la file `pdf` (ADR-006) ; Gotenberg n'est joignable que
  par l'API et les workers (NetworkPolicy), JavaScript désactivé hors besoin, aucun
  accès réseau sortant.

Justification : l'option C sépare les fichiers de la base (sauvegarde et RTO tenables),
fournit nativement versionnement, WORM 10 ans et chiffrement, reste souveraine et
portable via l'API S3, et donne à l'administrateur fonctionnel des modèles HTML
éditables (EF-WKF-04, ENF-EXP-01).

## Conséquences

- Positives :
  - base PostgreSQL limitée à ≈ 150 Go à 5 ans, fichiers à part (3 à 5 To) ;
  - immutabilité des pièces validées garantie par le stockage, pas seulement par
    l'application ;
  - réversibilité : export du bucket + métadonnées CSV / JSON (ENF-EXP-04) ;
  - le code n'utilise que l'API S3 (AWS SDK v3) : changement de fournisseur S3 sans
    modification du code.
- Négatives / dette acceptée :
  - **risque fournisseur MinIO** : l'éditeur a restreint depuis 2025 son édition
    communautaire (AGPLv3) — fonctions retirées de la console, distribution des
    binaires et images réduite, maintenance limitée ; il faut soit une souscription,
    soit compiler et maintenir les images, soit basculer vers une alternative S3
    (Ceph RGW, SeaweedFS, Garage) ;
  - l'*object lock* en mode *compliance* est irréversible : une erreur de rétention ne
    peut pas être corrigée avant échéance ; l'anonymisation des données personnelles
    (Q-26) ne peut pas s'appliquer aux PDF verrouillés ;
  - Gotenberg (Chromium) consomme 0,5 à 1 Go par instance et sa sortie n'est pas
    PDF/A par défaut ; la conversion PDF/A passe par LibreOffice, à qualifier pour
    l'archivage 10 ans ;
  - cohérence base / stockage non transactionnelle : un objet peut être déposé sans
    que la transaction métier aboutisse (objets orphelins).
- Actions de suivi :
  - trancher avant la phase 7 la stratégie MinIO (souscription, images maintenues en
    interne ou alternative S3) et tester la suite d'intégration sur au moins une
    alternative ;
  - faire valider par le DPO / juriste l'articulation rétention WORM 10 ans et
    anonymisation (Q-26) : exclure les données personnelles non nécessaires des PDF ou
    pseudonymiser ;
  - qualifier la sortie PDF/A-2b et la police embarquée ;
  - tâche nocturne de nettoyage des objets orphelins (bucket `echanges`, dépôts sans
    métadonnées depuis 24 h) ;
  - test trimestriel de restauration incluant MinIO (ENF-SEC-09).

## Suivi

- 01/12/2026 : **D-16** (registre des décisions) : MinIO sous souscription commerciale en production, Ceph RGW comme alternative qualifiée ; suite d'intégration jouée sur les deux. Conflit *object lock* / anonymisation traité par Q-100 : l'anonymisation intervient à la plus tardive des dates (départ + 5 ans, fin de conservation de la dernière pièce citant l'agent), donc après l'échéance du verrou.
