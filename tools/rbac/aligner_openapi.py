"""Aligne les `x-permission` du contrat OpenAPI sur la matrice RBAC (référence).

Correspondance par code, avec des exceptions par operationId quand un même code du contrat
couvre plusieurs permissions de la matrice. Réécrit aussi la mention `Permission : ...`
de la description de l'opération.

Appliqué le 01/12/2026. Les affinages postérieurs (tâches, délégations, clôture mensuelle,
QR de local, déverrouillage, paquet hors ligne) sont décrits dans
`docs/07-securite/concordance-permissions-api.md`. Relancer ce script ne les défait pas :
il ne remplace que les codes d'origine encore présents. Usage : python tools/rbac/aligner_openapi.py
"""
import re
from pathlib import Path

CONTRAT = Path(__file__).resolve().parents[2] / "packages" / "contracts" / "openapi.yaml"

# Un code du contrat -> un code de la matrice.
CORRESPONDANCE = {
    "amortissement:lire": "plan-amortissement:lire",
    "amortissement:modifier": "plan-amortissement:simuler",
    "amortissement:simuler": "plan-amortissement:simuler",
    "amortissement:valider": "parametre-comptable:valider",
    "attestation:creer": "attestation:demander",
    "attribut:gerer": "attribut-dynamique:gerer",
    "audit:verifier": "audit:verifier-integrite",
    "bien:composer": "composant:rattacher",
    "bien:corriger": "correction-acquisition:creer",
    "bien:eclater": "eclatement:creer",
    "bien:etiqueter": "etiquette:confirmer",
    "bien:valider": "correction-acquisition:valider",
    "categorie:valider-comptable": "parametre-comptable:valider",
    "circuit:approuver": "circuit:valider",
    "circuit:gerer": "circuit:modifier",
    "commission:gerer": "avis-reforme:emettre",
    "compte-bi:approuver": "attribution:approuver",
    "compte-bi:gerer": "parametre-technique:modifier",
    # delegation:lire et tache:* ne se projettent pas sur un code du catalogue :
    # listerDelegations et les opérations /taches sont en `authentifie`
    # (matrice §4.H ; voir concordance-permissions-api.md).
    "dotation:lancer": "traitement-dotation:creer",
    "dotation:valider": "traitement-dotation:valider",
    "exercice:cloturer": "cloture-exercice:creer",
    "exercice:rouvrir": "reouverture:creer",
    "exercice:valider-cloture": "cloture-exercice:valider",
    "export-comptable:generer": "ecriture:generer",
    "export-comptable:valider": "export-comptable:transmettre",
    "export-donnees:approuver": "export-reversibilite:valider",
    "export-donnees:reversibilite": "export-reversibilite:creer",
    "immobilisation-en-cours:lire": "bien:lire",
    "import:lancer": "import-referentiel:executer",
    "inventaire:arbitrer": "synchronisation:arbitrer",
    "inventaire:compter": "constat:saisir",
    "inventaire:gerer": "campagne:creer",
    "inventaire:lire": "campagne:lire",
    "inventaire:ouvrir": "campagne:ouvrir",
    "inventaire:traiter-ecarts": "ecart:traiter",
    "inventaire:valider": "campagne:cloturer",
    "liste-valeurs:gerer": "liste-valeur:gerer",
    "modele-document:approuver": "circuit:valider",
    "mouvement:annuler": "piece-mouvement:annuler",
    "mouvement:creer": "piece-mouvement:creer",
    "mouvement:expedier": "piece-mouvement:expedier",
    "mouvement:lire": "piece-mouvement:lire",
    "mouvement:receptionner": "piece-mouvement:receptionner",
    "mouvement:signer": "piece-mouvement:signer",
    "mouvement:valider": "piece-mouvement:valider",
    "notification:superviser": "audit:lire",
    "parametre-entite:valider": "parametre-comptable:valider",
    "perte:declarer": "perte-vol:declarer",
    "perte:lever-imputation": "perte-vol:qualifier",
    "perte:qualifier": "perte-vol:qualifier",
    "profil:approuver": "attribution:approuver",
    "profil:attribuer": "attribution:creer",
    "profil:gerer": "profil:administrer",
    "rapport:bi": "rapport:construire",
    "rapport:personnaliser": "rapport:construire",
    "rapport:produire": "etat:produire",
    "rapprochement-comptable:gerer": "rapprochement-comptable:executer",
    "rapprochement-comptable:valider": "rapprochement-comptable:executer",
    "reprise:gerer": "reprise:executer",
    "reprise:valider": "reprise:valider-totaux",
    "schema-comptable:gerer": "schema-comptable:modifier",
    "schema-comptable:valider": "parametre-comptable:valider",
    "sortie:approuver": "pv-reforme:approuver",
    "sortie:examiner": "avis-reforme:emettre",
    "sortie:lire": "dossier-sortie:lire",
    "sortie:proposer": "dossier-sortie:creer",
    "sortie:valider-execution": "sortie:valider",
    "tableau-de-bord:lire": "tableau-bord:lire",
    "terminal:revoquer": "utilisateur:suspendre",
    "utilisateur:modifier": "utilisateur:creer",
    "valorisation:creer": "operation-valorisation:creer",
    "valorisation:lire": "bien:lire-valorisation",
    "valorisation:valider": "operation-valorisation:valider",
}

# L'opération prime sur le code : un même code du contrat se répartit sur plusieurs permissions.
PAR_OPERATION = {
    "listerStructures": "structure:lire", "lireStructure": "structure:lire",
    "listerLocalisations": "localisation:lire", "lireLocalisation": "localisation:lire",
    "listerCategories": "categorie:lire", "lireCategorie": "categorie:lire",
    "listerAttributsCategorie": "categorie:lire",
    "listerFournisseurs": "fournisseur:lire", "lireFournisseur": "fournisseur:lire",
    "listerMarques": "fournisseur:lire", "lireMarque": "fournisseur:lire",
    "listerModeles": "fournisseur:lire", "lireModele": "fournisseur:lire",
    "listerValeursReferentiel": "categorie:lire",
    "listerTauxChange": "parametre-entite:lire",
    "imprimerEtiquettes": "etiquette:imprimer",
    "confirmerEtiquetage": "etiquette:confirmer", "confirmerEtiquetagesParLot": "etiquette:confirmer",
    "rattacherComposant": "composant:rattacher", "detacherComposant": "composant:rattacher",
    "creerDecomposition": "decomposition:creer", "soumettreDecomposition": "decomposition:creer",
    "validerDecomposition": "decomposition:valider", "rejeterDecomposition": "decomposition:valider",
    "validerCorrectionAcquisition": "correction-acquisition:valider",
    "rejeterCorrectionAcquisition": "correction-acquisition:valider",
    "creerEclatement": "eclatement:creer", "soumettreEclatement": "eclatement:creer",
    "validerEclatement": "eclatement:valider", "rejeterEclatement": "eclatement:valider",
    "renvoyerEclatement": "eclatement:valider",
    "validerReouverture": "reouverture:valider", "rejeterReouverture": "reouverture:valider",
    "listerReprises": "reprise:lire", "lireReprise": "reprise:lire", "lireRapportReprise": "reprise:lire",
    "cloturerRepriseEntite": "reprise:autoriser-chargement",
}


def transformer(bloc: list[str]) -> list[str]:
    operation = next((m.group(1) for l in bloc if (m := re.match(r"^      operationId: (\S+)", l))), None)
    trouvee = next((m for l in bloc if (m := re.match(r"^(      x-permission: )(.+)", l))), None)
    if not operation or not trouvee:
        return bloc
    permission = trouvee.group(2)
    codes = re.findall(r"[a-z0-9-]+:[a-z0-9-]+", permission)
    if operation in PAR_OPERATION:
        remplaces = {code: PAR_OPERATION[operation] for code in codes}
    else:
        remplaces = {code: CORRESPONDANCE[code] for code in codes if code in CORRESPONDANCE}
    if not remplaces:
        return bloc
    nouvelle_permission = permission
    for ancien, cible in remplaces.items():
        nouvelle_permission = nouvelle_permission.replace(ancien, cible)
    resultat = []
    for ligne in bloc:
        if ligne.startswith("      x-permission: "):
            resultat.append(f"      x-permission: {nouvelle_permission}")
        else:
            for ancien, cible in remplaces.items():
                ligne = ligne.replace(f"`{ancien}`", f"`{cible}`")
            resultat.append(ligne)
    return resultat


def main() -> None:
    lignes = CONTRAT.read_text(encoding="utf-8").splitlines(keepends=True)
    sortie, bloc = [], []
    modifies = 0

    def vider() -> None:
        nonlocal bloc, modifies
        if bloc:
            nouveau = transformer([l.rstrip("\n") for l in bloc])
            if nouveau != [l.rstrip("\n") for l in bloc]:
                modifies += 1
            sortie.extend(l + "\n" for l in nouveau)
            bloc = []

    for ligne in lignes:
        if re.match(r"^    (get|post|put|patch|delete):", ligne):
            vider()
        if bloc or re.match(r"^    (get|post|put|patch|delete):", ligne):
            bloc.append(ligne if ligne.endswith("\n") else ligne + "\n")
        else:
            sortie.append(ligne if ligne.endswith("\n") else ligne + "\n")
    vider()
    CONTRAT.write_text("".join(sortie), encoding="utf-8")
    print(f"{modifies} opérations alignées")


if __name__ == "__main__":
    main()
