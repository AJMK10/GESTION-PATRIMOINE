# ADR-012 — Moteur de workflow interne paramétrable

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | EF-WKF-01, ENF-EXP-01, ENF-SEC-03, EF-ADM-02, EF-MVT-02, EF-SOR-02, EF-INV-05, EF-PIL-04, ENF-SEC-04 |

## Contexte

Les pièces à impact patrimonial ou comptable (réception, affectation, transfert,
réforme, cession, régularisation d'inventaire, dépréciation…) suivent des circuits de
validation que l'administrateur fonctionnel doit paramétrer **sans développement**
(EF-WKF-01, ENF-EXP-01) : étapes séquentielles ou parallèles, valideurs par profil ou
par fonction, **seuils** de montant fondés sur la VNC (Q-32), délais, relances,
**délégation temporaire** (EF-ADM-02) et **escalade**. La séparation des tâches est
non désactivable : celui qui saisit ne valide pas (ENF-SEC-03, RG-DRT-01, Q-09).
Chaque décision est tracée dans la piste d'audit (ENF-SEC-04). Les actions de fin
(changer le statut d'un bien, générer une écriture) doivent s'exécuter **dans la même
transaction** que la dernière validation (ADR-001, ADR-006).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Camunda 8 (Zeebe, BPMN 2.0) | Standard BPMN ; modeleur graphique ; très puissant | Grappe Zeebe + Elasticsearch / Operate à exploiter ; licence entreprise requise pour l'auto-hébergement en production ; transaction distincte de PostgreSQL (cohérence à assurer par compensation) | Élevé |
| B — Flowable / Camunda 7 embarqué (Java, BPMN) | Mature ; s'exécute dans la base relationnelle | Moteur Java dans une pile TypeScript (ADR-002) : service séparé ; Camunda 7 en fin de vie communautaire ; BPMN trop riche pour les besoins et trop complexe pour un administrateur fonctionnel | Élevé |
| C — Temporal (exécution durable) | Robuste, reprise automatique, SDK TypeScript | Orienté développeurs (les circuits sont du code, pas du paramétrage) : contraire à ENF-EXP-01 ; grappe et base supplémentaires | Élevé |
| D — Moteur interne : définitions de circuits versionnées en base, machine à états dans le module `workflow`, tâches temporelles par BullMQ | Couvre exactement le besoin (séquentiel, parallèle, seuils, délégation, escalade) ; même transaction PostgreSQL que la pièce ; écran de paramétrage adapté à un non-informaticien | Moteur à concevoir, tester et maintenir ; pas de notation BPMN standard ; extensions futures à développer | Modéré |

## Décision

**Option D retenue** (D-12).

**Modèle** (schéma `workflow`, aucune dépendance vers les modules métier — §4 du
dossier) :

- `definition_circuit` (type de pièce, entité, **version**, statut brouillon / actif /
  retiré, date d'effet) ; une nouvelle version ne s'applique qu'aux pièces soumises
  après son activation (RG-REF-01) ;
- `etape_circuit` (ordre, mode `sequentiel | parallele_tous | parallele_n_parmi_m`,
  valideurs par profil, fonction ou rôle relatif — ex. « responsable du service
  émetteur »), condition de seuil (`vnc >= seuil` paramétrée — Q-32), délai en heures
  ouvrées, cible d'escalade ;
- `instance_circuit` (pièce, version de définition figée, état) et
  `tache_validation` (étape, valideur attendu, valideur effectif, délégant, décision
  `approuve | rejete | renvoye`, commentaire, horodatage serveur) ;
- `delegation` (délégant, délégué, périmètre, période `daterange`) appliquée à la
  résolution des valideurs.

**Fonctionnement** :

- les modules métier **s'enregistrent** auprès du moteur au démarrage : type de pièce,
  données exposées aux conditions (montant de référence, entité, catégorie), actions de
  fin `onApprouve` / `onRejete` appelées dans la transaction de la dernière décision ;
- **séparation des tâches imposée par le moteur** : l'auteur de la pièce (et tout
  acteur ayant déjà décidé sur une étape antérieure, si paramétré) est exclu des
  valideurs, y compris par délégation ; contrôle non désactivable pour les types de
  pièce marqués « impact patrimonial ou comptable » (Q-09) ;
- **délais et escalade** : à la création d'une tâche, un job BullMQ différé
  (`delay`) est planifié pour la relance puis l'escalade ; le job vérifie l'état de la
  tâche avant d'agir (idempotence) ; notifications via la file `notification`
  (EF-PIL-04) ;
- chaque décision insère une entrée d'audit chaînée et un événement d'outbox
  (`PieceApprouvee`, `PieceRejetee`) ;
- écran de paramétrage avec représentation graphique en lecture (diagramme généré),
  simulation d'un circuit sur une pièce fictive avant activation.

Justification : le besoin (validations séquentielles / parallèles, seuils, délégation,
escalade) est borné ; un moteur BPMN externe serait surdimensionné, casserait la
transaction unique et serait moins accessible à l'administrateur fonctionnel que des
définitions métier (EF-WKF-01, ENF-EXP-01). Le moteur interne garantit structurellement
la séparation des tâches (ENF-SEC-03).

## Conséquences

- Positives :
  - validation et action de fin atomiques (aucune pièce « approuvée » sans effet) ;
  - séparation des tâches appliquée à un seul endroit, testable exhaustivement ;
  - aucun composant d'infrastructure supplémentaire.
- Négatives / dette acceptée :
  - pas d'interopérabilité BPMN : les circuits ne sont pas exportables vers un autre
    moteur (export JSON propriétaire documenté pour la réversibilité, ENF-EXP-04) ;
  - toute capacité nouvelle (boucles, sous-circuits, conditions complexes) est du
    développement ; le périmètre doit rester volontairement limité ;
  - les jobs différés dépendent de Redis : une perte de Redis ferait manquer des
    relances ; une tâche planifiée de rattrapage (balayage des tâches échues toutes les
    15 min) est nécessaire ;
  - le calcul des « heures ouvrées » exige un calendrier (jours fériés ivoiriens,
    paramétrable par entité) ;
  - la pièce dont la VNC change entre la soumission et la validation (dotation passée
    entre-temps) : le seuil est évalué à la soumission et figé dans l'instance — règle à
    confirmer par la MOA.
- Actions de suivi :
  - spécifier la grammaire des conditions (opérateurs autorisés, champs exposés) et la
    figer pour L1 ;
  - tests par propriétés sur la résolution des valideurs (délégation + séparation des
    tâches : jamais l'auteur) ;
  - implémenter le balayage de rattrapage des délais et l'alerte associée ;
  - livrer le calendrier des jours ouvrés par entité dans le référentiel ;
  - faire confirmer la règle « seuil figé à la soumission ».
