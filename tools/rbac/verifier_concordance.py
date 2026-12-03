"""Vérifie que chaque `x-permission` du contrat OpenAPI existe dans le catalogue de la matrice RBAC.

La matrice (`docs/07-securite/matrice-rbac.md`, §4, avant « ## 5. ») est la référence.
`authentifie` et `public` sont admises : elles ne sont pas des permissions du catalogue.
Une permission du catalogue qu'aucune opération n'utilise est signalée, sans faire échouer le contrôle.

Usage : python tools/rbac/verifier_concordance.py
Code de sortie 1 si une opération cite une permission inconnue, avec la liste opération + permission.
"""
import re
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
MATRICE = RACINE / "docs" / "07-securite" / "matrice-rbac.md"
CONTRAT = RACINE / "packages" / "contracts" / "openapi.yaml"
ADMISES = {"authentifie", "public"}
CODE = re.compile(r"[a-z0-9-]+:[a-z0-9-]+")


def catalogue() -> set[str]:
    texte = MATRICE.read_text(encoding="utf-8").split("## 5.")[0]
    return set(re.findall(r"^\| \d{3} \| `([a-z0-9-]+:[a-z0-9-]+)` \|", texte, re.M))


def operations() -> list[tuple[str, str, str]]:
    """(operationId, route, valeur x-permission) dans l'ordre du contrat."""
    trouvees = []
    chemin = operation = None
    for ligne in CONTRAT.read_text(encoding="utf-8").splitlines():
        if m := re.match(r"^  (/.+):$", ligne):
            chemin = m.group(1)
        elif m := re.match(r"^      operationId: (\S+)", ligne):
            operation = m.group(1)
        elif m := re.match(r"^      x-permission: (.+)", ligne):
            trouvees.append((operation or "?", chemin or "?", m.group(1).strip()))
    return trouvees


def main() -> int:
    connues = catalogue()
    if len(connues) != 148:
        print(f"Catalogue inattendu : {len(connues)} permissions lues, 148 attendues.", file=sys.stderr)
        return 1
    ecarts = []
    utilisees = set()
    for operation, route, valeur in operations():
        codes = CODE.findall(valeur)
        if not codes and valeur not in ADMISES:
            ecarts.append((operation, route, valeur))
            continue
        for code in codes:
            if code in ADMISES:
                continue
            if code not in connues:
                ecarts.append((operation, route, code))
            else:
                utilisees.add(code)
    if ecarts:
        print(
            f"Concordance RBAC : {len(ecarts)} permission(s) du contrat absente(s) "
            "du catalogue (§4 de la matrice).",
            file=sys.stderr,
        )
        for operation, route, code in ecarts:
            print(f"- {operation} {route} : {code}", file=sys.stderr)
        return 1
    inutilisées = sorted(connues - utilisees)
    print(f"Concordance RBAC : conforme ({len(utilisees)} permissions du catalogue citées).")
    print(f"{len(inutilisées)} permission(s) du catalogue sans opération dans le contrat :")
    for code in inutilisées:
        print(f"- {code}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
