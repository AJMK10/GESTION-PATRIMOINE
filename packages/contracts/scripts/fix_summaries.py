from __future__ import annotations

import re
from pathlib import Path

chemin = Path(__file__).resolve().parents[1] / "openapi.yaml"
text = chemin.read_text(encoding="utf-8")

summaries = {
    "listerPolicesAssurance": "Lister les polices d'assurance",
    "creerPoliceAssurance": "Creer une police d'assurance",
    "listerFichesVehicule": "Lister les fiches vehicule",
    "creerFicheVehicule": "Creer une fiche vehicule",
    "listerBaux": "Lister les baux",
    "creerBail": "Creer un bail",
    "listerPiecesMro": "Lister les pieces MRO",
    "creerPieceMro": "Creer une piece MRO",
    "consommerPieceMro": "Consommer une piece MRO",
    "listerDemandesEquipement": "Lister les demandes d'equipement",
    "creerDemandeEquipement": "Creer une demande d'equipement",
    "validerDemandeEquipement": "Valider une demande d'equipement",
    "listerPretsBiens": "Lister les prets de biens",
    "creerPretBien": "Creer un pret de bien",
    "retournerPretBien": "Enregistrer le retour d'un pret",
}


def ensure(contenu: str, oid: str, sm: str) -> tuple[str, str]:
    if re.search(rf"operationId: {re.escape(oid)}\n      summary:", contenu):
        return contenu, "has"
    pat = re.compile(rf"(operationId: {re.escape(oid)}\n)(      (?!summary:))")
    if not pat.search(contenu):
        return contenu, "missing-pattern"
    return pat.sub(rf"\1      summary: {sm}\n\2", contenu, count=1), "added"


for oid, sm in summaries.items():
    text, statut = ensure(text, oid, sm)
    print(oid, statut)

chemin.write_text(text, encoding="utf-8")
