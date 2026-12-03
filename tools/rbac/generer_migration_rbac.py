"""Génère db/migrations/V015__profils_permissions_predefinis.sql depuis docs/07-securite/matrice-rbac.md.

La matrice RBAC est la source : rôles (§2.1), catalogue des permissions (§4) et matrice
permission × rôle (§5). Relancer le script après toute modification de la matrice, puis
créer une nouvelle migration si V015 est déjà appliquée en production.

Usage : python tools/rbac/generer_migration_rbac.py
"""
from __future__ import annotations

import re
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
MATRICE = RACINE / "docs" / "07-securite" / "matrice-rbac.md"
SORTIE = RACINE / "db" / "migrations" / "V015__profils_permissions_predefinis.sql"

SYSTEME = "00000000-0000-0000-0000-000000000000"
EXPOSANTS = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")
ABREVIATIONS = ["ASY", "AFO", "DIR", "DPA", "GES", "DAF", "CPT", "CHS", "MNT", "PAU", "INV", "SUP", "COM", "DET", "AUD"]


def sql(texte: str | None) -> str:
    return "NULL" if texte is None else "'" + texte.replace("'", "''") + "'"


def cellules(ligne: str) -> list[str]:
    return [c.strip() for c in ligne.strip().strip("|").split("|")]


def main() -> None:
    lignes = MATRICE.read_text(encoding="utf-8").splitlines()
    debut_matrice = next(i for i, l in enumerate(lignes) if l.startswith("## 5."))

    roles: list[dict] = []
    for l in lignes:
        if m := re.match(r"^\| `([A-Z_]+)` \| ", l):
            c = cellules(l)
            if len(c) == 8:
                roles.append({"code": m.group(1), "libelle": c[1], "sensible": c[6].startswith("Oui")})
    correspondance = dict(zip(ABREVIATIONS, (r["code"] for r in roles), strict=True))

    catalogue, attributions = [], []
    for i, l in enumerate(lignes):
        m = re.match(r"^\| (\d{3}) \| `([a-z-]+):([a-z-]+)` \|", l)
        if not m:
            continue
        c = cellules(l)
        if i < debut_matrice:
            # « S2 au-delà de 10 000 lignes » : la condition est appliquée par le cas d'usage
            sens = sorted(set(re.findall(r"\bS[12]\b", c[5])))
            # « L1 (prêt : L2) », « L1 / L2 » : la permission existe dès le premier lot cité
            lot = re.search(r"L\d", c[6])
            c[6] = lot.group(0) if lot else "L1"
            catalogue.append(
                {"numero": m.group(1), "objet": m.group(2), "action": m.group(3), "libelle": c[2],
                 "portee": None if c[4] in ("—", "") else c[4], "sensibilite": sens, "lot": c[6]}
            )
        else:
            for abrev, valeur in zip(ABREVIATIONS, c[2:17], strict=True):
                if valeur == "—":
                    continue
                note = re.search(r"[⁰¹²³⁴⁵⁶⁷⁸⁹]+", valeur)
                symbole = re.sub(r"[⁰¹²³⁴⁵⁶⁷⁸⁹]+", "", valeur).strip()
                attributions.append(
                    {"numero": m.group(1), "role": correspondance[abrev],
                     "qualificatif": None if symbole == "●" else symbole,
                     "note": int(note.group(0).translate(EXPOSANTS)) if note else None}
                )

    assert len(roles) == 15, f"15 rôles attendus, {len(roles)} trouvés"
    numeros = {p["numero"] for p in catalogue}
    assert len(numeros) == len(catalogue), "numéros de permission en double dans le catalogue"
    inconnus = {a["numero"] for a in attributions} - numeros
    assert not inconnus, f"permissions de la matrice absentes du catalogue : {sorted(inconnus)}"

    out = [
        "-- =============================================================================",
        "-- SIGP — V015 : profils prédéfinis et catalogue des permissions",
        "-- GÉNÉRÉ par tools/rbac/generer_migration_rbac.py depuis docs/07-securite/matrice-rbac.md",
        "-- (§2.1 rôles, §4 catalogue, §5 matrice) — ne pas modifier à la main.",
        "-- Décision D-19 : la permission suit la convention objet:action de la matrice RBAC ;",
        "-- les 9 actions du CDC F-ADM-02 restent le vocabulaire de présentation (matrice §0).",
        "-- =============================================================================",
        "",
        "ALTER TABLE identite.permission DROP CONSTRAINT IF EXISTS permission_action_check;",
        "ALTER TABLE identite.permission DROP COLUMN delegable;",
        "ALTER TABLE identite.permission",
        "    ADD COLUMN delegable boolean GENERATED ALWAYS AS (action IN ('valider', 'approuver')) STORED,",
        "    ADD COLUMN code text GENERATED ALWAYS AS (objet || ':' || action) STORED,",
        "    ADD COLUMN numero char(3),",
        "    ADD COLUMN portee text,",
        "    ADD COLUMN sensibilite text[] NOT NULL DEFAULT '{}',",
        "    ADD COLUMN lot text NOT NULL DEFAULT 'L1' CHECK (lot IN ('L1', 'L2', 'L3')),",
        "    ADD CONSTRAINT ck_permission_objet CHECK (objet ~ '^[a-z]+(-[a-z]+)*$'),",
        "    ADD CONSTRAINT ck_permission_action CHECK (action ~ '^[a-z]+(-[a-z]+)*$'),",
        "    ADD CONSTRAINT ck_permission_sensibilite CHECK (sensibilite <@ ARRAY['S1', 'S2']),",
        "    ADD CONSTRAINT ux_permission_numero UNIQUE (numero);",
        "CREATE UNIQUE INDEX ux_permission_code ON identite.permission (code);",
        "COMMENT ON TABLE identite.permission IS 'Permission atomique objet:action (matrice RBAC §0, §4 ; F-ADM-02). "
        "S1 = MFA et attribution soumise à approbation (Q-46) ; S2 = ré-authentification de moins de 5 minutes. "
        "Seules valider / approuver sont délégables (US-004).';",
        "",
        "ALTER TABLE identite.profil_permission",
        "    ADD COLUMN qualificatif text CHECK (qualificatif IN ('$', 'St', 'St $', 'P', 'Z', 'G', 'v', 'T', 'H')),",
        "    ADD COLUMN note smallint;",
        "COMMENT ON COLUMN identite.profil_permission.qualificatif IS 'Restriction du droit (matrice RBAC §5) : "
        "$ seuil de montant, St structures de l''attribution, P soi-même, Z objets désignés, G niveau groupe, "
        "v véhicules, T volet technique, H hérité de l''objet rattaché ; NULL = tout le périmètre de l''attribution.';",
        "COMMENT ON COLUMN identite.profil_permission.note IS 'Renvoi aux notes sous la matrice RBAC §5.';",
        "",
        "INSERT INTO identite.profil (code, libelle, predefini, sensible, administration_systeme, cree_par) VALUES",
    ]
    out.append(",\n".join(
        f"    ({sql(r['code'])}, {sql(r['libelle'])}, true, {str(r['sensible']).lower()}, "
        f"{str(r['code'] == 'ADMIN_SYSTEME').lower()}, '{SYSTEME}')" for r in roles
    ) + ";")
    out += ["", "INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par) VALUES"]
    out.append(",\n".join(
        f"    ('{p['numero']}', {sql(p['objet'])}, {sql(p['action'])}, {sql(p['libelle'])}, {sql(p['portee'])}, "
        f"ARRAY[{', '.join(sql(s) for s in p['sensibilite'])}]::text[], {sql(p['lot'])}, '{SYSTEME}')"
        for p in catalogue
    ) + ";")
    out += [
        "",
        "INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)",
        "SELECT pr.id, pe.id, v.qualificatif, v.note, '" + SYSTEME + "'::uuid",
        "FROM (VALUES",
    ]
    out.append(",\n".join(
        f"    ({sql(a['role'])}, '{a['numero']}', {sql(a['qualificatif'])}, {a['note'] if a['note'] else 'NULL'}::smallint)"
        for a in attributions
    ))
    out += [
        ") AS v (profil, numero, qualificatif, note)",
        "JOIN identite.profil pr ON pr.code = v.profil",
        "JOIN identite.permission pe ON pe.numero = v.numero;",
        "",
        "COMMENT ON TABLE identite.profil IS 'Profil = ensemble de permissions (F-ADM-02, US-003). 15 profils prédéfinis "
        "livrés par V015 (matrice RBAC §2.1), dupliquables non modifiables ; profils personnalisés par l''administrateur fonctionnel.';",
        "",
    ]
    SORTIE.write_text("\n".join(out), encoding="utf-8")
    print(f"{SORTIE.relative_to(RACINE)} : {len(roles)} profils, {len(catalogue)} permissions, {len(attributions)} attributions")


if __name__ == "__main__":
    main()
