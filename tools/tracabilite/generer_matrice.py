"""Génère docs/00-pilotage/matrice-tracabilite.md.

Chaîne suivie : exigence (note de cadrage) ou règle (règles de gestion)
→ stories (spécifications) → tables (commentaires des migrations)
→ opérations API (x-stories de l'OpenAPI) → scénarios d'acceptation (Gherkin des stories).

Usage : python tools/tracabilite/generer_matrice.py
"""
from __future__ import annotations

import re
from collections import defaultdict
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DOCS = RACINE / "docs"
SORTIE = DOCS / "00-pilotage" / "matrice-tracabilite.md"

ID_EXIGENCE = re.compile(r"\b(?:EF|ENF)-[A-Z]+-\d{2}\b")
ID_REGLE = re.compile(r"\bRG-[A-Z]+-\d{2}\b|\bRG-T\d{2}\b")
ID_STORY = re.compile(r"\bUS-\d{3}\b")


def lire(chemin: Path) -> str:
    return chemin.read_text(encoding="utf-8")


def cellules(ligne: str) -> list[str]:
    return [c.strip() for c in ligne.strip().strip("|").split("|")]


def charger_exigences() -> dict[str, dict]:
    exigences: dict[str, dict] = {}
    for ligne in lire(DOCS / "01-cadrage" / "note-de-cadrage.md").splitlines():
        m = re.match(r"^\| ((?:EF|ENF)-[A-Z]+-\d{2}) \|", ligne)
        if not m or m.group(1) in exigences:
            continue
        c = cellules(ligne)
        prio = next((x for x in c[2:] if re.match(r"\**[MSCW]\b", x)), "—").strip("*")[:1]
        brut = c[-1]
        if "Q-07" in brut:
            lot = "L2"  # registre des décisions, Q-07 : MNT, AUTO, IMMO en lot 2
        elif "Garantie" in brut:
            lot = "Garantie"
        else:
            trouve = re.search(r"\b(L\d|W)\b", brut)
            lot = trouve.group(1) if trouve else "—"
        exigences[m.group(1)] = {"libelle": c[1], "prio": prio, "lot": lot}
    return exigences


def charger_regles(exigences: dict[str, dict]) -> dict[str, dict]:
    regles: dict[str, dict] = {}
    for ligne in lire(DOCS / "01-cadrage" / "note-de-cadrage.md").splitlines():
        m = re.match(r"^\| (RG-[A-Z]+-\d{2}|RG-T\d{2}) \|", ligne)
        if not m or m.group(1) in regles:
            continue
        c = cellules(ligne)
        lots = {exigences[e]["lot"] for e in ID_EXIGENCE.findall(c[2]) if e in exigences}
        lot = "L1" if "L1" in lots or not lots else sorted(lots)[0]
        regles[m.group(1)] = {"libelle": c[1], "prio": "—", "lot": lot}
    return regles


def charger_stories() -> dict[str, dict]:
    stories: dict[str, dict] = {}
    for fichier in sorted((DOCS / "03-specifications").glob("module-*.md")):
        texte = lire(fichier)
        parties = re.split(r"^## (US-\d{3}) — (.+)$", texte, flags=re.M)
        for i in range(1, len(parties), 3):
            us, titre, corps = parties[i], parties[i + 1].strip(), parties[i + 2]
            couvertes = re.search(r"^\| Exigences couvertes \| (.+) \|$", corps, flags=re.M)
            lot = re.search(r"^\| Lot \| (.+) \|$", corps, flags=re.M)
            stories[us] = {
                "titre": titre,
                "fichier": fichier.name,
                "exigences": set(ID_EXIGENCE.findall(couvertes.group(1))) if couvertes else set(),
                "regles": set(ID_REGLE.findall(corps)),
                "scenarios": len(re.findall(r"^\s*(?:Scénario|Plan du scénario)\s*:", corps, flags=re.M)),
                "lot": lot.group(1) if lot else "—",
            }
    return stories


def charger_tables() -> dict[str, set[str]]:
    tables: dict[str, set[str]] = {}
    motif = re.compile(r"COMMENT ON TABLE ([\w.]+) IS '((?:[^']|'')*)';", re.S)
    for fichier in sorted((RACINE / "db" / "migrations").glob("V*.sql")):
        for nom, commentaire in motif.findall(lire(fichier)):
            tables[nom] = set(ID_EXIGENCE.findall(commentaire)) | set(ID_REGLE.findall(commentaire)) | set(
                ID_STORY.findall(commentaire)
            )
    return tables


def charger_operations() -> dict[str, list[str]]:
    par_story: dict[str, list[str]] = defaultdict(list)
    chemin = methode = None
    for ligne in lire(RACINE / "packages" / "contracts" / "openapi.yaml").splitlines():
        if m := re.match(r"^  (/[^:]+):\s*$", ligne):
            chemin, methode = m.group(1), None
        elif m := re.match(r"^    (get|post|put|patch|delete):\s*$", ligne):
            methode = m.group(1).upper()
        elif chemin and methode and (m := re.match(r"^\s+x-stories:\s*\[(.*)\]", ligne)):
            for us in ID_STORY.findall(m.group(1)):
                par_story[us].append(f"{methode} {chemin.replace('/api/v1', '')}")
    return par_story


def mentions_documents(identifiant: str, corpus: dict[str, str]) -> list[str]:
    motif = re.compile(rf"\b{re.escape(identifiant)}\b")
    return [nom for nom, texte in corpus.items() if motif.search(texte)]


def abreger(elements: list[str], maximum: int) -> str:
    if not elements:
        return "—"
    tries = sorted(set(elements))
    texte = ", ".join(f"`{e}`" if "." in e or "/" in e else e for e in tries[:maximum])
    return texte + (f" (+{len(tries) - maximum})" if len(tries) > maximum else "")


def main() -> None:
    exigences = charger_exigences()
    regles = charger_regles(exigences)
    stories, tables, operations = charger_stories(), charger_tables(), charger_operations()
    corpus = {
        p.relative_to(DOCS).as_posix(): lire(p)
        for dossier in ("04-architecture", "07-securite")
        for p in (DOCS / dossier).rglob("*.md")
    }

    stories_de: dict[str, set[str]] = defaultdict(set)
    for us, s in stories.items():
        for e in s["exigences"] | s["regles"]:
            stories_de[e].add(us)

    def ligne(identifiant: str, info: dict) -> tuple[str, str]:
        us = sorted(stories_de.get(identifiant, set()))
        tabs = [t for t, refs in tables.items() if identifiant in refs or refs & set(us)]
        ops = sorted({o for u in us for o in operations.get(u, [])})
        scen = sum(stories[u]["scenarios"] for u in us)
        docs = mentions_documents(identifiant, corpus)
        if us and scen:
            statut = "Couverte"
        elif docs:
            statut = "Couverte (architecture / sécurité)"
        elif info["lot"] == "Garantie":
            statut = "Hors conception (garantie contractuelle)"
        elif info["lot"] in ("L2", "L3", "W"):
            statut = f"Hors L1 ({info['lot']})"
        else:
            statut = "**Non couverte**"
        libelle = info["libelle"] if len(info["libelle"]) <= 90 else info["libelle"][:87].rstrip() + "…"
        cols = [
            identifiant, libelle, info["prio"], info["lot"], abreger(us, 6), abreger(tabs, 4),
            str(len(ops)) if ops else "—", str(scen) if scen else "—", abreger(docs, 2), statut,
        ]
        return "| " + " | ".join(cols) + " |", statut

    entete = (
        "| ID | Libellé | Prio. | Lot | Stories | Tables | Opér. API | Scénarios | Autres preuves | Couverture |\n"
        "|----|---------|:-----:|:---:|---------|--------|:---------:|:---------:|----------------|------------|"
    )
    sections, bilans = [], {}
    for titre, ensemble, filtre in (
        ("Exigences fonctionnelles", exigences, lambda k: k.startswith("EF-")),
        ("Exigences non fonctionnelles", exigences, lambda k: k.startswith("ENF-")),
        ("Règles de gestion", regles, lambda k: True),
    ):
        lignes, compte = [], defaultdict(int)
        for k in sorted(filter(filtre, ensemble)):
            texte, statut = ligne(k, ensemble[k])
            lignes.append(texte)
            compte[statut.split(" (")[0].strip("*")] += 1
        bilans[titre] = (len(lignes), dict(compte))
        sections.append(f"## {titre}\n\n{entete}\n" + "\n".join(lignes))

    musts_l1 = [k for k, v in exigences.items() if v["prio"] == "M" and v["lot"] == "L1"]
    musts_ok = [k for k in musts_l1 if stories_de.get(k) or mentions_documents(k, corpus)]
    orphelines = sorted(us for us, s in stories.items() if not s["exigences"])
    sans_api = sorted(us for us in stories if us not in operations)

    resume = [
        "| Ensemble | Nombre | Répartition |",
        "|----------|-------:|-------------|",
    ]
    for titre, (n, compte) in bilans.items():
        resume.append(f"| {titre} | {n} | " + ", ".join(f"{k} : {v}" for k, v in sorted(compte.items())) + " |")

    contenu = f"""# Matrice de traçabilité — SIGP

| Champ | Valeur |
|-------|--------|
| Version | Générée par `tools/tracabilite/generer_matrice.py` — relancer le script, ne pas modifier à la main |
| Statut | Document **généré** : ne pas modifier à la main, relancer le script |
| Sources | Note de cadrage, règles de gestion, spécifications (`docs/03-specifications`), migrations (`db/migrations`), contrat OpenAPI, dossiers d'architecture et de sécurité |

## 0. Lecture

- **Stories** : stories dont le champ « Exigences couvertes » cite l'exigence (ou dont le texte
  applique la règle de gestion).
- **Tables** : tables dont le commentaire SQL cite l'exigence ou l'une de ces stories.
- **Opér. API** : nombre d'opérations OpenAPI dont `x-stories` cite l'une de ces stories.
- **Scénarios** : nombre de scénarios Gherkin des stories ; ils deviennent les tests
  d'acceptation automatisés (Cucumber / Playwright) — la colonne « test » de la méthode.
- **Autres preuves** : documents d'architecture ou de sécurité qui traitent l'exigence
  (exigences non fonctionnelles surtout).
- **Couverture** : « Couverte » si au moins une story avec scénarios ; « Hors L1 » pour
  les exigences des lots suivants ; « Non couverte » signale un trou à traiter.

## 1. Synthèse

{chr(10).join(resume)}

- Exigences **Must du lot 1** couvertes : **{len(musts_ok)} / {len(musts_l1)}**.
- Stories sans exigence citée : {", ".join(orphelines) if orphelines else "aucune"}.
- Stories sans opération API : {", ".join(sans_api) if sans_api else "aucune"}.

""" + "\n\n".join(f"## {i + 2}. {s[3:]}" for i, s in enumerate(sections)) + "\n"
    SORTIE.write_text(contenu, encoding="utf-8")
    print(f"{SORTIE.relative_to(RACINE)} : Must L1 {len(musts_ok)}/{len(musts_l1)}")
    for titre, (n, compte) in bilans.items():
        print(f"  {titre} : {n} {compte}")
    print(f"  stories {len(stories)}, sans exigence {orphelines}, sans API {sans_api}")


if __name__ == "__main__":
    main()
