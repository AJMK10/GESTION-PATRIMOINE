# Fonctionnalités IWMS / CAFM / GMAO immobilier (benchmarks patrimoine entreprise)

Notes de recherche pour analyse d’écarts d’un SIGP patrimoine privé (cible SYSCOHADA / Côte d’Ivoire). Priorité : immobilier d’entreprise (sièges, sites opérationnels, multi-sites), pas la gestion locative résidentielle pure. Les puces **Attendu** sont destinées au gap analysis.

## Modules typiques attendus (espaces, baux, énergie, CAD/BIM, interventions, multi-sites, conformité, assurance, valorisations, locations) ?

### Takeaway

Les benchmarks IWMS/CAFM (Archibus, Planon, MRI Evolution, Spacewell, Yardi Corom/Facility Manager) convergent vers un socle multi-modules : portefeuille immobilier + baux, espaces/occupation, maintenance/GMAO, énergie/ESG, conformité/risques, projets d’investissement, services occupants, avec CAD/BIM et multi-sites. Les GMAO françaises bâtiment-focused (Twimm, Organilog, CareOffice, Pluri’FM) couvrent surtout interventions/équipements/contrats et remontent progressivement vers FMAO (espaces, coûts, conformité). Les modules « assurance » et « valorisation d’actifs » sont rarement des produits autonomes ; ils apparaissent plutôt comme coûts/garanties liés aux baux, condition assessment et finance immobilière.

### Cited Findings

- Archibus structure son offre en domaines : Real Property (Portfolio, Leases, Costs, Chargeback & Invoicing, Forecasting), Capital Projects (Condition Assessment, Capital Budgeting, Projects, Commissioning), Space (Inventory CAD-lié, Occupancy, Moves, Space Planning), Assets (équipements, mobilier, telecom, bâtiments), Maintenance (préventive + corrective), Sustainability & Risk (Compliance, Hazard Abatement amiante/moisissure/radon, Energy, Green Building, Health & Safety, Emergency Preparedness), Workplace Services (Reservations, Hoteling, Service Desk). — [Archibus Applications and Modules](https://help.archibus.com/user_en/Content/home/domains.htm)
- Le module Space Archibus SaaS couvre inventaire de locaux, chargeback interne, occupation/effectif/vacance, et moves (« box moves »). — [Space module (Archibus SaaS)](https://help.archibus.com/user_en/Content/sp_results/space_module.htm)
- Space Planning Archibus ajoute scénarios d’allocation, stack plans, analyse écart offre/demande, exigences d’espace et export PowerPoint. — [Space Planning overview](https://help.archibus.com/user_en/Subsystems/webc/Content/web_user/space/planning/overview.htm)
- Planon IWMS annonce quatre piliers : Real Estate Management ; Space & Workplace Services Management ; Asset & Maintenance Management ; Energy & Sustainability Management. — [Planon IWMS](https://planonsoftware.com/us/software/iwms/)
- Planon Space & Workplace inclut space management, CAD, moves, réservation salles/amenities, hoteling, access/visitor, facility service management, contrats/SLA, BIM bidirectionnel, Connect for AutoCAD, mobile field services, IoT occupancy. — [Planon Space & Workplace](https://planonsoftware.com/us/software/iwms/space-workplace-services-management/)
- Planon Asset & Maintenance liste OT réactifs, préventif, prédictif, lifecycle assets, vendors/warranties, budgets, H&S, projets, inventaire pièces, procurement, mobile, **fleet management**, connexion BAS/BMS. — [Planon Asset & Maintenance](https://planonsoftware.com/uk/software/iwms/asset-maintenance-management/)
- Planon Lease Accounting cible IFRS 16 / ASC 842 pour contrats immobiliers et d’actifs, administration des baux, export écritures ERP, vue 360° liée au portfolio. Les coûts d’assurance apparaissent comme « executory costs » de bail (assurance, maintenance, taxes), pas comme un module assurance sinistre autonome. — [Planon Lease Accounting](https://planonsoftware.com/us/software/lease-accounting-solution/) ; [Contract line fields for lease accounting](https://webhelp.planoncloud.com/en/Lease%20Accounting/r_contract_line_fields_lease_accounting.html)
- MRI Evolution met en avant asset lifecycle, compliance & safety (PPM verrouillés, certificats, permits), BIM/navigation 3D, contract management, apps mobiles offline, SLA, engagement occupants. — [MRI Evolution](https://www.mrisoftware.com/products/evolution/)
- Spacewell Asset couvre helpdesk multi-canal (apps, QR, plans), maintenance préventive/réactive, inventaire, vendors/contrats, conformité réglementaire (permis, audits, certifications), planning long terme (10–50 ans), et en Advanced : rental contracts, finance, mobile field services. — [Spacewell Facility Management](https://spacewell.com/asset-facility-management-software/)
- Yardi Corom (occupiers) : Lease Management (FASB/IFRS), Occupancy/desk hoteling, Transaction Management, Facilities (OT, inspections, PM), Construction/capital projects. Yardi Facility Manager : PM automatisé, OT, inspections réglementaires, mobile offline. — [Yardi Corom launch](https://www.yardicorom.com/blog/yardi-launches-workplace-management-solution-for-commercial-occupiers/) ; [Yardi Facility Manager](https://www.yardi.com/product/facility-manager/)
- Twimm (GMAO CVC/multitechnique FR) : mobile offline, planification IA, devis/travaux, facturation, portail client, suivi énergétique IoT/contrats P1, carnet d’entretien dématérialisé accessible par QR, fluides frigorigènes, stocks/achats, portail sous-traitant. — [Twimm GMAO](https://twipi-group.com/twimm-logiciel-gmao/)
- Organilog : fiche équipement + historique, QR, contrats récurrents, demandes client multi-canal, planning, bons mobile offline avec photos/signature, stock/achats, devis/facturation. — [Organilog GMAO](https://fr.organilog.com/logiciel-gmao/)
- Pluri’FM (FMAO FR) distingue GMAO (maintenance) / FMAO (espaces, coûts, services) / IWMS (+ immobilier et baux) ; modules : maintenance/QR/registre sécurité, coûts au m², espaces/occupation/échéances de bail, énergie/RSE/décret tertiaire/OPERAT, conformité/veille, services occupants. — [Pluri’FM](https://pluri-fm.com/logiciel-facility-management.html)
- CareOffice Facility (CAFM) : surfaces (métrés DIN 277), équipements, maintenance calendaire/compteurs, mobile offline, énergie, planification ressources, helpdesk, contrats. — [CareOffice Facility](https://sogema.com/fr/produits/gmao-batiment/index.htm)
- HEXABIM résume Planon comme centralisation immeubles/espaces/équipements/demandes/consommations + Real Estate, Space/Workplace, Asset/Maintenance, Energy/Sustainability. — [HEXABIM Planon](https://www.hexabim.com/solutions/planon)
- Brifay (offre FM 2026) décrit une hiérarchie Groupe→région→site→bâtiment→étage→zone→local, équipements rattachés au local avec QR, demandes occupants par QR, planning préventif contractuel, contrats sous-traitants, reporting ESG/CSRD/décret tertiaire. — [Brifay Facility Management](https://brifay.com/fr/facility-management.html)

### Inferences

- Pour un patrimoine d’entreprise (pas PMS résidentiel), les acheteurs comparent d’abord un **noyau FMAO/IWMS** : référentiel multi-sites, espaces, équipements techniques du bâtiment, interventions, contrats prestataires, coûts d’occupation, baux si le groupe est locataire/bailleur interne, énergie/ESG, conformité.
- « Locations / rentals » dans le contexte corporate = plutôt **sous-location / unités louables / chargeback interne / hoteling**, pas location résidentielle Yardi Voyager Residential. Spacewell Advanced cite « rental contracts » ; Planon SAP mentionne « Rentable Unit Management ».
- Valorisations : plutôt via **condition assessment + capital budgeting + TCO** (Archibus) ou forecast maintenance long terme (Spacewell), rarement un module « expertise immobilière » type évaluation fiscale OHADA documenté chez les éditeurs FM.
- Assurance : attendue comme **référentiel polices/garanties/sinistres liés aux biens et équipements** ou coûts de bail ; peu de preuves d’un module sinistre complet dans les fiches IWMS grand public.

#### Checklist « Attendu » — modules (gap analysis)

- **Attendu — Référentiel multi-sites** : arborescence Groupe / pays / site / bâtiment / étage / local ; attributs surfaces, usage, statut, géolocalisation ; droits par niveau.
- **Attendu — Inventaire d’espaces** : surfaces utiles/brutes, affectation départementale, occupation/vacance, chargeback ou coût au m².
- **Attendu — Plans CAD/BIM** : import/sync plans 2D, lien local↔polygone, visualisation ; idéalement sync BIM pour actifs/équipements.
- **Attendu — Moves / churn** : demandes de déménagement, coordination postes/équipements, scénarios d’allocation.
- **Attendu — Baux corporate** : clauses, loyers, indexations, options, alertes échéances ; export comptable type IFRS 16 / normes locales si applicable.
- **Attendu — Unités louables / sous-location** : suivi d’unités ou plateaux mis à disposition (interne ou tiers), sans dériver vers PMS résidentiel.
- **Attendu — GMAO bâtiment** : OT curatifs, préventifs (gammes/contrats), checklists, SLA, sous-traitants, stocks pièces.
- **Attendu — Helpdesk / soft FM** : demandes occupants (portail/QR), routage, services (propreté, accueil, etc.).
- **Attendu — Énergie & ESG** : compteurs, factures, intensités, exports reporting (ex. décret tertiaire/OPERAT en FR ; équivalent RSE local à adapter CI).
- **Attendu — Projets CAPEX** : condition assessment, budgets travaux, suivi chantier/commissioning.
- **Attendu — Conformité & risques** : échéancier contrôles, preuves documentaires, amiante/plomb/incendie selon marché ; alertes.
- **Attendu — Assurance & garanties** : rattachement polices/garanties équipements/bâtiments, échéances, éventuellement sinistres (souvent faible chez les IWMS purs → écart fréquent).
- **Attendu — Valorisation / TCO** : historique coûts, VNC/valeur de remplacement, scénarios CAPEX ; expertise immobilière formelle souvent hors scope FM.
- **Attendu — Reporting multi-sites** : KPI coût/m², disponibilité équipements, conformité, occupation, exports BI/API.

### Gaps

- Aucune fiche vendeur consultée ne documente un pack « valorisation SYSCOHADA / immobilisations corporelles CI » intégré à un IWMS.
- Preuves limitées d’un module « assurance sinistres patrimoine » de premier plan chez Archibus/Planon/MRI ; surtout warranties et coûts de bail.
- Peu de détails publics sur les modules « valuations / appraisal » hors finance de portefeuille et condition assessment.

## Chevauchement avec actifs mobiliers / IT / flotte ?

### Takeaway

Les plateformes IWMS traitent souvent le bâtiment, le mobilier, les équipements techniques, parfois le telecom/IT et la flotte dans le **même registre d’actifs** et les mêmes processus de maintenance/contrats — mais le périmètre ITAM (inventaire postes, licences logicielles) et le fleet management « métier » restent fréquemment des systèmes voisins intégrés, pas le cœur métier CAFM.

### Cited Findings

- Archibus Assets couvre le cycle de vie « equipment, furniture, telecom equipment, properties, and buildings » ; Telecom Assets existe comme produit dédié. — [Archibus domains](https://help.archibus.com/user_en/Content/home/domains.htm)
- Archibus Service Desk cite des demandes IT parmi les tickets service desk (copie, catering, travel, **IT requests**). — [Archibus domains](https://help.archibus.com/user_en/Content/home/domains.htm)
- Planon Asset & Maintenance inclut explicitement **Fleet Management** « with the same standards… as buildings and equipment ». — [Planon Asset & Maintenance](https://planonsoftware.com/uk/software/iwms/asset-maintenance-management/)
- Planon Lease Accounting et blog IFRS 16 indiquent que les baux portent aussi sur **business assets** (véhicules, équipements de production, facilities de bureau), pas seulement l’immobilier. — [Planon IFRS 16 blog](https://planonsoftware.com/uk/resources/blogs/the-organisational-benefits-of-combining-ifrs-16-compliancy-with-an-iwms/)
- Yardi Corom centralise « commercial real estate **and equipment leases** ». — [Yardi Corom](https://www.yardicorom.com/blog/yardi-launches-workplace-management-solution-for-commercial-occupiers/)
- Pluri’FM propose Pluri’Flottes (véhicules et téléphonie, remises signées) dans le même socle que le FM bâtiment. — [Pluri’FM](https://pluri-fm.com/logiciel-facility-management.html)
- Spacewell positionne l’asset management autour d’actifs de facility (HVAC, lighting…) liés à suppliers/contracts/locations ; intégrations ERP/CAFM/IoT. — [Spacewell](https://spacewell.com/asset-facility-management-software/)

### Inferences

- Chevauchement fort : **équipements techniques du bâtiment**, mobilier, parfois véhicules de service et téléphonie — même OT, même QR, mêmes contrats de maintenance.
- Chevauchement partiel : **IT** via telecom assets / tickets service desk ; un ITAM complet (CMDB, licences) n’est pas le positionnement principal des sources CAFM.
- Pour un SIGP patrimoine CI, l’écart typique est : un registre unique « bien / équipement / local » vs silos flotte/IT — les acheteurs attendent au minimum un **modèle d’actif unifié + localisation + maintenance**, avec intégration ERP/ITAM si besoin.

#### Checklist « Attendu » — chevauchement actifs

- **Attendu — Modèle d’actif unifié** : classes Immobilier / Équipement technique / Mobilier / Véhicule / IT-telecom, avec attributs communs (site, local, valeur, garantie, statut).
- **Attendu — Lien spatial** : tout actif rattaché à un local/étage/bâtiment (ou véhicule hors site).
- **Attendu — Maintenance transversale** : mêmes OT/préventifs pour CVC, groupes électrogènes, véhicules de site.
- **Attendu — Contrats & baux d’équipements** : leasing véhicules/équipements dans le même calendrier d’échéances que les baux immobiliers.
- **Attendu — Frontière ITAM** : tickets facility+IT basiques OK ; inventaire licences/CMDB = intégration, pas remplacement.
- **Attendu — Flotte** : au minimum maintenance/contrôles/affectation ; télématique avancée souvent hors scope IWMS.

### Gaps

- Pas de matrice détaillée publique Archibus/Planon vs ServiceNow/ITAM ou vs fleet telematics pour 2025–2026 dans les sources consultées.
- Niveau exact de couverture « mobilier inventorié par QR » vs « IT laptop » non quantifié côté éditeurs hors mentions génériques furniture/telecom.

## Patterns mobile / UX désormais attendus (QR, inventaire offline, preuve photo) ?

### Takeaway

Sur le marché FR/GMAO et chez les IWMS, le standard terrain est clairement : **app mobile offline**, **scan QR/code-barres**, **photos (souvent avant/après)**, **signature électronique**, checklists, sync différée — plus demandes occupants par QR et portails self-service. L’absence de ces patterns est un écart d’achat majeur pour un patrimoine multi-sites.

### Cited Findings

- Organilog : bon d’intervention mobile avec photos, points de contrôle, signature client, PDF email ; **mode hors réseau** (chaufferie/sous-sol) puis sync ; QR sur équipement pour historique. — [Organilog GMAO](https://fr.organilog.com/logiciel-gmao/)
- Twimm : app mobile conçue pour techniciens CVC, **mode hors ligne**, carnet d’entretien dématérialisé accessible **par QR** sur site, signature électronique. — [Twimm](https://twipi-group.com/twimm-logiciel-gmao/)
- MAINTEX : offline complet, scan QR ouverture fiche, photos/vidéos panne, sync auto. — [MAINTEX mobile](https://www.maintex.fr/fonctionnalites-maintex/application-mobile/)
- Mainti4 : offline, QR/code-barres/RFID, photos avant/après, inventaires tournants, signature, mouvements stock. — [Mainti mobile](https://www.tribofilm.fr/logiciels/gmao-mainti-4/gmao-mobile-mainti/)
- AQ Manager Mobile : offline, QR, photos annotées, signature, horodatage, pointage temps, stock. — [AQ Manager Mobile](https://www.aqmanager.com/logiciel-maintenance-gmao/fonctionnalites/logiciel-gmao-mobile/)
- Yardi Facility Manager : app iOS/Android, mise à jour OT/inspections terrain, **fonctionne sans data connection**. — [Yardi Facility Manager](https://www.yardi.com/product/facility-manager/)
- MRI Evolution : apps workforce **même offline** ; apps occupants pour service requests. — [MRI Evolution](https://www.mrisoftware.com/products/evolution/)
- Spacewell : demandes via mobile, **QR codes**, floorplans ou portails web. — [Spacewell](https://spacewell.com/asset-facility-management-software/)
- Planon : Mobile Field Services ; Workplace app pour booking/services ; kiosks et room panels. — [Planon Space & Workplace](https://planonsoftware.com/us/software/iwms/space-workplace-services-management/)
- Pluri’FM : apps métier terrain avec **preuve de passage par QR**, horodatée et signée. — [Pluri’FM](https://pluri-fm.com/logiciel-facility-management.html)
- CareOffice Touch : consultation/saisie **hors connexion**, sync transparente. — [CareOffice](https://sogema.com/fr/produits/gmao-batiment/index.htm)
- Cadulis (audit/maintenance immo) : formulaires offline, photos, signatures ; diagnostics DPE/amiante/élec. — [Cadulis](https://cadulis.com/fr/secteurs-activites/audit-maintenance-immobilier)

### Inferences

- Pour un SIGP CI (sites parfois mal couverts réseau), **offline-first** n’est plus un « nice to have ».
- Le QR sert deux publics : **technicien** (fiche + historique) et **occupant** (demande sans compte).
- Preuve photo + signature = attendu audit/qualité/prestataires ; annotations et avant/après renforcent la conformité.

#### Checklist « Attendu » — mobile / UX

- **Attendu — App terrain offline** : consultation OT/équipements, saisie CR, sync conflict-aware au retour réseau.
- **Attendu — Scan QR / code-barres** : identification équipement/local/pièce ; ouverture historique et création DI/OT.
- **Attendu — Inventaire mobile** : inventaire tournant d’équipements ou stock, scan + quantité + écart.
- **Attendu — Preuve photo** : pièces jointes obligatoires paramétrables, idéalement avant/après, horodatage.
- **Attendu — Signature** : client/responsable sur place + envoi rapport PDF.
- **Attendu — Checklists** : gammes préventives / contrôles réglementaires sur mobile.
- **Attendu — Demandes occupants** : QR public ou portail, suivi statut.
- **Attendu — UX terrain** : gros boutons, planning du jour, géolocalisation technicien (souvent chez IWMS/GMAO avancées).
- **Attendu — Workplace UX** (si soft FM) : réservation salles/postes, kiosks, panneaux de salle (plutôt IWMS qu’une GMAO pure).

### Gaps

- Peu de sources quantifiant le taux d’adoption offline vs online-only chez les acheteurs Afrique de l’Ouest.
- NFC/RFID cité chez certains GMAO FR, mais pas uniformément chez les IWMS internationaux dans les pages marketing consultées.

## Packs conformité / reporting courants sur les marchés francophones ?

### Takeaway

En francophonie (surtout France, référence produit la plus documentée), les packs attendus tournent autour du **registre de sécurité / SSI**, **amiante (DTA)**, diagnostics (DPE, plomb, élec, gaz), contrôles périodiques (ascenseurs, chaufferie…), **énergie réglementaire (décret tertiaire / OPERAT)** et reporting RSE/ESG — souvent via modules FM ou logiciels spécialisés interconnectés. Pour la CI / SYSCOHADA, les éditeurs IWMS internationaux ne publient pas de packs locaux équivalents ; il faut transposer : contrôles sécurité incendie, environnement, obligations employeur, reporting immobilisations.

### Cited Findings

- Archibus : Compliance (réglementations/programmes/exigences + inspections) ; Hazard Abatement (asbestos, mold, radon) ; Hazardous Materials/SDS ; Health & Safety ; Emergency Preparedness ; Energy ; Green Building (LEED/BREEAM…). — [Archibus domains](https://help.archibus.com/user_en/Content/home/domains.htm)
- Harmonie (FR) : gestion risques patrimoniaux — DTA, ERP, DPE, CREP/PC, DAPP, ELEC, GAZ ; alertes MAJ (sécurité incendie, ascenseur, chaufferie) ; plans 2D amiante/plomb/incendie. — [Harmonie](https://harmonie.cc/)
- BatiFire : registre sécurité incendie, DUER, ICPE, plans de prévention/permis de feu, carnet sanitaire, registre accessibilité, DTA, règles APSAD, dossier d’identité SSI. — [BatiFire](https://www.batifire.fr/blog/conformite-reglementaire-batiments-logiciel-batifire-plus)
- Pandopia : centralisation diagnostics (DPE, amiante, plomb, électricité, gaz, CREP, DTA, DAPP, PEMD…), validité/échéances, criticité, lien ERP. — [Pandopia](https://www.pandopia.com/gestion-diagnostics-immobiliers.html)
- Pluri’FM : registre de sécurité ; veille FM ; preuves NIS2 / EED ; décret tertiaire + déclaration OPERAT ; reporting ESG ; RGPD (hébergement UE). — [Pluri’FM](https://pluri-fm.com/logiciel-facility-management.html)
- Twimm : fluides frigorigènes ; carnet d’entretien dématérialisé ; pilotage contrats performance énergétique / P1. — [Twimm](https://twipi-group.com/twimm-logiciel-gmao/)
- Spacewell : compliance store/track permits, audits, certifications ; note qu’un add-on « Dutch legislation » est vendu séparément — illustrant des **packs réglementaires nationaux**. — [Spacewell](https://spacewell.com/asset-facility-management-software/)
- MRI Evolution : évidence de conformité législative, permits, certificates ; tâches bloquées jusqu’à documentation. — [MRI Evolution](https://www.mrisoftware.com/products/evolution/)
- Brifay : journaux de conformité exportables ; API pour ESG/CSRD/décret tertiaire. — [Brifay](https://brifay.com/fr/facility-management.html)

### Inferences

- Sur un RFP francophone Europe, l’acheteur attend soit un **module conformité intégré**, soit une **GED + échéancier + connecteurs** vers DTA/SSI/diagnostics.
- Les packs FR (décret tertiaire, OPERAT, DTA, SSI, APSAD) ne se transposent pas tels quels en CI, mais la **forme** est réutilisable : registre contrôles, preuves, alertes, export audit.
- Pour SYSCOHADA, le reporting attendu côté finance (immobilisations, amortissements, cessions) est plutôt ERP/compta ; le SIGP doit fournir la **trace patrimoniale et technique** (existence, état, localisation, coûts) qui alimente ce reporting — point peu couvert par les fiches FM purement européennes.

#### Checklist « Attendu » — conformité / reporting (francophone + transposition CI)

- **Attendu — Registre de sécurité / incendie** : contrôles SSI, exercices, PV, échéances, preuves.
- **Attendu — Amiante / substances dangereuses** : DTA ou équivalent local, localisation sur plan, travaux soumis, historique.
- **Attendu — Diagnostics & contrôles périodiques** : calendrier par type (élec, gaz, ascenseurs, groupes, extinctions…), validité, alertes.
- **Attendu — Santé-sécurité occupants/intervenants** : permis de travail, plans de prévention, accidents (selon maturité).
- **Attendu — Énergie réglementaire / RSE** : consommations, exports déclaratifs (FR : OPERAT) ; en CI : cadre RSE/environnemental entreprise à paramétrer.
- **Attendu — Traçabilité audit** : auteur, date, pièce jointe, journal non répudiable des interventions et contrôles.
- **Attendu — Reporting multi-sites** : % conformité, anomalies ouvertes, coût d’exploitation/m², disponibilité équipements.
- **Attendu — Pack localisable** : moteur d’exigences/règlements paramétrable (le pack FR ne doit pas être codé en dur si cible CI).
- **Attendu — Preuves prestataires** : certificats, assurances RC, qualifications liées aux contrats de maintenance.

### Gaps

- Aucune source primaire trouvée listant un « pack conformité bâtiment Côte d’Ivoire / OHADA » dans Archibus, Planon, MRI, Twimm ou Organilog.
- Couverture CSRD/NIS2 documentée surtout côté FR (Pluri’FM) ; pertinence CI variable et non confirmée par les sources.
- Comparatifs FR « facility management » souvent marketing (vendeurs) ; peu d’études indépendantes récentes avec grille fonctionnelle exhaustive citée ici.

## Synthèse rapide pour gap analysis SIGP (entreprise / SYSCOHADA)

### Takeaway

Un acheteur patrimoine privé multi-sites attend un **FMAO+** : référentiel bâtiment/espaces/équipements, GMAO mobile offline+QR+photos, contrats/SLA, conformité par échéancier de preuves, coûts/énergie, et selon maturité baux + CAD/BIM + soft FM. Assurance et valorisation formelle sont des écarts fréquents ; flotte/IT sont en périphérie intégrable. Les packs FR de conformité servent de **modèle**, pas de contenu juridique CI.

### Cited Findings

- Voir sections précédentes (Archibus, Planon, MRI, Spacewell, Yardi, Twimm, Organilog, Pluri’FM, Harmonie, BatiFire, CareOffice).

### Inferences

- Prioriser le gap analysis sur : (1) hiérarchie patrimoniale multi-sites, (2) GMAO bâtiment + mobile offline/QR/preuves, (3) conformité paramétrable + GED, (4) coûts/énergie, (5) baux si le groupe loue/prête des espaces, (6) CAD/BIM si le parc a des plans, (7) intégrations ERP SYSCOHADA plutôt qu’un module valuation natif.

### Gaps

- Benchmark pricing / scoring Verdantix ou Gartner non téléchargés ici (sources payantes).
- Validation terrain acheteurs CI non disponible dans les sources web consultées.
