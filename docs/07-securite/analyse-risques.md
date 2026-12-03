# Analyse de risques — SIGP (méthode EBIOS Risk Manager simplifiée)

| Champ | Valeur |
|-------|--------|
| Phase | 7 — Sécurité et conformité |
| Version / date | 1.0 — 30/11/2026 |
| Statut | Arrêtée par la MOE — **risques résiduels à accepter formellement par le comité de pilotage** (§7) |
| Entrées | CDC §6.1 (SEC-01 à 09) ; note de cadrage (ENF-SEC, ENF-ARC-05/06, ENF-EXP-04, ENF-DON-04) ; modèle du domaine ; dossier d'architecture (§3, §6, §8) ; `matrice-rbac.md` ; méthode SIGP partie 6 §7 |
| Méthode | EBIOS RM (ANSSI) en cinq ateliers, simplifiée : un seul cycle stratégique, scénarios opérationnels décrits en mode opératoire synthétique |

---

## 0. Échelles

**Gravité (G)** — appréciée sur la pire conséquence plausible pour l'entreprise pilote.

| Niveau | Libellé | Exemples |
|-------:|---------|----------|
| G1 | Mineure | Gêne ponctuelle, correction en quelques heures, aucune incidence comptable |
| G2 | Significative | Perte ou détournement isolé d'un bien, erreur corrigible avant clôture, fuite limitée |
| G3 | Grave | Détournements répétés, retard de clôture ou d'inventaire, fuite du registre ou de données personnelles, plainte ou contrôle ARTCI |
| G4 | Critique | Comptes annuels faux ou non certifiables, perte de la valeur probante de l'audit, arrêt prolongé, perte définitive de données |

**Vraisemblance (V)**

| Niveau | Libellé | Repère |
|-------:|---------|--------|
| V1 | Peu vraisemblable | Exige des moyens importants ou une collusion de plusieurs personnes contrôlées |
| V2 | Vraisemblable | Possible pour une source motivée disposant d'un accès ordinaire |
| V3 | Très vraisemblable | Mode opératoire connu, observé dans des organisations comparables |
| V4 | Quasi certain | Se produira sans mesure |

**Niveau de risque** = G × V : 1–3 **Faible** · 4–6 **Moyen** · 8–9 **Élevé** · 12–16 **Critique**.
Seuil d'acceptation proposé : Faible accepté d'office ; Moyen accepté formellement par le
comité de pilotage ; Élevé et Critique non acceptables en production.

---

## 1. Atelier 1 — Socle de sécurité et valeurs métier

### 1.1 Valeurs métier

| ID | Valeur métier | Critères de sécurité prioritaires | Biens supports |
|----|---------------|-----------------------------------|----------------|
| VM-01 | Registre des biens et de leur situation (statut, détenteur, localisation, historique) | Intégrité, traçabilité, disponibilité | API, PostgreSQL, application web, portail |
| VM-02 | Valorisation et comptabilité des immobilisations (plans, dotations, écritures, clôtures, exports ERP) | Intégrité, traçabilité | API, workers, PostgreSQL, fichiers d'export, interface ERP |
| VM-03 | Preuve : piste d'audit, PV et bordereaux signés, numérotation sans trou, QR d'authenticité | Intégrité, non-répudiation, conservation 10 ans | Table `journal_audit`, MinIO, Gotenberg, sauvegardes |
| VM-04 | Campagnes d'inventaire (photographie théorique, constats terrain, rapprochement) | Intégrité, disponibilité hors ligne | Application mobile, SQLite chiffrée, synchronisation |
| VM-05 | Données personnelles (agents, utilisateurs, géolocalisation, photos, signatures, journaux) | Confidentialité, conformité (loi 2013-450) | PostgreSQL, MinIO, Keycloak, journaux, terminaux |
| VM-06 | Habilitations et paramétrage (profils, attributions, circuits, seuils, schéma comptable) | Intégrité | Keycloak, module `identite`, `workflow` |
| VM-07 | Continuité de service (inventaire, clôture, mouvements courants) | Disponibilité (≥ 99,5 %, RPO ≤ 24 h, RTO ≤ 4 h) | Kubernetes, PostgreSQL, Redis, réseau, IdP |
| VM-08 | Pièces justificatives et documents (factures, titres, contrats, photos) | Intégrité, confidentialité, conservation | MinIO, ClamAV, URL signées |

### 1.2 Événements redoutés

| ID | Événement redouté | VM | Gravité |
|----|-------------------|----|:------:|
| ER-01 | Un bien est détourné et sa disparition est masquée dans le registre | VM-01, VM-03 | G4 |
| ER-02 | Les valeurs comptables ou les états financiers sont faux (volontairement ou non) | VM-02 | G4 |
| ER-03 | Le registre (valeurs, localisations de biens de valeur) ou des données personnelles sont divulgués | VM-01, VM-05 | G3 |
| ER-04 | La piste d'audit est altérée ou perd sa valeur probante | VM-03 | G4 |
| ER-05 | Le service est indisponible au-delà du RTO, ou des données sont perdues au-delà du RPO | VM-07 | G3 (G4 en clôture ou inventaire) |
| ER-06 | Un utilisateur obtient des droits qu'il ne devrait pas avoir, ou contourne la séparation des tâches | VM-06 | G4 |
| ER-07 | Un traitement de données personnelles est non conforme (finalité, durée, transfert, formalité ARTCI) | VM-05 | G3 |
| ER-08 | Le résultat d'un inventaire est faussé | VM-04 | G3 |

### 1.3 Socle de sécurité (référentiels applicables)

| Référentiel | Application | Écarts connus |
|-------------|-------------|---------------|
| CDC §6.1 SEC-01 à SEC-09 | Exigences ENF-SEC-01 à 10 | Aucun ; SEC-03 « paramétrable » tranché par Q-09 (non désactivable) |
| OWASP ASVS 4.0.3 niveau 2 | `exigences-securite-asvs.md` | Rotation périodique des mots de passe (CDC RG-ADM-02) contraire à ASVS 2.1.10 : Q-103 |
| Loi ivoirienne n° 2013-450, ARTCI | `protection-donnees-personnelles.md` | Interprétations à confirmer par le DPO / juriste |
| SYSCOHADA révisé, conservation ≥ 10 ans | RG-DATA-01, ENF-DON-04 | — |

---

## 2. Atelier 2 — Sources de risque et objectifs visés

| ID | Source de risque | Objectif visé | Motivation / ressources | Retenue |
|----|------------------|---------------|-------------------------|:-------:|
| SR-01 | Agent ou détenteur indélicat | S'approprier un bien, dissimuler une perte, échapper à une imputation | Forte / faibles (compte détenteur) | Oui |
| SR-02 | Gestionnaire ou valideur fraudeur, seul ou en collusion | Détourner des biens en masquant leur sortie ; céder à prix minoré à un proche | Forte / accès métier légitime | Oui |
| SR-03 | Dirigeant ou financier sous pression | Améliorer ou lisser le résultat (durées, dépréciations, réouvertures) | Moyenne / droits élevés | Oui |
| SR-04 | Administrateur malveillant ou contraint (ASY, DBA, prestataire MOE) | Abuser de privilèges, effacer des traces, exfiltrer | Faible à moyenne / accès technique étendu | Oui |
| SR-05 | Cybercriminel opportuniste | Rançon (chiffrement + double extorsion), revente de données | Forte / outils industrialisés | Oui |
| SR-06 | Voleur ou trouveur d'un terminal mobile | Revendre le terminal, accès opportuniste | Moyenne / faibles | Oui |
| SR-07 | Attaquant ciblé (crime organisé visant véhicules, groupes électrogènes, informatique) | Localiser les biens de valeur | Moyenne / moyennes | Oui |
| SR-08 | Erreur humaine ou défaillance technique | — (non intentionnel) | — | Oui |

---

## 3. Atelier 3 — Écosystème et scénarios stratégiques

### 3.1 Parties prenantes de l'écosystème

| Partie prenante | Dépendance | Exposition (accès au SIGP) | Niveau de menace | Mesure d'écosystème |
|-----------------|-----------|----------------------------|:---:|---------------------|
| Annuaire AD / LDAP (DSI) | Forte (authentification) | Fédération Keycloak | Élevé | Compte de liaison LDAP en lecture seule, LDAPS ; comptes locaux de secours ; MFA portée par Keycloak, pas par l'AD |
| ERP / logiciel comptable | Forte (écritures) | Fichiers d'export, API d'accusé | Moyen | Compte `SVC_ERP` à portée unique, mTLS, rapprochement balance (US-059) |
| Hébergement sur site / cloud souverain (Q-15) | Forte | Infrastructure | Moyen | Convention de service, accès physique tracé, chiffrement au repos |
| Prestataire MOE (support, CI/CD, maintenance) | Forte | Code, pipelines, support de production | Élevé | Bastion, accès nominatif et approuvé, enregistrement des sessions (Q-108), images signées |
| Opérateur SMS / messagerie | Moyenne | Contenu des notifications | Moyen | Aucune donnée sensible dans les SMS / e-mails (lien vers l'application), OTP SMS en secours seulement |
| Éditeurs de dépendances (npm, images, Expo) | Forte | Code exécuté | Moyen | SCA, épinglage, SBOM, miroir interne |
| Gestionnaire de flotte mobile (MDM) | Moyenne | Terminaux d'inventaire | Moyen | Effacement à distance, politique de verrouillage |
| Outil BI | Faible | Vues de reporting | Faible | `SVC_BI` lecture seule, RLS, données personnelles minimisées |

### 3.2 Scénarios stratégiques

| ID | Source → chemin → événement redouté | ER | Gravité |
|----|-------------------------------------|----|:------:|
| SS-01 | SR-02 utilise ses droits métier (proposition de réforme, déclaration de perte, cession) pour sortir un bien qu'il a détourné | ER-01 | G4 |
| SS-02 | SR-03 modifie durées, dépréciations ou rouvre un exercice pour modifier le résultat ; ou SR-04 modifie des montants en base | ER-02 | G4 |
| SS-03 | SR-01 / SR-07 exfiltre le registre par les exports, l'API ou le BI | ER-03, ER-07 | G3 |
| SS-04 | SR-05 / SR-07 vole les identifiants d'un valideur (hameçonnage, OTP SMS détourné) pour valider des sorties | ER-06, ER-01 | G4 |
| SS-05 | SR-06 compromet un terminal d'inventaire hors ligne | ER-03, ER-08 | G3 |
| SS-06 | SR-05 déploie un rançongiciel via un poste d'administration, l'AD ou la chaîne CI/CD | ER-05, ER-03 | G4 |
| SS-07 | SR-04 abuse de ses privilèges d'administration (attribution, base de données, sauvegardes) | ER-06, ER-04, ER-03 | G4 |
| SS-08 | SR-01 / SR-02 exploite un défaut de contrôle d'accès objet (IDOR) | ER-03, ER-06 | G3 |
| SS-09 | SR-05 / SR-07 exploite une injection (SQL, XSS, modèle de document, CSV) | ER-03, ER-06 | G3 |
| SS-10 | SR-04 / SR-02 altère la piste d'audit pour couvrir une fraude | ER-04 | G4 |
| SS-11 | SR-08 / SR-05 rend le SIGP indisponible pendant l'inventaire ou la clôture | ER-05, ER-08 | G3 |
| SS-12 | SR-02 / SR-01 falsifie des constats d'inventaire | ER-08, ER-01 | G3 |
| SS-13 | SR-02 / SR-03 gonfle ou minore les valeurs à la reprise de l'existant | ER-02 | G3 |
| SS-14 | SR-05 compromet une dépendance logicielle ou une mise à jour mobile | ER-06, ER-03 | G4 |
| SS-15 | SR-01 / SR-02 produit un faux PV ou une fausse attestation de non-détention | ER-01 | G2 |
| SS-16 | SR-04 (prestataire) accède à la production depuis l'étranger ou extrait des données | ER-07, ER-03 | G3 |
| SS-17 | SR-08 perd des données (erreur, corruption) sans restauration possible | ER-05 | G4 |
| SS-18 | SR-02 contourne la séparation des tâches (compte partagé, second compte, délégation) | ER-06, ER-01 | G3 |

---

## 4. Atelier 4 — Scénarios opérationnels

Pour chaque scénario : mode opératoire, risque **brut** (sans les mesures de la phase 7),
mesures retenues (références du §5) et risque **résiduel**.

### SO-01 — Détournement d'un bien masqué par une sortie frauduleuse (SS-01)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | 1. Un gestionnaire emporte un bien en bon état. 2. Il le propose à la réforme (« hors d'usage ») ou déclare une perte. 3. Un membre de commission complaisant émet un avis « réformer » ; ou la cession est enregistrée à un prix symbolique au profit d'un proche. 4. La sortie est validée ; le bien disparaît du registre et de l'inventaire suivant |
| Risque brut | V3 × G4 = **12 Critique** |
| Mesures | M-01, M-03 (R-SOD-05 : proposant ≠ avis ≠ approbateur ≠ exécutant ≠ valideur), M-05, M-06 (approbation DIR au-delà du seuil), M-07, M-10 (contrôle physique avant réforme, inventaire contradictoire et inopiné), M-11 (alertes : réforme d'un bien de moins de N ans ou à forte VNC, cession < x % de la VNC, pertes répétées d'un même détenteur, même proposant récurrent), M-29 (PV numérotés avec QR), photos obligatoires de l'état du bien au dossier de réforme |
| Risque résiduel | V2 × G3 = **6 Moyen** — une collusion de 3 personnes (proposant, commission, approbateur) reste possible ; elle est rendue détectable a posteriori |

### SO-02 — Altération des valeurs comptables (SS-02)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | a) Allongement des durées d'utilité ou reprise de dépréciation non justifiée pour réduire les dotations ; b) réouverture d'un exercice clôturé pour corriger a posteriori ; c) modification directe en base d'une valeur d'origine ou d'une ligne comptabilisée ; d) modification du schéma comptable pour dévier une écriture |
| Risque brut | V3 × G4 = **12 Critique** |
| Mesures | M-03 (saisie CPT/DPA, validation DAF, R-SOD-04), M-34 (périodes verrouillées, lignes comptabilisées en insertion seule, plans versionnés, réouverture à quatre yeux : DAF si demandée par le CPT, DIRECTION si demandée par le DAF), M-08 / M-09 (audit chaîné, vérification quotidienne), M-27 (aucune écriture manuelle en base de production), M-35 (rapprochement avec la balance ERP), M-11 (alertes : révision de durée en masse, réouverture, modification du schéma comptable), M-05 (MFA + step-up sur validation de dotation et clôture) |
| Risque résiduel | V1 × G4 = **4 Moyen** — un DAF et une DIRECTION de concert peuvent rouvrir un exercice ; l'opération est tracée et visible du commissaire aux comptes |

### SO-03 — Fuite du registre ou de données personnelles par export (SS-03)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Un utilisateur exporte la liste complète des biens avec valeurs, localisations GPS et détenteurs (ou des états E08), puis la transmet à un tiers ; variante : extraction automatisée par l'API (pagination massive) ou par le BI |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-02 (périmètre appliqué aux exports, états, BI), M-13 (valorisation et exports soumis à permission, step-up au-delà de 10 000 lignes, filigrane nominatif, journalisation, purge des fichiers après 7 jours), M-14 (limitation de débit et anti-aspiration), M-31 (minimisation : pas de téléphone ni e-mail dans les exports de biens, GPS des biens arrondi au site hors rôles patrimoine), M-20 (alerte sur volume d'export anormal), E-04 (ASY sans export) |
| Risque résiduel | V2 × G2 = **4 Moyen** — un utilisateur légitime peut toujours copier ce qu'il voit ; la fuite est attribuable |

### SO-04 — Usurpation d'un compte valideur (SS-04)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Hameçonnage des identifiants AD d'un DPA ou d'un DAF ; contournement du second facteur par détournement de carte SIM (OTP SMS), par fatigue d'approbation, ou par vol de jeton de session ; puis validation de sorties ou de dotations |
| Risque brut | V3 × G4 = **12 Critique** |
| Mesures | M-05 (TOTP obligatoire ; OTP SMS **interdit** pour ASY, AFO, DPA, DAF, DIR et seulement en secours pour les autres, Q-45 ; step-up sur actions S2), M-38 (jetons de 10 min, BFF, cookies `HttpOnly` `SameSite=Strict`, révocation immédiate), M-39 (verrouillage, détection de bourrage d'identifiants), M-32 (sensibilisation), M-11 (alertes : connexion depuis une nouvelle adresse ou hors heures suivie d'une validation, réinitialisation de MFA), M-03 (l'usurpateur ne peut pas à la fois créer et valider) |
| Risque résiduel | V2 × G3 = **6 Moyen** |

### SO-05 — Compromission d'un terminal mobile hors ligne (SS-05)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Vol d'un smartphone pendant une campagne de 5 jours ; tentative d'extraction de la base locale (jusqu'à 50 000 biens) ; ou ajout de constats forgés puis synchronisation |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-15 (SQLCipher AES-256, clé dans le Keystore / Keychain, PIN avec verrouillage après 5 échecs sans perte des constats (Q-75), validité hors ligne de 7 jours, expiration du paquet, MDM et effacement à distance, révocation du terminal côté serveur, pas de valorisation ni de contact dans le paquet), M-16 (constats liés au terminal enregistré et à l'utilisateur, zone et campagne contrôlées, rejet des lots d'un terminal révoqué), M-31 |
| Risque résiduel | V2 × G1 = **2 Faible** |

### SO-06 — Rançongiciel (SS-06)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Compromission d'un poste d'administration (hameçonnage), élévation dans l'AD, propagation vers les nœuds Kubernetes, PostgreSQL et MinIO, chiffrement des volumes et des sauvegardes en ligne, exfiltration préalable pour double extorsion |
| Risque brut | V3 × G4 = **12 Critique** |
| Mesures | M-17 (sauvegardes chiffrées 3-2-1 dont une copie **immuable** ou hors ligne, test de restauration trimestriel), M-18 (segmentation, postes d'administration dédiés, bastion, aucun accès sortant non listé), M-19 (correctifs, EDR), M-24 (secrets hors des postes), M-26 (comptes d'administration distincts, non membres des groupes AD métier), M-20 (détection), M-36 (haute disponibilité), M-33 (plan de réponse, PRA) |
| Risque résiduel | V2 × G3 = **6 Moyen** — perte limitée au RPO (≤ 15 min visé), indisponibilité de l'ordre du RTO (4 h) |

### SO-07 — Administrateur malveillant (SS-07)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | a) L'ASY s'attribue un profil métier ou crée un compte fantôme valideur ; b) un DBA modifie des données ou des journaux directement en base ; c) un administrateur restaure une ancienne sauvegarde pour effacer des opérations ; d) exfiltration par la console MinIO |
| Risque brut | V2 × G4 = **8 Élevé** |
| Mesures | M-04 (cumul interdit, approbation par un tiers, pas d'action sur son propre compte, compte de secours scellé), M-26 (accès d'administration nominatifs, juste-à-temps, approuvés, enregistrés), M-27 (rôle applicatif sans `UPDATE`/`DELETE` sur l'audit ; propriétaire du schéma distinct ; écriture en production uniquement par migration Flyway revue), M-08 (ancrage externe de l'empreinte de chaîne), M-09, M-12, M-20 (journaux du bastion et de Kubernetes envoyés hors de portée des administrateurs) |
| Risque résiduel | V1 × G4 = **4 Moyen** — un superutilisateur PostgreSQL garde la capacité technique d'agir ; ses actions sont détectées (rupture de chaîne, écart d'ancrage) |

### SO-08 — Contournement du contrôle d'accès objet (IDOR) (SS-08)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Appel direct `GET /biens/{id}` d'une autre entité, `POST /pieces-mouvement/{id}/validation` sur une pièce hors périmètre, devinette d'URL de document, injection d'un champ `entiteId` dans un corps de requête (affectation de masse), changement de l'entité de travail transmise |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-01, M-02 (RLS), M-21 (liste blanche des champs, DTO stricts), M-41 (tests paramétrés route × rôle × hors périmètre en CI, bloquants), M-40 (URL de document signées 5 min, clés UUID), M-22, M-23 (test d'intrusion) |
| Risque résiduel | V1 × G3 = **3 Faible** |

### SO-09 — Injection (SS-09)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | a) SQL via tri ou filtre dynamique, ou via les attributs `JSONB` ; b) XSS stocké dans un libellé, un attribut dynamique ou un nom de fichier ; c) injection de modèle ou SSRF dans les modèles HTML de documents rendus par Gotenberg (US-093) ; d) formule dans une cellule d'export Excel/CSV ou d'import ; e) injection LDAP dans la recherche de comptes |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-21 (schémas OpenAPI, requêtes paramétrées, liste blanche des colonnes de tri, encodage de sortie, CSP stricte, modèles de documents sans script ni ressource externe, Gotenberg sans accès réseau, neutralisation des formules), M-22 (SAST, DAST), M-23, M-40 |
| Risque résiduel | V1 × G3 = **3 Faible** |

### SO-10 — Altération de la piste d'audit (SS-10)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Suppression ou modification d'entrées ; réécriture complète de la chaîne d'une partition par un administrateur de base ; suppression d'une partition annuelle |
| Risque brut | V2 × G4 = **8 Élevé** |
| Mesures | M-08 (insertion seule, chaînage SHA-256, **ancrage quotidien** de la dernière empreinte hors de la base : journal externe en écriture seule et message signé envoyé à l'auditeur), M-09 (vérification quotidienne automatique + à la demande, alerte), M-27, M-17 (sauvegardes immuables permettant la comparaison) |
| Risque résiduel | V1 × G3 = **3 Faible** |

### SO-11 — Indisponibilité pendant l'inventaire ou la clôture (SS-11)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Coupure réseau d'un site, panne du serveur, indisponibilité de Keycloak ou de l'AD empêchant la connexion, saturation de la synchronisation en fin de campagne |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-28 (7 jours hors ligne, Q-75, déverrouillage par PIN sans IdP, terminaux de rechange, export chiffré de secours des constats), M-36 (répliques, réplica synchrone, Keycloak ×2), M-14 (files de synchronisation lissées), M-20, M-17, maintenance planifiée hors campagnes et clôtures (ENF-DISP-01) |
| Risque résiduel | V2 × G1 = **2 Faible** |

### SO-12 — Falsification d'un inventaire (SS-12)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Constats « présent » saisis sans scan physique, constats hors zone, horodatage antidaté, rejeu d'un lot, arbitrage complaisant d'un conflit, géolocalisation simulée |
| Risque brut | V2 × G3 = **6 Moyen** |
| Mesures | M-16 (scan obligatoire pour « présent » sauf saisie manuelle motivée et signalée, zone et fenêtre de campagne vérifiées, UUID et idempotence, détection de rejeu), M-10 (double comptage, contrôle inopiné par échantillon), R-SOD-06, M-11 (taux de saisies manuelles anormal) |
| Risque résiduel | V1 × G2 = **2 Faible** |

### SO-13 — Fraude ou erreur à la reprise de l'existant (SS-13)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Import de biens fantômes ou de cumuls d'amortissement minorés pour masquer des écarts historiques |
| Risque brut | V2 × G3 = **6 Moyen** |
| Mesures | M-30 (chargement à blanc, rapport de rejets, rapprochement des totaux par compte validé par la DAF, autorisation du DPA, R-SOD-07), M-10 (inventaire initial certifié, ENF-DON-03), M-35 |
| Risque résiduel | V1 × G2 = **2 Faible** |

### SO-14 — Compromission de la chaîne d'approvisionnement logicielle (SS-14)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Paquet npm malveillant, image de base altérée, mise à jour à distance (OTA) de l'application mobile détournée, secret de CI volé |
| Risque brut | V2 × G4 = **8 Élevé** |
| Mesures | M-22 (SCA, épinglage, `npm ci` sur fichier de verrouillage, miroir interne, SBOM, images signées et vérifiées à l'admission), M-42 (mises à jour mobiles signées ; OTA désactivée ou à signature de code), M-24 (secrets de CI à courte durée), M-18 |
| Risque résiduel | V1 × G4 = **4 Moyen** |

### SO-15 — Contrefaçon de PV ou d'attestation (SS-15)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Présentation d'une attestation de non-détention ou d'un PV de restitution falsifiés à la RH pour obtenir un quitus |
| Risque brut | V2 × G2 = **4 Moyen** |
| Mesures | M-29 (QR d'authenticité avec jeton aléatoire, page de vérification publique sans donnée personnelle hors nom et numéro, empreinte du document), M-07 (numérotation sans trou) |
| Risque résiduel | V1 × G2 = **2 Faible** |

### SO-16 — Accès prestataire et transfert hors du pays (SS-16)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Support de production réalisé à distance depuis l'étranger avec copie de la base pour reproduire un défaut |
| Risque brut | V2 × G3 = **6 Moyen** |
| Mesures | M-26 (bastion en Côte d'Ivoire, accès approuvé par ticket, enregistré, sans extraction), M-31 (jeux de données pseudonymisés pour le diagnostic), M-33, clauses contractuelles (Q-108) |
| Risque résiduel | V1 × G3 = **3 Faible** |

### SO-17 — Perte de données sans restauration possible (SS-17)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Suppression accidentelle, migration erronée, corruption de volume, sauvegarde inexploitable découverte le jour de l'incident |
| Risque brut | V2 × G4 = **8 Élevé** |
| Mesures | M-17 (pgBackRest complet hebdomadaire, incrémental quotidien, WAL continu, réplication MinIO, test de restauration trimestriel documenté), M-36, M-27 (migrations expand / contract revues, jamais de correction manuelle) |
| Risque résiduel | V1 × G3 = **3 Faible** |

### SO-18 — Contournement de la séparation des tâches (SS-18)

| Élément | Contenu |
|---------|---------|
| Mode opératoire | Compte partagé entre deux personnes, second compte pour un même agent, délégation à un complice, circuit modifié pour retirer une étape |
| Risque brut | V3 × G3 = **9 Élevé** |
| Mesures | M-03 (contrôle sur la **personne** : un compte = un agent, unicité vérifiée ; R-SOD-01 à 10), M-04, M-06 (circuits validés, invariant ≥ 1 valideur ≠ initiateur), M-12, M-11 (refus `SEPARATION_DES_TACHES` répétés, délégations croisées), M-26 (aucun compte partagé) |
| Risque résiduel | V1 × G3 = **3 Faible** |

---

## 5. Atelier 5 — Mesures de traitement

Type : **P** préventive, **D** détective, **C** corrective.

| ID | Mesure | Type | Rattachement | Scénarios |
|----|--------|:----:|--------------|-----------|
| M-01 | Autorisation côté serveur par cas d'usage : permission × périmètre × seuil (148 permissions) | P | ENF-SEC-02, `matrice-rbac.md` §3, ASVS V4.1 | SO-01, 08 |
| M-02 | Filtrage du périmètre dans les requêtes, exports, états, BI + RLS PostgreSQL par entité | P | RG-T01, D-11, ENF-ARC-05, ASVS 4.2.1 | SO-03, 08 |
| M-03 | Séparation des tâches non désactivable (domaine + contrainte en base), au niveau de la personne | P | RG-DRT-01, Q-09, R-SOD-01 à 10 | SO-01, 02, 04, 18 |
| M-04 | Incompatibilités de rôles, approbation des profils sensibles, pas d'action sur son propre compte, compte de secours scellé | P | Q-23, Q-46, `matrice-rbac.md` §6 | SO-07, 18 |
| M-05 | MFA TOTP pour les rôles sensibles ; step-up < 5 min pour les actions S2 ; OTP SMS en secours seulement | P | ENF-SEC-01, Q-45, ASVS 2.7, 2.8, 3.7.1 | SO-01, 02, 04 |
| M-06 | Circuits paramétrables sous invariants ; validation des changements de circuit et de seuil | P | EF-WKF-01, Q-32, Q-109 | SO-01, 18 |
| M-07 | Pièces validées verrouillées, contre-pièce, numérotation sans trou | P / D | RG-T04, RG-T07 | SO-01, 15 |
| M-08 | Piste d'audit en insertion seule, chaînée SHA-256, horodatage NTP, ancrage quotidien externe | P / D | ENF-SEC-04, RG-DATA-01, ENF-ARC-06 | SO-02, 07, 10 |
| M-09 | Vérification d'intégrité quotidienne automatique et alerte | D | US-006 | SO-02, 07, 10 |
| M-10 | Inventaires contradictoires, inopinés, double comptage, contrôle physique avant réforme | D | EF-INV-01, RG-INV-04 | SO-01, 12, 13 |
| M-11 | Règles d'alerte métier anti-fraude (tableau de bord du DPA et de l'auditeur) | D | ASVS 11.1.7, 11.1.8 | SO-01 à 04, 12, 18 |
| M-12 | Revue trimestrielle des habilitations, suspension automatique au départ | D / P | ENF-SEC-02, US-017, US-002 | SO-07, 18 |
| M-13 | Maîtrise des exports : permission dédiée, step-up, filigrane, journalisation, purge | P / D | EF-PIL-03, ASVS 8.1.4 | SO-03 |
| M-14 | Limitation de débit et anti-automatisation (ingress + Redis) | P | ENF-API-01, ASVS 11.1.4 | SO-03, 11 |
| M-15 | Sécurité du terminal mobile : SQLCipher AES-256, Keystore / Keychain, PIN, effacement, MDM, révocation, paquet minimisé et expirant | P / C | D-07, ENF-MOB-01, ENF-SEC-05 | SO-05, 11 |
| M-16 | Synchronisation contrôlée : terminal enregistré, zone et fenêtre vérifiées, idempotence, anti-rejeu | P / D | ADR-007, RG-INV-03 | SO-05, 12 |
| M-17 | Sauvegardes chiffrées 3-2-1 dont copie immuable ou hors ligne, tests de restauration trimestriels, PRA | C | ENF-SEC-09, ENF-PRA-01 | SO-06, 10, 11, 17 |
| M-18 | Durcissement et segmentation : NetworkPolicies par défaut refusées, Pod Security « restricted », bastion, postes d'administration dédiés, sortie Internet sur liste blanche | P | ENF-ARC-04, ASVS 1.14 | SO-06, 14 |
| M-19 | Gestion des correctifs mensuelle, EDR sur postes et serveurs, ClamAV pour les fichiers | P / D | ENF-SEC-06 | SO-06 |
| M-20 | Supervision de sécurité centralisée (journaux applicatifs, Keycloak, bastion, Kubernetes) avec règles d'alerte | D | ENF-EXP-02, ASVS 7.1 | SO-03, 06, 07, 11 |
| M-21 | Validation par schéma, requêtes paramétrées, encodage de sortie, CSP, modèles de documents isolés, neutralisation des formules | P | ENF-SEC-06, ASVS V5 | SO-08, 09 |
| M-22 | SAST, SCA, DAST, détection de secrets, SBOM, images signées, revue de code obligatoire | P / D | ENF-SEC-06, ASVS 14.2 | SO-08, 09, 14 |
| M-23 | Test d'intrusion par un tiers avant production, puis annuel | D | ENF-SEC-06 | SO-08, 09 |
| M-24 | Coffre de secrets (Q-104), rotation, aucun secret dans le dépôt ni sur les postes | P | ASVS 2.10.4, 6.4.1 | SO-06, 14 |
| M-25 | Chiffrement : TLS 1.3 en externe, TLS interne vérifié, AES-256 au repos (volumes, objets, sauvegardes) | P | ENF-SEC-05, ASVS V6, V9 | SO-03, 06 |
| M-26 | Accès d'administration nominatifs, juste-à-temps, approuvés, enregistrés ; aucun compte partagé | P / D | ENF-SEC-04, Q-108 | SO-06, 07, 16, 18 |
| M-27 | Aucune écriture manuelle en base de production ; rôles PostgreSQL séparés (propriétaire, application, lecture, BI) | P | RG-DATA-01, D-03 | SO-02, 07, 10, 17 |
| M-28 | Continuité de l'inventaire : hors ligne 7 jours (Q-75, couvre 5 jours de collecte), PIN local, terminaux de rechange, export de secours chiffré | C | ENF-MOB-01 | SO-11 |
| M-29 | PDF numérotés avec QR d'authenticité et empreinte vérifiable | D | EF-WKF-04 | SO-01, 15 |
| M-30 | Contrôles de reprise : à blanc, rejets, rapprochement des totaux, double autorisation | P / D | ENF-DON-02, US-031 | SO-13 |
| M-31 | Minimisation, purge et anonymisation automatisées, pseudonymisation hors production | P | ENF-SEC-07, Q-26 | SO-03, 05, 16 |
| M-32 | Sensibilisation par profil (hameçonnage, perte de terminal, signalement) et charte d'utilisation | P | ENF-SEC-01 | SO-04, 06 |
| M-33 | Procédure de gestion des incidents de sécurité et des violations de données | C | ENF-SEC-07 | SO-06, 16 |
| M-34 | Clôtures et verrous comptables : périodes, insertion seule, versions de plans, réouverture à quatre yeux | P / D | RG-T06, RG-DATA-01, Q-101 | SO-02 |
| M-35 | Rapprochement avec l'ERP (accusés, balance) | D | EF-CPT-09, US-059 | SO-02, 13 |
| M-36 | Haute disponibilité (API ≥ 2, PostgreSQL primaire + réplica synchrone, Keycloak ×2, Redis Sentinel, MinIO distribué) | P / C | ENF-DISP-01 | SO-06, 11, 17 |
| M-37 | Comptes de service à portée minimale, mTLS, secrets courts et rotatifs | P | ASVS 2.10, 9.2.3 | SO-07 |
| M-38 | Sessions : jetons 10 min, rafraîchissement rotatif, BFF, cookies sécurisés, inactivité 30 min, révocation immédiate | P | ASVS V3 | SO-04 |
| M-39 | Verrouillage après 5 échecs, détection de bourrage d'identifiants, alerte | P / D | ENF-SEC-10, RG-ADM-02 | SO-04 |
| M-40 | Téléversements sûrs : liste blanche par signature, 20 Mo, antivirus, ré-encodage des images, stockage hors racine, URL signées 5 min | P | ENF-PI-01, ASVS V12 | SO-08, 09 |
| M-41 | Tests d'accès paramétrés route × rôle × situation en CI (bloquants) | D | ASVS 4.1.1, 4.2.1 | SO-08 |
| M-42 | Mises à jour mobiles signées (magasins, MDM) ; mise à jour à distance désactivée ou à signature de code | P | ASVS 10.3.1, 10.3.2 | SO-14 |

---

## 6. Synthèse — cartographie avant / après

| Scénario | Brut (V × G) | Niveau brut | Résiduel (V × G) | Niveau résiduel |
|----------|:-----------:|-------------|:---------------:|-----------------|
| SO-01 Sortie frauduleuse | 3 × 4 | Critique | 2 × 3 | **Moyen** |
| SO-02 Valeurs comptables | 3 × 4 | Critique | 1 × 4 | **Moyen** |
| SO-03 Fuite par export | 3 × 3 | Élevé | 2 × 2 | **Moyen** |
| SO-04 Usurpation valideur | 3 × 4 | Critique | 2 × 3 | **Moyen** |
| SO-05 Terminal mobile | 3 × 3 | Élevé | 2 × 1 | Faible |
| SO-06 Rançongiciel | 3 × 4 | Critique | 2 × 3 | **Moyen** |
| SO-07 Administrateur malveillant | 2 × 4 | Élevé | 1 × 4 | **Moyen** |
| SO-08 IDOR | 3 × 3 | Élevé | 1 × 3 | Faible |
| SO-09 Injection | 3 × 3 | Élevé | 1 × 3 | Faible |
| SO-10 Altération de l'audit | 2 × 4 | Élevé | 1 × 3 | Faible |
| SO-11 Indisponibilité inventaire | 3 × 3 | Élevé | 2 × 1 | Faible |
| SO-12 Inventaire falsifié | 2 × 3 | Moyen | 1 × 2 | Faible |
| SO-13 Reprise | 2 × 3 | Moyen | 1 × 2 | Faible |
| SO-14 Chaîne d'approvisionnement | 2 × 4 | Élevé | 1 × 4 | **Moyen** |
| SO-15 Contrefaçon de documents | 2 × 2 | Moyen | 1 × 2 | Faible |
| SO-16 Prestataire / transfert | 2 × 3 | Moyen | 1 × 3 | Faible |
| SO-17 Perte de données | 2 × 4 | Élevé | 1 × 3 | Faible |
| SO-18 Contournement SoD | 3 × 3 | Élevé | 1 × 3 | Faible |

Avant mesures : 4 critiques, 10 élevés, 4 moyens. Après mesures : **aucun risque élevé ou
critique** ; 7 moyens et 11 faibles.

---

## 7. Risques résiduels à accepter formellement (comité de pilotage)

| Scénario | Risque résiduel | Ce qui reste | Suivi proposé |
|----------|-----------------|--------------|---------------|
| SO-01 | Moyen | Collusion de 3 personnes sur une réforme | Indicateurs M-11 revus mensuellement par l'auditeur ; contrôle physique par échantillon des biens réformés |
| SO-02 | Moyen | Réouverture concertée DAF + DIRECTION | Liste des réouvertures transmise au commissaire aux comptes |
| SO-03 | Moyen | Copie par un utilisateur légitime | Filigrane, traçage, charte |
| SO-04 | Moyen | Hameçonnage avancé du second facteur | Évaluer des clés FIDO2 / WebAuthn (prises en charge par Keycloak) pour DPA, DAF, ASY en L2 |
| SO-06 | Moyen | Indisponibilité ≈ RTO | Exercice de PRA annuel |
| SO-07 | Moyen | Capacité technique du superutilisateur PostgreSQL | Ancrage externe de l'audit ; double détention des secrets de superutilisateur (DSI + RSSI) |
| SO-14 | Moyen | Dépendance compromise non détectée | Veille, mise à jour mensuelle contrôlée |

---

## 8. Suivi

- Revue de l'analyse : à chaque lot, après le test d'intrusion, et à tout incident de
  sécurité significatif.
- Les mesures sont reportées dans `exigences-securite-asvs.md` (mise en œuvre et
  vérification) ; leur réalisation fait partie de la Definition of Done (méthode, phase 8).
