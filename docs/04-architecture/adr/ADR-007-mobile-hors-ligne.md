# ADR-007 — Application mobile hors ligne : SQLite chiffrée, lots idempotents, serveur maître

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-MOB-01, EF-INV-02, EF-INV-03, EF-INV-04, EF-INV-07, ENF-ERG-03, ENF-SEC-05, ENF-MAT-01, ENF-ARC-06 |

## Contexte

Les inventoristes travaillent dans des sites sans réseau fiable. L'application doit
fonctionner **5 jours sans connexion** avec **50 000 biens et 5 000 photos par
terminal** (ENF-MOB-01, Q-13), scanner code 128 et QR (EF-INV-02, Q-14 ; RFID UHF en
L2), saisir un constat complet — présence, état, localisation réelle, photo, position
GPS (EF-INV-03) — en moins de 10 s par bien avec une réponse locale du scan < 300 ms
(ENF-ERG-03). Les données embarquées doivent être chiffrées au repos (ENF-SEC-05).
Les conflits de synchronisation sont arbitrés par le chef d'équipe (RG-INV-03) ; la
photographie théorique est figée à l'ouverture de la campagne (RG-INV-01).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — PWA (IndexedDB + Service Worker) | Pas de magasin d'applications ; même code que le web | Quotas de stockage et éviction (iOS notamment) incompatibles avec 5 000 photos et 5 jours ; accès caméra / lecteurs Bluetooth limité ; pas de chiffrement fiable au repos | Élevé (perte de données terrain) |
| B — Moteur de synchronisation tiers (PowerSync, ElectricSQL, WatermelonDB sync) | Synchronisation bidirectionnelle prête ; réactivité | Service supplémentaire à héberger ou dépendance SaaS (contraire à Q-15) ; modèle « réplication de tables » mal adapté à un serveur qui arbitre les conflits métier ; maturité variable | Modéré à élevé |
| C — Application React Native / Expo, base locale **SQLite chiffrée (SQLCipher, AES-256)**, paquet de zone descendant, constats montants par **lots idempotents**, **serveur maître** | Contrôle complet du protocole ; conflits traités comme des faits métier ; fonctionne sans aucun service tiers ; stockage limité seulement par le terminal | Protocole de synchronisation à développer et tester ; modules natifs (SQLCipher) imposant des *development builds* | Modéré |

## Décision

**Option C retenue** (D-07), conformément au §6.5 du dossier.

**Descendant — paquet de zone** :

- généré par un worker à l'affectation d'une zone à une équipe, à partir de la
  photographie théorique de la campagne (RG-INV-01) : biens attendus, locaux,
  référentiels utiles (états, catégories, motifs), sans montants inutiles ;
- découpé en blocs compressés (gzip) téléchargeables avec reprise ; somme de contrôle
  SHA-256 par bloc ; version du paquet ;
- importé dans la base SQLCipher locale (`expo-sqlite` avec SQLCipher ou
  `op-sqlite`), index sur `code_bien` et `code_etiquette` pour un scan < 300 ms.

**Montant — constats** :

- chaque constat porte un **UUID v7 généré sur le terminal**, l'horodatage du terminal
  et, à réception, l'**horodatage serveur** synchronisé NTP qui seul fait foi
  (ENF-ARC-06) ;
- file d'envoi persistante dans SQLite ; envoi par **lots de 500** sur
  `POST /api/v1/inventaire/campagnes/{id}/constats/lots` avec `Idempotency-Key` = UUID
  du lot ; le serveur répond constat par constat (`accepte`, `doublon`, `conflit`,
  `rejete` + motif) ; un lot rejoué renvoie la même réponse ;
- photos compressées à 1 600 px, JPEG 80 % (≈ 300 Ko, soit ≈ 1,5 Go pour 5 000), envoyées
  en arrière-plan après les constats, avec reprise, analyse antivirus côté API puis
  stockage MinIO (ADR-008).

**Conflits — le serveur fait foi** : même bien constaté dans deux zones, bien déplacé
par un mouvement validé entre-temps, étiquette en double → enregistrement d'un conflit
présenté au chef d'équipe (RG-INV-03) ; jamais d'écrasement silencieux. Le
rapprochement théorique / physique (EF-INV-04) est fait par le serveur.

**Sécurité du terminal** :

- clé SQLCipher de 256 bits aléatoire, stockée dans le Keychain iOS / Android Keystore
  (`expo-secure-store`), libérée après déverrouillage par **code PIN** (hors ligne) ou
  biométrie ; 5 échecs ⇒ effacement du paquet local (constats non synchronisés
  conservés chiffrés et signalés) ;
- jeton `offline_access` Keycloak (ADR-005) conservé dans le magasin sécurisé pour
  synchroniser au retour du réseau ;
- MDM recommandé (effacement à distance, verrouillage de l'appareil).

**Suivi d'avancement** (EF-INV-07) : chaque synchronisation partielle met à jour
l'avancement par zone et par équipe côté serveur.

Justification : l'option C est la seule qui tienne 5 jours / 50 000 biens / 5 000
photos (ENF-MOB-01) sans service tiers, avec chiffrement au repos (ENF-SEC-05) et des
conflits arbitrés métier (RG-INV-03).

## Conséquences

- Positives :
  - aucune perte de constat : file persistante, UUID client, lots idempotents ;
  - scan et saisie entièrement locaux (ENF-ERG-03 indépendant du réseau) ;
  - le protocole est extensible au RFID UHF en L2 (lecture en rafale = constats en lot).
- Négatives / dette acceptée :
  - **les photos sont des fichiers hors de SQLite** : SQLCipher ne les chiffre pas ;
    elles reposent sur le chiffrement du système (iOS Data Protection, chiffrement par
    fichier Android) et le MDM ; un chiffrement applicatif par fichier (AES-256-GCM)
    reste à évaluer face au coût CPU et batterie ;
  - capacité de stockage requise ≈ 2 Go libres par terminal (photos + base + paquet) :
    exigence matérielle à intégrer au cahier des charges des terminaux (ENF-MAT-01) ;
  - horloge du terminal non fiable : les dates de constat affichées sont celles du
    terminal, la valeur probante est l'horodatage serveur ;
  - un paquet de 50 000 biens doit être téléchargé avant le départ sur site (réseau du
    siège) : procédure opérationnelle à prévoir ;
  - protocole maison : charge de tests élevée (coupures réseau, rejeu, terminal tué
    en cours d'écriture).
- Actions de suivi :
  - test d'endurance ENF-MOB-01 sur le terminal cible le moins puissant (5 jours
    simulés, 50 000 biens, 5 000 photos) ;
  - tests de chaos de synchronisation (coupure au milieu d'un lot, double envoi, lot
    tronqué) automatisés côté API ;
  - définir la configuration minimale des terminaux (version Android / iOS, stockage,
    caméra autofocus) avec la DSI ;
  - décider du chiffrement applicatif des photos après mesure de performance ;
  - écrire la procédure « terminal perdu » (révocation Keycloak, effacement MDM,
    reprise des constats non synchronisés).
