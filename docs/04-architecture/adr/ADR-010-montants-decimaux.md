# ADR-010 — Montants en décimaux exacts (`decimal.js`, `NUMERIC`, chaînes dans l'API)

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | EF-CPT-01, EF-CPT-02, EF-CPT-03, EF-CPT-04, EF-CPT-05, EF-CPT-07, EF-CPT-09, EF-ENT-01, EF-ENT-02, ENF-API-01 |

## Contexte

Le SIGP calcule des amortissements (linéaire, dégressif, unités d'œuvre, composants,
prorata — EF-CPT-01) sur plusieurs plans (EF-CPT-02, EF-ENT-02), des dépréciations et
réévaluations (EF-CPT-03), des plus ou moins-values (EF-CPT-04), des écritures
exportées vers l'ERP (EF-CPT-05) et rapprochées de la balance générale (EF-CPT-09).
Le moindre écart d'un franc rend le tableau des immobilisations (EF-CPT-07) faux face
au commissaire aux comptes.

Décisions applicables (Q-03, RG-T05, RG-CPT-02, Q-24) : stockage `NUMERIC(18,2)` ;
arrondi selon la devise (0 décimale en XOF, 2 en EUR / USD) en mode « demi
supérieur », à chaque ligne d'amortissement ; la dernière dotation absorbe l'écart et
ramène la VNC exactement à la valeur résiduelle ; mode d'arrondi = paramètre d'entité ;
parité fixe EUR/XOF 655,957. Or le type `number` de JavaScript (IEEE 754 double) ne
représente pas exactement 0,1 et perd la précision au-delà de 2⁵³.

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — `number` JavaScript + arrondi à l'affichage | Aucun effort | Erreurs d'arrondi cumulées sur 500 000 biens × N périodes ; écarts au rapprochement ; non conforme | Rédhibitoire |
| B — Entiers en unités mineures (`bigint`, centimes) | Exact ; rapide | Échelle différente selon la devise (XOF 0, EUR 2) ; divisions (prorata, coefficients, taux) nécessitant tout de même une arithmétique décimale intermédiaire ; conversions source d'erreurs | Modéré |
| C — `decimal.js` côté code, `NUMERIC` en base, **chaînes décimales** dans l'API (JSON) et le JSON des attributs | Exact de bout en bout ; mode d'arrondi explicite et paramétrable ; aligné sur `NUMERIC` PostgreSQL | Plus lent que `number` ; discipline nécessaire (interdire `Number()` / `parseFloat` sur un montant) | Faible |

## Décision

**Option C retenue** (D-10).

- **Objet valeur `Montant`** dans `packages/shared-kernel` : encapsule un `Decimal`
  (`decimal.js` 10.x) et un code devise ISO 4217 ; opérations `ajouter`, `soustraire`,
  `multiplier(Decimal)`, `repartir(n)` (répartition sans perte, écart sur la dernière
  part — Q-31), `arrondir(regle)` ; addition de devises différentes interdite
  (erreur métier).
- **Contexte de calcul isolé** : `const D = Decimal.clone({ precision: 40, rounding:
  Decimal.ROUND_HALF_UP })` ; jamais de modification de la configuration globale. Les
  calculs intermédiaires (prorata jours réels, coefficients dégressifs, taux) restent
  en précision pleine ; l'arrondi à l'échelle de la devise (`toDecimalPlaces(0 | 2,
  mode)`) n'intervient **qu'à chaque ligne d'amortissement** et à chaque écriture, selon
  le mode paramétré pour l'entité (Q-03) ; la dernière dotation est calculée par
  différence (RG-CPT-02).
- **Base** : montants `NUMERIC(18,2)` (Q-03) avec contrainte `CHECK` d'échelle par
  devise de l'entité (montants XOF à partie décimale nulle) ; agrégations SQL
  (`SUM`) exactes en `NUMERIC`. Le pilote `pg` restitue les `NUMERIC` en **chaîne** :
  aucun analyseur de type ne les convertit en `number`.
- **API** : montants sérialisés en chaînes (`"1250000"`, `"1530.45"`) ; OpenAPI
  `type: string`, `format: decimal`, motif `^-?\d{1,16}(\.\d{1,2})?$` ; accompagnés du
  code devise.
- **Web / mobile** : saisie et affichage sans conversion en `number` ; formatage par
  `Intl.NumberFormat('fr-FR')` alimenté par la chaîne décimale.
- **Contrôles** : règle ESLint personnalisée interdisant `Number(`, `parseFloat(`, `+x`
  et les opérateurs arithmétiques sur les types `Montant` / chaînes décimales ; tests
  par propriétés (`fast-check`) : somme des dotations = base amortissable − valeur
  résiduelle, au franc près, pour toute combinaison de paramètres.

Justification : l'option C garantit l'exactitude exigée par EF-CPT-01 à EF-CPT-09, rend
le mode d'arrondi paramétrable par entité (Q-03) et évite la double gestion d'échelles
de l'option B.

## Conséquences

- Positives :
  - aucune erreur d'arrondi flottant, de la saisie à l'export ERP ;
  - le moteur d'amortissement reste déterministe (mêmes entrées ⇒ mêmes lignes, §6.3) ;
  - même représentation dans le web, le mobile, l'API et la base.
- Négatives / dette acceptée :
  - `decimal.js` est 10 à 50 fois plus lent que `number` : à surveiller sur le calcul
    annuel de 500 000 biens × 2 plans (ENF-PERF-04) ; le parallélisme par lots de
    5 000 biens doit suffire ;
  - **sémantique de « demi supérieur » pour les montants négatifs** (reprises de
    dépréciation, régularisations) : `ROUND_HALF_UP` de `decimal.js` et `round()` de
    PostgreSQL arrondissent « en s'éloignant de zéro » (−2,5 → −3), alors qu'une lecture
    littérale « vers le haut » donnerait −2 (`ROUND_HALF_CEIL`) ; à faire confirmer par
    la DAF ;
  - `NUMERIC(18,2)` ne convient pas aux grandeurs non monétaires : taux de change (la
    parité EUR/XOF 655,957 a 3 décimales), coefficients, unités d'œuvre exigent leurs
    propres types ;
  - les outils BI peuvent convertir les `NUMERIC` en flottants à l'import : les vues du
    schéma `reporting` restent la référence.
- Actions de suivi :
  - faire confirmer par la DAF le mode d'arrondi des montants négatifs et l'inscrire
    comme valeur du paramètre d'entité (avant recette, cf. Q-03) ;
  - fixer les types des grandeurs non monétaires : taux de change `NUMERIC(20,10)`,
    coefficients `NUMERIC(6,4)`, unités d'œuvre `NUMERIC(18,4)` (dictionnaire de
    données) ;
  - livrer la règle ESLint et la suite de tests par propriétés dès le premier sprint
    du module `comptabilite` ;
  - mesurer le coût CPU de `decimal.js` dans le test ENF-PERF-04.
