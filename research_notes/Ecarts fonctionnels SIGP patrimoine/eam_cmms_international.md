# EAM/CMMS internationaux vs patrimoine comptable

## Que couvrent typiquement IBM Maximo, SAP EAM/S4 Asset Management, Infor EAM, UpKeep, MaintainX et Fiix ?

### Takeaway

Les plateformes « enterprise » (Maximo, SAP S/4 Asset Management, Infor/HxGN EAM) couvrent le cycle de vie opérationnel complet (hiérarchie technique, OT/bon de travail, PM, stocks MRO, mobile, APM/IoT optionnels), tandis que les CMMS mid-market cloud (UpKeep, MaintainX, Fiix) concentrent d’abord OT/PM/pièces/mobile et réservent IoT, ERP profond et gouvernance multi-sites aux plans Enterprise.

### Cited Findings

- **IBM Maximo Application Suite** positionne un EAM unifié : gestion des OT (création, priorisation, planification, workflows), mobile terrain (online/offline, photos, barcode/RFID), stocks pièces MRO multi-magasins avec points de commande liés aux OT, tableaux de bord/KPI, et modules APM (Monitor, Health, Predict, Visual Inspection) pour IoT, santé d’actifs et maintenance prédictive. — [IBM Maximo EAM](https://www.ibm.com/products/maximo/asset-management); [IBM Maximo Manage overview](https://www.ibm.com/docs/en/maximo-manage/cd?topic=overview); [brochure MAS](https://www.ibm.com/downloads/documents/us-en/10a99803c7afdab9)
- **Maximo Manage** décrit explicitement : efficacité des actifs (disponibilité, durée de vie), organisation du travail planifié/non planifié, inventaire multi-magasins, ordonnancement graphique, reporting/KPI, capture mobile, intégration aux applications d’entreprise. — [IBM Docs – Maximo Manage](https://www.ibm.com/docs/en/maximo-manage/cd?topic=overview)
- **SAP Cloud ERP / S/4HANA Asset Management** couvre : master data d’objets techniques (emplacements fonctionnels + équipements en hiérarchie), points de mesure/compteurs et documents de mesure, plans de maintenance préventive/prédictive, screening des demandes selon criticité/sécurité/conformité, OT réactive, planification/ordonnancement/dispatch, exécution (y compris offline mobile), analyse coûts prévus vs réels. — [SAP Asset Management features](https://www.sap.com/products/erp/s4hana/features/asset-management.html)
- La doc fonctionnelle SAP S/4HANA détaille aussi : BOM de maintenance, listes de tâches réutilisables, stratégies de cycles complexes, plans de maintenance récurrents. — [SAP S/4HANA 2025 Feature Scope Description](https://help.sap.com/doc/e2048712f0ab45e791e6d15ba5e20c68/2025/en-US/FSD_OP2025_latest.pdf)
- **Infor EAM (désormais HxGN EAM)** : modules cœur Asset management (structure, historique, garanties, actifs linéaires, KPI), Work management (OT standard/récurrent/PM, permis, checklists, équipes, routes, multi-actifs, patterns/campagnes), Inspection management ; add-ons Calibration, GIS, Fleet, Alert Management. Les PM HxGN supportent calendrier, compteurs, fenêtres de génération, nesting major/minor. — [brochure Infor EAM](https://www.bwdesigngroup.com/docs/default-source/default-document-library/infor_eam_overview_core_and_add-on_modules_brochure_english.pdf?sfvrsn=aaacd71c_2); [HxGN PM schedules](https://docs.hexagonppm.com/r/en-US/HxGN-EAM-Help/1260351); [HxGN PM work orders](https://docs.hexagonppm.com/r/en-US/HxGN-EAM-Help/1260349)
- **Fiix (Rockwell)** : dès le Free — OT/demandes, PM (25 actives), hiérarchie d’actifs, downtime, mobile, inventaire pièces ; Basic — PM illimitées, rapports, scheduling ressources, inspections pass/fail ; Professional — multi-sites, nested PM, OT multi-actifs, purchasing/RFQ, cycle counts, analytics/AI Foresight ; Enterprise — failure codes, workflows custom, triggers conditionnels, Integration Hub/API/SSO (souvent add-on). — [Fiix pricing](https://fiixsoftware.com/cmms/pricing/)
- **UpKeep** : Essential — OT illimités ; Premium — PM, checklists, pièces/inventaire avec coûts, temps/main-d’œuvre, analytics 30 j ; Professional — offline mobile, portail requêtes, lifecycle, signatures ; Enterprise — multi-sites, automation, downtime/fiabilité, PO, API/intégrations, SSO, dashboards custom ; modules Edge (capteurs), Fleet, Safety. — [UpKeep pricing](https://upkeep.com/pricing/)
- **MaintainX** : Basic/Essential — OT, procédures, PM répétitifs ; Premium — PM au compteur, pièces, PO, temps/coûts, API REST ; Enterprise — Asset Health/Intelligence, escalades, IoT/OT connectors, ERP integrations, multi-sites, SSO, SLA uptime 99,9 % ; Monitors Enterprise : statut machine, fault codes → OT, anomalies température/courant. — [MaintainX pricing](https://www.getmaintainx.com/pricing); [MaintainX CMMS use cases](https://www.getmaintainx.com/use-cases/cmms-software); [About Monitors](https://help.getmaintainx.com/about-monitors); [OT Data Connectors](https://help.getmaintainx.com/ot-data-connectors/about)
- Gartner (Market Guide EAM, juil. 2024, abstract public) : le marché EAM évolue vers intégration APM, jumeaux numériques, données OT/IoT, architectures produit renouvelées, et rôle accru des intégrateurs pour IoT + ERP. — [Gartner Market Guide for EAM Software](https://www.gartner.com/en/documents/5613291)
- Synthèses secondaires (non Gartner officiel) placent souvent Maximo, SAP EAM et Infor parmi les leaders/visionnaires historiques du Magic Quadrant EAM ; traiter ces classements comme **secondaires** faute d’accès au rapport payant. — [SPIE Rodias – SAP alternatives](https://www.spie-rodias.de/en/eam-excellence-en/sap-and-its-alternatives-assessment-from-a-maintenance-perspective/); [AstroidIT MQ summary](https://astroidit.com/gartners-eam-magic-quadrant-top-performers-revealed/)

### Inferences

- Pour un cadrage SIGP, distinguer clairement **couche CMMS opérationnelle** (OT/PM/pièces/mobile) et **couche APM/IoT** (Maximo Predict/Monitor, MaintainX Asset Intelligence, Fiix condition triggers, UpKeep Edge) : la seconde n’est pas le socle minimal.
- Les suites enterprise ajoutent surtout profondeur (BOM, stratégies PM, GIS, calibration, multi-org) et coût/complexité d’implémentation ; les CMMS cloud couvrent déjà 70–80 % des écarts fonctionnels vs un registre comptable pour un patrimoine corporate.

### Gaps

- Pas d’accès au texte intégral Magic Quadrant Gartner (paywall) : positions exactes Leaders/Challengers 2024–2025 non vérifiables ici.
- Couverture fine SLA métier (temps de réponse/réparation contractuels par criticité) peu documentée de façon homogène sur les pages produit ; MaintainX documente surtout un SLA **plateforme** (uptime) et des « escalation protocols », pas un moteur SLA facilities générique.

---

## Quelles capacités manquent le plus souvent aux systèmes d’immobilisations comptables ?

### Takeaway

Les systèmes fixed-asset accounting gèrent capitalisation, amortissement, VNC, cessions et conformité GL ; ils n’offrent en général ni OT/PM, ni stocks MRO liés au travail, ni mobile terrain, ni criticité opérationnelle, ni monitoring conditionnel — d’où une divergence structurelle de registres (granularité, timing, remplacements silencieux).

### Cited Findings

- Orientation **comptable** typique : acquisition/cession, méthodes d’amortissement, multi-livres, réconciliation GL, impairment/réévaluation, pistes d’audit (IAS 16 / ASC 360). — [AssetAccountant – Fixed Asset Management vs Accounting](https://www.asset.accountant/blog/fixed-asset-management-vs-fixed-asset-accounting/)
- Orientation **opérationnelle** (tracking / EAM / CMMS) : barcode/RFID, localisation/dépositaire, planification maintenance, inventaires physiques, OT. — [AssetAccountant](https://www.asset.accountant/blog/fixed-asset-management-vs-fixed-asset-accounting/)
- CMMS = opérations de maintenance (OT, PM, historique, pièces, conformité) ; EAM = CMMS + cycle de vie (achat → disposition, TCO, parfois finance) ; registre ERP fixed assets = financier seulement. — [eWorkOrders CMMS vs EAM](https://eworkorders.com/cmms-software/cmms-vs-eam/); [NetSuite CMMS vs EAM](https://www.netsuite.com/portal/resource/articles/erp/cmms-vs-eam.shtml); [ReliaMag EAM vs ERP](https://reliamag.com/topics/guides/eam-vs-erp)
- Tableau de divergence EAM vs ERP financier : audiences, objets suivis (équipement/OT/PM/pièces/échecs vs coût/amortissement/VNC), triggers de création (installation vs facture capitalisée), granularité (composants vs unité capitalisée), volume souvent 1,5–3× plus d’enregistrements côté EAM. Estimation citée : **15–30 %** de non-correspondance des fiches en environnements industriels. — [CPCON EAM–ERP reconciliation](https://cpcongroup.com/insights/article/eam-erp-fixed-asset-reconciliation-guide/)
- Patterns de divergence : mismatch composant vs unité, décalage temporel installation/capitalisation, remplacements silencieux, capitalisations bulk, « ghost equipment » EAM, « orphan assets » ERP. — [CPCON](https://cpcongroup.com/insights/article/eam-erp-fixed-asset-reconciliation-guide/)
- Capacités listées dans la question utilisateur — **PM, OT, pièces, IoT/condition, prédictif, hiérarchie, criticité, SLA, mobile** — apparaissent comme fonctions cœur ou Enterprise des CMMS/EAM cités plus haut, et **non** comme fonctions standard des modules d’amortissement. — synthèse croisée [SAP Asset Management](https://www.sap.com/products/erp/s4hana/features/asset-management.html); [Fiix pricing](https://fiixsoftware.com/cmms/pricing/); [UpKeep pricing](https://upkeep.com/pricing/); [MaintainX pricing](https://www.getmaintainx.com/pricing)

#### Matrice écarts (comptable → EAM/CMMS)

| Capacité                                                      | Système immobilisations comptable | EAM/CMMS mature                                                 | Priorité écart SIGP corporate     |
| ------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------- | --------------------------------- |
| Registre + amortissement                                      | Cœur                              | Parfois périphérique / lien ERP                                 | Déjà couvert côté compta          |
| Hiérarchie technique (site → bâtiment → système → équipement) | Rare / plate                      | Standard (SAP FL/Eq ; Fiix hierarchy ; Maximo locations/assets) | **Écart fort**                    |
| Criticité opérationnelle                                      | Absent                            | SAP screening ; Fiix Professional+                              | **Écart fort** (priorisation)     |
| Demandes / OT / workflow                                      | Absent ou ticket IT générique     | Cœur tous vendors                                               | **Écart fort**                    |
| PM calendrier / compteur                                      | Absent                            | Cœur                                                            | **Écart fort**                    |
| Pièces MRO + lien OT                                          | Stocks comptables ≠ MRO           | Cœur mid-market+                                                | **Écart moyen–fort**              |
| Mobile / offline / photo / barcode                            | Inventaire fixe occasionnel       | Cœur                                                            | **Écart fort**                    |
| IoT / condition monitoring                                    | Absent                            | Enterprise / add-on                                             | Souvent **surdimensionné**        |
| Prédictif / ML                                                | Absent                            | APM add-on (Maximo Predict, Fiix Foresight, MaintainX Monitors) | **Surdimensionné** hors industrie |
| SLA métier (délais intervention)                              | Absent                            | Partiel (escalades, priorités)                                  | **Utile si FM externalisé**       |
| Garanties / contrats prestataires                             | Parfois notes                     | Infor warranties ; OT vendors MaintainX/UpKeep                  | **Écart moyen**                   |

### Inferences

- Les écarts **les plus actionnables** pour un patrimoine corporate ne sont pas l’APM prédictif, mais : (1) hiérarchie + localisation réelle, (2) OT + PM, (3) mobile inventaire/intervention, (4) criticité pour prioriser, (5) pièces critiques limitées, (6) lien d’identité avec le registre comptable.
- Un SIGP qui n’ajoute que des champs « date prochaine maintenance » sans moteur OT/PM reste en deçà du standard CMMS mid-market.

### Gaps

- Peu de benchmarks publics spécifiques « logiciel immobilisations Afrique de l’Ouest / OHADA » vs CMMS ; les écarts listés reposent sur la distinction internationale accounting vs operational.
- Le chiffre 15–30 % de divergence EAM–ERP est une estimation sectorielle CPCON (industriel) — à ne pas extrapoler sans inventaire physique local.

---

## Quels reporting / analytics et patterns d’intégration sont standards ?

### Takeaway

Le reporting standard CMMS/EAM porte sur exécution (conformité PM, % planifié vs réactif, backlog OT, MTTR/MTBF, coûts par actif) et s’appuie sur des intégrations ERP (achats/stocks/actifs), mobile, parfois BMS/IoT, et export BI ; la réconciliation EAM–ERP via identifiant partagé + inventaire physique est le pattern de gouvernance de référence.

### Cited Findings

- **KPIs facilities / CMMS** usuels : conformité PM, % maintenance planifiée, backlog OT, MTTR, disponibilité, MTBF, coût maintenance / m², coût vs RAV, budget vs réel ; données OT/labor dans CMMS, dépenses dans ERP, runtime/énergie souvent BMS. — [Accruent CMMS reporting facility KPIs](https://www.accruent.com/resources/knowledge-hub/cmms-reporting-facility-kpis)
- JLL (FM) cite conformité PM best-in-class 90–95 %, MTTR, first-time fix, backlog ; conformité PM < 80 % = risque de maintenance différée. — [JLL Facilities management](https://www.jll.com/en-us/services/facilities-management)
- MaintainX expose rapports pré-construits : taux de complétion OT, MTTR, % PM, conformité ; dashboards custom Enterprise ; email automatique de rapports ; API + Zapier + intégrations ERP (SAP package mentionné). — [MaintainX pricing / FAQ](https://www.getmaintainx.com/pricing)
- Maximo : dashboards santé d’actifs, tendances OT, historique maintenance/coûts/conformité, exports multi-formats ; Integration Framework / adaptateurs ERP (ex. SAP via MIF, web services). — [IBM Maximo EAM](https://www.ibm.com/products/maximo/asset-management); [SPIE Rodias Maximo–SAP](https://www.spie-rodias.de/en/eam-excellence-en/sap-and-its-alternatives-assessment-from-a-maintenance-perspective/)
- Fiix : dashboard dès Free ; rapports standard Basic+ ; analytics avancés / insights OT / parts forecaster Professional+ ; Integration Hub Enterprise (ERP, API, app exchange). — [Fiix pricing](https://fiixsoftware.com/cmms/pricing/)
- UpKeep : reporting drill-down, exports PDF/CSV, analyses demandes/pièces ; dashboards custom et API/intégrations métier surtout Enterprise. — [UpKeep pricing](https://upkeep.com/pricing/)
- Pattern de sync recommandé : ni EAM ni ERP comme maître unique — EAM possède les données maintenance, ERP la finance ; lien par tag/ID partagé ; middleware (SAP PI/PO, MuleSoft, Boomi, etc.) ou notifications de gouvernance ; inventaire physique périodique comme vérité terrain. — [CPCON](https://cpcongroup.com/insights/article/eam-erp-fixed-asset-reconciliation-guide/)
- Gartner (abstract) souligne la complexité croissante des intégrations IoT, digital twin et ERP, renforçant le besoin d’intégrateurs. — [Gartner Market Guide](https://www.gartner.com/en/documents/5613291)

### Inferences

- Pour un SIGP patrimoine, le **socle analytique réaliste** est : conformité PM, OT ouverts/en retard, coûts d’intervention vs budget, inventaire (écarts physiques), et éventuellement MTTR sur classes critiques (groupe électrogène, HVAC, ascenseurs) — pas un data lake OT.
- Pattern d’intégration minimal viable : **ID patrimoine partagé** (comptable ↔ opérationnel), sync unidirectionnel ou bi-directionnel des événements de cycle de vie (mise en service, transfert, réforme), et export vers Excel/BI ; API REST mid-market suffit souvent.

### Gaps

- Peu de documentation publique détaillée sur connecteurs natifs vers logiciels comptables francophones / OHADA (Sage, Ciel, etc.) ; les exemples cités sont SAP, Oracle, NetSuite, Dynamics.
- Benchmarks KPI bureaux (coût / sq ft US) ne sont pas directement transposables en FCFA / m² sans calibration locale.

---

## Qu’est-ce qui a du sens pour une entreprise privée en Côte d’Ivoire gérant un patrimoine corporate (hors industrie lourde) ?

### Takeaway

Pour un patrimoine corporate mid-size (bureaux, flotte légère, IT, groups électrogènes, climatisation, immobilier d’exploitation), le périmètre utile se situe au niveau **CMMS facilities léger + lien registre comptable** ; les suites Maximo/SAP EAM/Infor full APM/IoT/prédictif sont en général un surdimensionnement.

### Cited Findings

- NetSuite : les CMMS conviennent davantage aux organisations plus petites / focus maintenance ; les EAM aux grands portefeuilles complexes ; beaucoup commencent CMMS puis évoluent. — [NetSuite CMMS vs EAM](https://www.netsuite.com/portal/resource/articles/erp/cmms-vs-eam.shtml)
- Les CMMS cloud mid-market (MaintainX Essential/Premium, UpKeep Premium, Fiix Basic/Professional) livrent déjà OT, PM, mobile, pièces sans engagement ERP lourd. — [MaintainX pricing](https://www.getmaintainx.com/pricing); [UpKeep pricing](https://upkeep.com/pricing/); [Fiix pricing](https://fiixsoftware.com/cmms/pricing/)
- Les besoins FM immeubles de bureaux se centrent sur conformité PM, backlog, MTTR systèmes critiques, ratio planifié/réactif — pas sur jumeaux numériques usine. — [Accruent](https://www.accruent.com/resources/knowledge-hub/cmms-reporting-facility-kpis); [JLL](https://www.jll.com/en-us/services/facilities-management)
- IoT/OT connectors et anomaly monitors sont positionnés Enterprise / add-on (MaintainX Asset Intelligence ; Maximo Monitor/Predict ; Fiix condition triggers Enterprise). — [MaintainX Monitors](https://help.getmaintainx.com/about-monitors); [IBM brochure MAS](https://www.ibm.com/downloads/documents/us-en/10a99803c7afdab9); [Fiix pricing](https://fiixsoftware.com/cmms/pricing/)
- Gartner cible explicitement les industries **asset-intensive** (usines, équipements complexes) pour le Market Guide EAM. — [Gartner Market Guide](https://www.gartner.com/en/documents/5613291)

#### Recommandation de cadrage SIGP (Côte d’Ivoire, privé, non industriel)

| Capacité                                        | Verdict                              | Motif                                                    |
| ----------------------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| Hiérarchie site/bâtiment/pièce/équipement       | **À retenir**                        | Base localisation + roll-up coûts/OT                     |
| Criticité (A/B/C)                               | **À retenir**                        | Priorise groupes électrogènes, clim, serveurs, véhicules |
| Demandes + OT + statuts + historique            | **À retenir**                        | Écart n°1 vs registre amortissement                      |
| PM calendaire (et compteur pour km / heures GE) | **À retenir**                        | Standard CMMS ; compteur utile flotte/GE                 |
| Mobile + photo + barcode/QR inventaire          | **À retenir**                        | Contexte multi-sites / terrain CI                        |
| Garanties / contrats prestataires + échéances   | **À retenir**                        | Externalisation FM fréquente                             |
| Pièces MRO simplifiées (critiques seulement)    | **Utile ciblé**                      | Pas un WMS complet                                       |
| SLA / escalades prestataires                    | **Utile si FM sous-traité**          | Sinon priorités OT suffisent                             |
| Reporting PM compliance, backlog, coûts         | **À retenir**                        | Pilotage direction                                       |
| Lien ID ↔ immobilisations comptables            | **À retenir**                        | Évite double vérité                                      |
| IoT / capteurs conditionnels                    | **Surdimensionné** (sauf exceptions) | Coût capteurs + intégration OT ; pas d’usine             |
| Maintenance prédictive ML                       | **Surdimensionné**                   | Nécessite volume de données / APM                        |
| GIS linéaire / calibration / fleet VMRS         | **Surdimensionné**                   | Profil Infor industrie/utilities                         |
| Maximo/SAP EAM full suite                       | **Surdimensionné**                   | Complexité/coût vs portefeuille corporate                |
| Check-in/out actifs partagés (IT/outils)        | **Optionnel utile**                  | Si fort turnover d’affectation                           |

### Inferences

- Un produit SIGP patrimoine mid-size devrait **combler les écarts OT/PM/mobile/hiérarchie/criticité/lien comptable**, pas chercher la parité feature avec Maximo.
- En CI, la valeur immédiate vient souvent de : (a) inventaire physique fiable multi-sites, (b) planning d’entretien des classes critiques (GE, HVAC, véhicules), (c) traçabilité des interventions prestataires, (d) rapprochement avec le registre d’immobilisations — plutôt que de l’analytique prédictive.
- Si l’entreprise grandit vers multi-usines ou utilities, alors seulement envisager EAM enterprise ou connecteurs IoT.

### Gaps

- Aucune étude publique trouvée spécifiquement « EAM/CMMS adoption entreprises privées Côte d’Ivoire » dans cette passe de recherche ; l’applicabilité locale est une **inférence** basée sur le profil facilities corporate + contraintes mid-market, non sur un benchmark CI.
- Maturité terrain (connectivité mobile offline, prestataires FM locaux, pratiques OHADA) non mesurée ici — à valider avec les processus internes SIGP.
  )
