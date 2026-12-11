# Parcours de démonstration SIGP

Compte conseillé : `k.traore` / `Patrimoine-Dev-2026` (directeur du patrimoine).  
Front : http://localhost:5173 — API : http://localhost:3300

## Prérequis

1. `docker compose -f infra/docker-compose.yml up -d`
2. `cp apps/api/.env.exemple apps/api/.env` puis `pnpm --filter @sigp/api dev` et `pnpm --filter @sigp/web dev`
3. Première connexion éventuelle : jeton démo `SIGP-INIT-DEV` (si demandé ; **refusé si `NODE_ENV=production`**, sauf `SIGP_AUTORISER_JETON_DEMO=true`)

## Enchaînement (≈ 15 min)

| Étape | Menu | Action |
|------:|------|--------|
| 1 | Tableau de bord | Vérifier l’entité de travail et les alertes |
| 2 | Patrimoine → Biens | Consulter un bien EN_SERVICE |
| 3 | Opérations → Assurances → Polices | Créer / lister une police rattachée à des biens |
| 4 | Assurances → Sinistres | Déclarer un sinistre lié à un bien |
| 5 | Flotte → Parc auto | Consulter / créer une fiche véhicule |
| 6 | Flotte → Missions | Demander une réservation (statut `DEMANDEE`) |
| 7 | (autre compte valideur) | Valider la mission (`exploitation-vehicule:valider`, SoD) |
| 8 | Immobilier → Immeubles | Consulter fiches / occupations / baux |
| 9 | Maintenance → GMAO | Lister OT / indicateurs |
| 10 | Finances | Exercices / valorisation (lecture) |

## Comptes

| Identifiant | Rôle |
|-------------|------|
| `k.traore` | Directeur du patrimoine |
| `a.bamba` | Gestionnaire patrimoine |
| `m.ouedraogo` | Directrice financière |
| `f.konate` | Administratrice fonctionnelle |
| `admin.kone` | Administrateur système |

Mot de passe commun : `Patrimoine-Dev-2026`.

## Sécurité démo (ne pas reproduire en prod)

- `SIGP_ANTIVIRUS_BYPASS=1` ignoré si `NODE_ENV=production`
- Liens document signés : `exp` + `sig` (TTL 5 min) ; secret `SIGP_TELECHARGEMENT_SECRET`
