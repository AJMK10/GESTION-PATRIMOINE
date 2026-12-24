import { Inject, Injectable } from '@nestjs/common';
import type { DefinitionEtat } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import {
  calculerNote3A,
  calculerNote3C,
  calculerNote3D,
  type LigneBienLiasse,
  note3ACsv,
  note3CCsv,
  note3DCsv,
} from './liasse-fiscale.js';

const CATALOGUE: DefinitionEtat[] = [
  {
    code: 'E01',
    libelle: 'Registre des biens',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [{ nom: 'statut', type: 'texte', obligatoire: false }],
    asynchrone: false,
  },
  {
    code: 'E02',
    libelle: 'Tableau des immobilisations et des amortissements',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'exercice', type: 'entier', obligatoire: true },
      { nom: 'plan', type: 'texte', obligatoire: false },
    ],
    asynchrone: true,
  },
  {
    code: 'E03',
    libelle: "Tableau d'amortissement d'un bien",
    formats: ['CSV', 'PDF'],
    parametres: [{ nom: 'bienId', type: 'uuid', obligatoire: true }],
    asynchrone: false,
  },
  {
    code: 'E04',
    libelle: 'Dotations par compte et centre de coût',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'exercice', type: 'entier', obligatoire: true },
      { nom: 'plan', type: 'texte', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E05',
    libelle: 'Acquisitions et entrées',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'du', type: 'date', obligatoire: false },
      { nom: 'au', type: 'date', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E06',
    libelle: 'Sorties et résultats de cession',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'du', type: 'date', obligatoire: false },
      { nom: 'au', type: 'date', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E07',
    libelle: 'Biens par localisation / local',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [{ nom: 'localisationId', type: 'uuid', obligatoire: false }],
    asynchrone: false,
  },
  {
    code: 'E08',
    libelle: 'Biens par détenteur',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [{ nom: 'detenteurId', type: 'uuid', obligatoire: false }],
    asynchrone: false,
  },
  {
    code: 'E09',
    libelle: "Écarts d'inventaire",
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [{ nom: 'campagneId', type: 'uuid', obligatoire: false }],
    asynchrone: false,
  },
  {
    code: 'E10',
    libelle: 'Biens totalement amortis encore en service',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E11',
    libelle: 'Ordres de travail / interventions',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'du', type: 'date', obligatoire: false },
      { nom: 'au', type: 'date', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E12',
    libelle: 'Coûts de maintenance et TCO par bien',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E13',
    libelle: 'Consommation carburant par véhicule',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E14',
    libelle: 'Livre-journal et grand livre des matières (public)',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E15',
    libelle: 'Compte de gestion-matières (public)',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [{ nom: 'exercice', type: 'entier', obligatoire: false }],
    asynchrone: false,
  },
  {
    code: 'E16',
    libelle: 'Patrimoine par source de financement / bailleur',
    formats: ['CSV', 'XLSX'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E17',
    libelle: "Synthèse d'exploitation (OT / conformité / plans)",
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [],
    asynchrone: false,
  },
  {
    code: 'E18',
    libelle: "Piste d'audit filtrée",
    formats: ['CSV', 'XLSX'],
    parametres: [
      { nom: 'du', type: 'date', obligatoire: false },
      { nom: 'au', type: 'date', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E19',
    libelle: 'Liasse SYSCOHADA — Note 3A : immobilisations brutes',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'exercice', type: 'entier', obligatoire: true },
      { nom: 'plan', type: 'texte', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E20',
    libelle: 'Liasse SYSCOHADA — Note 3C : amortissements',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'exercice', type: 'entier', obligatoire: true },
      { nom: 'plan', type: 'texte', obligatoire: false },
    ],
    asynchrone: false,
  },
  {
    code: 'E21',
    libelle: 'Liasse SYSCOHADA — Note 3D : plus et moins-values de cession',
    formats: ['CSV', 'XLSX', 'PDF'],
    parametres: [
      { nom: 'exercice', type: 'entier', obligatoire: true },
      { nom: 'plan', type: 'texte', obligatoire: false },
    ],
    asynchrone: false,
  },
];

const PLANS_LIASSE = ['COMPTABLE', 'FISCAL'] as const;

/** États standards (US-101 T1). */
@Injectable()
export class RapportsService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  lister(): DefinitionEtat[] {
    return CATALOGUE;
  }

  async produireE01Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        statut: string;
        nature: string;
        valeur_origine: string;
        date_acquisition: Date;
      }>(
        `SELECT code_bien, libelle, statut, nature, valeur_origine::text, date_acquisition
         FROM patrimoine.bien
         WHERE entite_id = $1
         ORDER BY code_bien
         LIMIT 10000`,
        [entiteId],
      );
      const lignes = [
        'code_bien;libelle;statut;nature;valeur_origine;date_acquisition',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.statut),
            csv(r.nature),
            csv(r.valeur_origine),
            csv(r.date_acquisition instanceof Date ? r.date_acquisition.toISOString().slice(0, 10) : ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E01-registre-biens-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  private async lignesE02(
    entiteId: string,
    exercice: number,
    plan: string,
  ): Promise<
    {
      code_bien: string;
      libelle: string;
      type_plan: string;
      duree_mois: string;
      base_amortissable: string;
      cumul: string;
      vnc: string;
    }[]
  > {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        type_plan: string;
        duree_mois: string;
        base_amortissable: string;
        cumul: string;
        vnc: string;
      }>(
        `SELECT b.code_bien, b.libelle, p.type_plan, coalesce(p.duree_mois, 0)::text AS duree_mois,
                p.base_amortissable::text,
                (p.cumul_initial + coalesce((
                  SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                  WHERE l.plan_id = p.id AND extract(year from l.date_debut_periode) <= $2
                ), 0))::text AS cumul,
                (p.base_amortissable - p.cumul_initial - coalesce((
                  SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                  WHERE l.plan_id = p.id AND extract(year from l.date_debut_periode) <= $2
                ), 0))::text AS vnc
         FROM comptabilite.plan_amortissement p
         JOIN patrimoine.bien b ON b.id = p.bien_id
         WHERE p.entite_id = $1 AND p.courant AND p.statut = 'ACTIF' AND p.type_plan = $3
         ORDER BY b.code_bien
         LIMIT 20000`,
        [entiteId, exercice, plan],
      );
      return rows.rows;
    });
  }

  async produireE02Csv(
    entiteId: string,
    exercice: number,
    plan = 'COMPTABLE',
  ): Promise<{ nomFichier: string; contenu: string }> {
    const rows = await this.lignesE02(entiteId, exercice, plan);
    const lignes = [
      'code_bien;libelle;type_plan;duree_mois;base_amortissable;cumul;vnc;exercice',
      ...rows.map((r) =>
        [
          csv(r.code_bien),
          csv(r.libelle),
          csv(r.type_plan),
          csv(r.duree_mois),
          csv(r.base_amortissable),
          csv(r.cumul),
          csv(r.vnc),
          String(exercice),
        ].join(';'),
      ),
    ];
    return {
      nomFichier: `E02-immobilisations-${exercice}-${plan.toLowerCase()}.csv`,
      contenu: `${lignes.join('\n')}\n`,
    };
  }

  async produireE02Xlsx(
    entiteId: string,
    exercice: number,
    plan = 'COMPTABLE',
  ): Promise<{ nomFichier: string; contenu: string }> {
    const rows = await this.lignesE02(entiteId, exercice, plan);
    const cellules = (vals: string[]) =>
      vals.map((v) => `<Cell><Data ss:Type="String">${xml(v)}</Data></Cell>`).join('');
    const sheetRows = [
      cellules([
        'code_bien',
        'libelle',
        'type_plan',
        'duree_mois',
        'base_amortissable',
        'cumul',
        'vnc',
        'exercice',
      ]),
      ...rows.map((r) =>
        cellules([
          r.code_bien,
          r.libelle,
          r.type_plan,
          r.duree_mois,
          r.base_amortissable,
          r.cumul,
          r.vnc,
          String(exercice),
        ]),
      ),
    ]
      .map((r) => `<Row>${r}</Row>`)
      .join('');
    const contenu = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="E02"><Table>${sheetRows}</Table></Worksheet>
</Workbook>`;
    return {
      nomFichier: `E02-immobilisations-${exercice}-${plan.toLowerCase()}.xls`,
      contenu,
    };
  }

  async produireE02Pdf(
    entiteId: string,
    exercice: number,
    plan = 'COMPTABLE',
  ): Promise<{ nomFichier: string; contenu: Buffer }> {
    const rows = await this.lignesE02(entiteId, exercice, plan);
    const titre = `E02 Immobilisations ${exercice} — plan ${plan}`;
    const lignesPdf = [
      `BT /F1 14 Tf 40 800 Td (${echapperPdf(titre)}) Tj ET`,
      `BT /F1 9 Tf 40 780 Td (${echapperPdf('code | libelle | base | cumul | VNC')}) Tj ET`,
      ...rows.slice(0, 40).map((r, i) => {
        const y = 760 - i * 16;
        const ligne = `${r.code_bien} | ${r.libelle.slice(0, 28)} | ${r.base_amortissable} | ${r.cumul} | ${r.vnc}`;
        return `BT /F1 8 Tf 40 ${y} Td (${echapperPdf(ligne)}) Tj ET`;
      }),
    ];
    if (rows.length > 40) {
      lignesPdf.push(
        `BT /F1 8 Tf 40 100 Td (${echapperPdf(`… ${rows.length - 40} ligne(s) supplémentaires (export CSV/XLSX)`)}) Tj ET`,
      );
    }
    const contenuStream = lignesPdf.join('\n');
    const objets = [
      '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n',
      '2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n',
      '3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n',
      `4 0 obj<< /Length ${Buffer.byteLength(contenuStream, 'utf8')} >>stream\n${contenuStream}\nendstream\nendobj\n`,
      '5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n',
    ];
    let corps = '%PDF-1.4\n';
    const offsets = [0];
    for (const objet of objets) {
      offsets.push(Buffer.byteLength(corps, 'utf8'));
      corps += objet;
    }
    const xref = Buffer.byteLength(corps, 'utf8');
    corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objets.length; i++) {
      corps += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    corps += `trailer<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return {
      nomFichier: `E02-immobilisations-${exercice}-${plan.toLowerCase()}.pdf`,
      contenu: Buffer.from(corps, 'utf8'),
    };
  }

  async produire(
    entiteId: string,
    codeEtat: string,
    format: string,
    parametres: Record<string, string> = {},
  ): Promise<{ nomFichier: string; contenu: string | Buffer; contentType: string }> {
    const def = CATALOGUE.find((e) => e.code === codeEtat);
    if (!def) throw new ErreurMetier('RESSOURCE_INTROUVABLE', `État ${codeEtat} inconnu.`);
    const fmt = format.toUpperCase();
    if (!def.formats.includes(fmt as 'CSV' | 'PDF' | 'XLSX')) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Format ${format} non supporté pour ${codeEtat}.`);
    }
    let csvFichier: { nomFichier: string; contenu: string } | null = null;
    if (codeEtat === 'E01') {
      csvFichier = await this.produireE01Csv(entiteId);
    } else if (codeEtat === 'E02') {
      const exercice = Number(parametres['exercice'] ?? new Date().getFullYear());
      if (!Number.isInteger(exercice) || exercice < 2000) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètre exercice obligatoire.');
      }
      const plan = parametres['plan'] ?? 'COMPTABLE';
      if (fmt === 'PDF') {
        const fichier = await this.produireE02Pdf(entiteId, exercice, plan);
        return { ...fichier, contentType: 'application/pdf' };
      }
      csvFichier = await this.produireE02Csv(entiteId, exercice, plan);
    } else if (codeEtat === 'E03') {
      const bienId = parametres['bienId'];
      if (!bienId) throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètre bienId obligatoire.');
      csvFichier = await this.produireE03Csv(entiteId, bienId, parametres['plan'] ?? 'COMPTABLE');
    } else if (codeEtat === 'E04') {
      const exercice = Number(parametres['exercice'] ?? new Date().getFullYear());
      if (!Number.isInteger(exercice) || exercice < 2000) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètre exercice obligatoire.');
      }
      csvFichier = await this.produireE04Csv(entiteId, exercice, parametres['plan'] ?? 'COMPTABLE');
    } else if (codeEtat === 'E05') {
      csvFichier = await this.produireE05Csv(entiteId, parametres['du'], parametres['au']);
    } else if (codeEtat === 'E06') {
      csvFichier = await this.produireE06Csv(entiteId, parametres['du'], parametres['au']);
    } else if (codeEtat === 'E07') {
      csvFichier = await this.produireE07Csv(entiteId, parametres['localisationId']);
    } else if (codeEtat === 'E08') {
      csvFichier = await this.produireE08Csv(entiteId, parametres['detenteurId']);
    } else if (codeEtat === 'E09') {
      csvFichier = await this.produireE09Csv(entiteId, parametres['campagneId']);
    } else if (codeEtat === 'E10') {
      csvFichier = await this.produireE10Csv(entiteId);
    } else if (codeEtat === 'E11') {
      csvFichier = await this.produireE11Csv(entiteId, parametres['du'], parametres['au']);
    } else if (codeEtat === 'E12') {
      csvFichier = await this.produireE12Csv(entiteId);
    } else if (codeEtat === 'E13') {
      csvFichier = await this.produireE13Csv(entiteId);
    } else if (codeEtat === 'E14') {
      csvFichier = await this.produireE14Csv(entiteId);
    } else if (codeEtat === 'E15') {
      const exercice = Number(parametres['exercice'] ?? new Date().getFullYear());
      csvFichier = await this.produireE15Csv(entiteId, exercice);
    } else if (codeEtat === 'E16') {
      csvFichier = await this.produireE16Csv(entiteId);
    } else if (codeEtat === 'E17') {
      csvFichier = await this.produireE17Csv(entiteId);
    } else if (codeEtat === 'E18') {
      csvFichier = await this.produireE18Csv(entiteId, parametres['du'], parametres['au']);
    } else if (codeEtat === 'E19' || codeEtat === 'E20' || codeEtat === 'E21') {
      const exercice = Number(parametres['exercice']);
      if (!Number.isInteger(exercice) || exercice < 2000 || exercice > 2100) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètre exercice obligatoire (année sur 4 chiffres).');
      }
      const plan = parametres['plan'] ?? 'COMPTABLE';
      if (!(PLANS_LIASSE as readonly string[]).includes(plan)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Plan COMPTABLE ou FISCAL attendu pour la liasse.');
      }
      csvFichier = await this.produireLiasseCsv(entiteId, codeEtat, exercice, plan);
    }

    if (!csvFichier) {
      throw new ErreurMetier('REQUETE_INVALIDE', `État ${codeEtat} non produit.`);
    }
    if (fmt === 'CSV') {
      return { ...csvFichier, contentType: 'text/csv; charset=utf-8' };
    }
    if (fmt === 'XLSX') {
      const xlsx = csvVersXlsx(csvFichier.contenu, codeEtat);
      return {
        nomFichier: csvFichier.nomFichier.replace(/\.csv$/i, '.xls'),
        contenu: xlsx,
        contentType: 'application/vnd.ms-excel',
      };
    }
    if (fmt === 'PDF') {
      const pdf = csvVersPdf(csvFichier.contenu, `${codeEtat} — ${def.libelle}`);
      return {
        nomFichier: csvFichier.nomFichier.replace(/\.csv$/i, '.pdf'),
        contenu: pdf,
        contentType: 'application/pdf',
      };
    }
    throw new ErreurMetier('REQUETE_INVALIDE', `Format ${fmt} non supporté.`);
  }

  /**
   * Une ligne par immobilisation pertinente pour l'exercice (entrée au plus tard à la clôture,
   * non sortie avant l'ouverture), avec compte de classe 2, sortie éventuelle et amortissements.
   * Le calcul des notes est fait par les fonctions pures de liasse-fiscale.ts.
   */
  async lignesLiasse(
    entiteId: string,
    exercice: number,
    plan: string,
  ): Promise<{ lignes: LigneBienLiasse[]; debut: string; fin: string }> {
    const debut = `${exercice}-01-01`;
    const fin = `${exercice}-12-31`;
    const lignes = await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneBienLiasse>(
        `WITH sorties AS (
           -- Une sortie validée par bien ; ligne du plan demandé de préférence (Q-87).
           SELECT DISTINCT ON (l.bien_id)
                  l.bien_id, x.date_sortie, x.mode_sortie, l.type_plan,
                  l.valeur_brute, l.cumul_amortissements, l.vnc_sortie, l.prix_cession, l.calcul_resultat
           FROM sortie.ligne_execution_sortie l
           JOIN sortie.execution_sortie x ON x.id = l.execution_id
           WHERE l.entite_id = $1 AND x.statut = 'VALIDEE'
           ORDER BY l.bien_id, x.date_sortie, (l.type_plan = $4) DESC
         )
         SELECT cpt.compte,
                b.code_bien,
                b.libelle,
                b.mode_entree,
                to_char(b.date_acquisition, 'YYYY-MM-DD')        AS date_entree,
                b.valeur_origine::text                          AS valeur_origine,
                to_char(s.date_sortie, 'YYYY-MM-DD')             AS date_sortie,
                s.mode_sortie,
                CASE WHEN s.type_plan = $4 THEN s.valeur_brute::text END          AS sortie_valeur_brute,
                CASE WHEN s.type_plan = $4 THEN s.cumul_amortissements::text END  AS sortie_cumul_amortissements,
                CASE WHEN s.type_plan = $4 THEN s.vnc_sortie::text END            AS sortie_vnc,
                s.prix_cession::text                            AS sortie_prix_cession,
                s.calcul_resultat                               AS sortie_calcul_resultat,
                coalesce(a.cumul_initial, 0)::text              AS cumul_initial,
                coalesce(a.dotations_avant, 0)::text            AS dotations_avant,
                coalesce(a.dotations_exercice, 0)::text         AS dotations_exercice
         FROM patrimoine.bien b
         LEFT JOIN sorties s ON s.bien_id = b.id
         -- Compte de classe 2 : paramètre validé de la catégorie, sinon hérité du parent (US-012).
         LEFT JOIN LATERAL (
           SELECT pcc.compte_immobilisation AS compte
           FROM referentiel.categorie c0
           LEFT JOIN referentiel.categorie c1 ON c1.id = c0.parent_id
           LEFT JOIN referentiel.categorie c2 ON c2.id = c1.parent_id
           JOIN referentiel.parametre_comptable_categorie pcc
             ON pcc.categorie_id IN (c0.id, c1.id, c2.id)
            AND pcc.statut = 'VALIDE'
            AND pcc.date_effet <= $3::date
            AND pcc.compte_immobilisation IS NOT NULL
           WHERE c0.id = b.categorie_id
           ORDER BY CASE pcc.categorie_id WHEN c0.id THEN 0 WHEN c1.id THEN 1 ELSE 2 END,
                    pcc.date_effet DESC
           LIMIT 1
         ) cpt ON true
         -- Cumul = cumul_initial de la 1ʳᵉ version (les versions suivantes le reportent)
         --       + dotations comptabilisées de toutes les versions du plan.
         LEFT JOIN LATERAL (
           SELECT (SELECT p1.cumul_initial
                     FROM comptabilite.plan_amortissement p1
                    WHERE p1.bien_id = b.id AND p1.type_plan = $4
                    ORDER BY p1.numero_version
                    LIMIT 1) AS cumul_initial,
                  sum(l.dotation) FILTER (WHERE l.date_fin_periode < $2::date) AS dotations_avant,
                  sum(l.dotation) FILTER (WHERE l.date_fin_periode BETWEEN $2::date AND $3::date)
                    AS dotations_exercice
           FROM comptabilite.ligne_amortissement l
           WHERE l.bien_id = b.id
             AND l.type_plan = $4
             AND l.statut = 'COMPTABILISEE'
             AND l.type_ligne IN ('DOTATION', 'EXTOURNE', 'REGULARISATION')
         ) a ON true
         WHERE b.entite_id = $1
           AND b.nature = 'IMMOBILISATION'
           AND b.date_acquisition <= $3::date
           AND (s.date_sortie IS NULL OR s.date_sortie >= $2::date)
         ORDER BY cpt.compte NULLS LAST, b.code_bien`,
        [entiteId, debut, fin, plan],
      );
      return r.rows;
    });
    return { lignes, debut, fin };
  }

  async produireLiasseCsv(
    entiteId: string,
    codeEtat: 'E19' | 'E20' | 'E21',
    exercice: number,
    plan: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    const { lignes, debut, fin } = await this.lignesLiasse(entiteId, exercice, plan);
    const suffixe = `${exercice}-${plan.toLowerCase()}.csv`;
    if (codeEtat === 'E19') {
      return {
        nomFichier: `E19-note-3A-immobilisations-${suffixe}`,
        contenu: note3ACsv(calculerNote3A(lignes, debut, fin), exercice),
      };
    }
    if (codeEtat === 'E20') {
      return {
        nomFichier: `E20-note-3C-amortissements-${suffixe}`,
        contenu: note3CCsv(calculerNote3C(lignes, debut, fin), exercice),
      };
    }
    return {
      nomFichier: `E21-note-3D-plus-moins-values-${suffixe}`,
      contenu: note3DCsv(calculerNote3D(lignes, debut, fin), exercice),
    };
  }

  async produireE11Csv(
    entiteId: string,
    du?: string,
    au?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        numero: string | null;
        statut: string;
        priorite: string | null;
        bien_code: string | null;
        libelle: string | null;
        cree_le: Date;
      }>(
        `SELECT ot.numero, ot.statut, ot.priorite, b.code_bien AS bien_code, ot.libelle, ot.cree_le
         FROM maintenance.ordre_travail ot
         LEFT JOIN patrimoine.bien b ON b.id = ot.bien_id
         WHERE ot.entite_id = $1
           AND ($2::date IS NULL OR ot.cree_le::date >= $2::date)
           AND ($3::date IS NULL OR ot.cree_le::date <= $3::date)
         ORDER BY ot.cree_le DESC
         LIMIT 20000`,
        [entiteId, du ?? null, au ?? null],
      );
      const lignes = [
        'numero;statut;priorite;code_bien;libelle;cree_le',
        ...rows.rows.map((r) =>
          [
            csv(r.numero ?? ''),
            csv(r.statut),
            csv(r.priorite ?? ''),
            csv(r.bien_code ?? ''),
            csv(r.libelle ?? ''),
            csv(r.cree_le instanceof Date ? r.cree_le.toISOString().slice(0, 10) : ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E11-ordres-travail-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE12Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        valeur_origine: string;
        cout_ot: string;
        nb_ot: string;
        tco: string;
      }>(
        `SELECT b.code_bien, b.libelle, b.valeur_origine::text,
                coalesce(sum(ot.cout_main_oeuvre + ot.cout_pieces + ot.cout_externe), 0)::text AS cout_ot,
                count(ot.id)::text AS nb_ot,
                (coalesce(b.valeur_origine, 0)
                  + coalesce(sum(ot.cout_main_oeuvre + ot.cout_pieces + ot.cout_externe), 0))::text AS tco
         FROM patrimoine.bien b
         LEFT JOIN maintenance.ordre_travail ot
           ON ot.bien_id = b.id AND ot.statut = 'CLOTURE'
         WHERE b.entite_id = $1 AND b.statut NOT IN ('SORTI')
         GROUP BY b.id, b.code_bien, b.libelle, b.valeur_origine
         ORDER BY b.code_bien
         LIMIT 20000`,
        [entiteId],
      );
      const lignes = [
        'code_bien;libelle;valeur_origine;cout_maintenance;nb_ot;tco',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.valeur_origine),
            csv(r.cout_ot),
            csv(r.nb_ot),
            csv(r.tco),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E12-tco-maintenance-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE13Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        immatriculation: string | null;
        date_evenement: Date;
        litres: string | null;
        montant: string | null;
        compteur_km: string | null;
        litres_aux_100: string | null;
        alerte: boolean;
      }>(
        `SELECT f.immatriculation, e.date_evenement, e.litres::text, e.montant::text,
                e.compteur_km::text, e.litres_aux_100::text, e.alerte_consommation AS alerte
         FROM exploitation.evenement_vehicule e
         JOIN exploitation.fiche_vehicule f ON f.id = e.fiche_vehicule_id
         WHERE e.entite_id = $1 AND e.type_evenement = 'CARBURANT'
         ORDER BY e.date_evenement DESC
         LIMIT 20000`,
        [entiteId],
      );
      const lignes = [
        'immatriculation;date;litres;montant;compteur_km;l_aux_100;alerte',
        ...rows.rows.map((r) =>
          [
            csv(r.immatriculation ?? ''),
            csv(r.date_evenement instanceof Date ? r.date_evenement.toISOString().slice(0, 10) : ''),
            csv(r.litres ?? ''),
            csv(r.montant ?? ''),
            csv(r.compteur_km ?? ''),
            csv(r.litres_aux_100 ?? ''),
            csv(r.alerte ? 'OUI' : 'NON'),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E13-carburant-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE14Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        date_mvt: Date | null;
        type_mvt: string;
        numero: string | null;
        code_bien: string | null;
        libelle: string | null;
        quantite: string;
        comptable: string | null;
      }>(
        // RG-CMAT-03 : chaque mouvement porte le comptable-matières en poste à sa date (le jour
        // d'une passation, c'est le comptable entrant).
        `SELECT m.*,
                (SELECT a.prenoms || ' ' || a.nom
                 FROM inventaire.comptable_matieres cm JOIN referentiel.agent a ON a.id = cm.agent_id
                 WHERE cm.entite_id = $1 AND m.date_mvt IS NOT NULL
                   AND cm.date_prise_fonction <= m.date_mvt
                   AND (cm.date_cessation IS NULL OR cm.date_cessation > m.date_mvt)
                 ORDER BY cm.date_prise_fonction DESC LIMIT 1) AS comptable
         FROM (
           (
             SELECT pe.valide_le::date AS date_mvt, 'ENTREE'::text AS type_mvt, pe.numero,
                    b.code_bien, b.libelle, '1'::text AS quantite
             FROM acquisition.piece_entree pe
             JOIN patrimoine.bien b ON b.piece_entree_id = pe.id
             WHERE pe.entite_id = $1 AND pe.statut = 'VALIDEE'
           )
           UNION ALL
           (
             SELECT es.valide_le::date, 'SORTIE', es.numero, b.code_bien, b.libelle, '1'
             FROM sortie.execution_sortie es
             JOIN sortie.ligne_execution_sortie les ON les.execution_id = es.id AND les.type_plan = 'COMPTABLE'
             JOIN patrimoine.bien b ON b.id = les.bien_id
             WHERE es.entite_id = $1 AND es.statut = 'VALIDEE'
           )
         ) m
         ORDER BY 1 NULLS LAST, 2, 4
         LIMIT 20000`,
        [entiteId],
      );
      const lignes = [
        'date;type;numero_piece;code_bien;libelle;quantite;comptable_matieres',
        ...rows.rows.map((r) =>
          [
            csv(r.date_mvt instanceof Date ? r.date_mvt.toISOString().slice(0, 10) : ''),
            csv(r.type_mvt),
            csv(r.numero ?? ''),
            csv(r.code_bien ?? ''),
            csv(r.libelle ?? ''),
            csv(r.quantite),
            csv(r.comptable ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E14-livre-matieres-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE15Csv(entiteId: string, exercice: number): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const debut = `${exercice}-01-01`;
      const fin = `${exercice}-12-31`;
      const rows = await client.query<{
        categorie: string | null;
        existant_debut: string;
        entrees: string;
        sorties: string;
        existant_fin: string;
      }>(
        `WITH base AS (
           SELECT c.code AS categorie, b.id, b.statut, b.cree_le::date AS date_creation,
                  (SELECT min(es.valide_le)::date
                   FROM sortie.ligne_execution_sortie les
                   JOIN sortie.execution_sortie es ON es.id = les.execution_id
                   WHERE les.bien_id = b.id AND es.statut = 'VALIDEE') AS date_sortie
           FROM patrimoine.bien b
           LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
           WHERE b.entite_id = $1
         )
         SELECT categorie,
           count(*) FILTER (WHERE date_creation < $2::date
             AND (date_sortie IS NULL OR date_sortie >= $2::date))::text AS existant_debut,
           count(*) FILTER (WHERE date_creation BETWEEN $2::date AND $3::date)::text AS entrees,
           count(*) FILTER (WHERE date_sortie BETWEEN $2::date AND $3::date)::text AS sorties,
           count(*) FILTER (WHERE date_creation <= $3::date
             AND (date_sortie IS NULL OR date_sortie > $3::date))::text AS existant_fin
         FROM base
         GROUP BY categorie
         ORDER BY categorie NULLS LAST`,
        [entiteId, debut, fin],
      );
      // RG-CMAT-03 : comptables-matières en poste pendant l'exercice, avec leurs périodes.
      const comptables = await client.query<{ texte: string }>(
        `SELECT string_agg(
                  a.prenoms || ' ' || a.nom || ' (du '
                    || to_char(greatest(cm.date_prise_fonction, $2::date), 'DD/MM/YYYY') || ' au '
                    || to_char(least(coalesce(cm.date_cessation, $3::date), $3::date), 'DD/MM/YYYY') || ')',
                  ' puis ' ORDER BY cm.date_prise_fonction) AS texte
         FROM inventaire.comptable_matieres cm JOIN referentiel.agent a ON a.id = cm.agent_id
         WHERE cm.entite_id = $1 AND cm.date_prise_fonction <= $3::date
           AND (cm.date_cessation IS NULL OR cm.date_cessation > $2::date)`,
        [entiteId, debut, fin],
      );
      const nomsComptables = comptables.rows[0]?.texte ?? '';
      const lignes = [
        'categorie;existant_debut;entrees;sorties;existant_fin;exercice;comptables_matieres',
        ...rows.rows.map((r) =>
          [
            csv(r.categorie ?? 'SANS_CATEGORIE'),
            csv(r.existant_debut),
            csv(r.entrees),
            csv(r.sorties),
            csv(r.existant_fin),
            csv(String(exercice)),
            csv(nomsComptables),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E15-compte-gestion-matieres-${exercice}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE17Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ot = await client.query<{ n: string; ouverts: string }>(
        `SELECT count(*)::text AS n,
                count(*) FILTER (WHERE statut NOT IN ('CLOTURE','ANNULE','CLOTUREE','ANNULEE'))::text AS ouverts
         FROM maintenance.ordre_travail WHERE entite_id = $1`,
        [entiteId],
      );
      const plans = await client.query<{ n: string; actifs: string }>(
        `SELECT count(*)::text AS n, count(*) FILTER (WHERE actif)::text AS actifs
         FROM maintenance.plan_maintenance WHERE entite_id = $1`,
        [entiteId],
      );
      const conf = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM reporting.v_conformite_echeances WHERE entite_id = $1`,
        [entiteId],
      );
      const lignes = [
        'indicateur;valeur',
        `ot_total;${ot.rows[0]?.n ?? '0'}`,
        `ot_ouverts;${ot.rows[0]?.ouverts ?? '0'}`,
        `plans_total;${plans.rows[0]?.n ?? '0'}`,
        `plans_actifs;${plans.rows[0]?.actifs ?? '0'}`,
        `exigences_conformite;${conf.rows[0]?.n ?? '0'}`,
      ];
      return {
        nomFichier: `E17-synthese-exploitation-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE03Csv(
    entiteId: string,
    bienId: string,
    plan = 'COMPTABLE',
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        date_debut: Date;
        date_fin: Date;
        dotation: string;
        base: string;
        cumul: string;
      }>(
        `SELECT b.code_bien, l.date_debut_periode AS date_debut, l.date_fin_periode AS date_fin,
                l.dotation::text, l.base::text,
                (p.cumul_initial + sum(l.dotation) OVER (ORDER BY l.date_debut_periode))::text AS cumul
         FROM comptabilite.ligne_amortissement l
         JOIN patrimoine.bien b ON b.id = l.bien_id
         JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id AND p.courant
         WHERE l.entite_id = $1 AND l.bien_id = $2 AND l.type_plan = $3
         ORDER BY l.date_debut_periode
         LIMIT 5000`,
        [entiteId, bienId, plan],
      );
      const lignes = [
        'code_bien;date_debut;date_fin;base;dotation;cumul',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.date_debut instanceof Date ? r.date_debut.toISOString().slice(0, 10) : ''),
            csv(r.date_fin instanceof Date ? r.date_fin.toISOString().slice(0, 10) : ''),
            csv(r.base),
            csv(r.dotation),
            csv(r.cumul),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E03-amortissement-${bienId.slice(0, 8)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE09Csv(
    entiteId: string,
    campagneId?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        campagne_code: string;
        type_ecart: string;
        statut: string;
        decision: string | null;
        valeur_reference: string | null;
        code_bien: string | null;
        libelle: string | null;
        code_provisoire: string | null;
      }>(
        `SELECT campagne_code, type_ecart, statut, decision, valeur_reference::text,
                code_bien, libelle, code_provisoire
         FROM reporting.v_ecarts_inventaire
         WHERE entite_id = $1 AND ($2::uuid IS NULL OR campagne_id = $2::uuid)
         ORDER BY campagne_code, type_ecart
         LIMIT 20000`,
        [entiteId, campagneId ?? null],
      );
      const lignes = [
        'campagne;type_ecart;statut;decision;valeur_reference;code_bien;libelle;code_provisoire',
        ...rows.rows.map((r) =>
          [
            csv(r.campagne_code),
            csv(r.type_ecart),
            csv(r.statut),
            csv(r.decision ?? ''),
            csv(r.valeur_reference ?? ''),
            csv(r.code_bien ?? ''),
            csv(r.libelle ?? ''),
            csv(r.code_provisoire ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E09-ecarts-inventaire-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE10Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        categorie_code: string;
        valeur_origine: string;
        cumul_amortissements: string;
      }>(
        `SELECT code_bien, libelle, categorie_code, valeur_origine::text, cumul_amortissements::text
         FROM reporting.v_biens_totalement_amortis
         WHERE entite_id = $1
         ORDER BY code_bien
         LIMIT 20000`,
        [entiteId],
      );
      const lignes = [
        'code_bien;libelle;categorie;valeur_origine;cumul_amortissements',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.categorie_code),
            csv(r.valeur_origine),
            csv(r.cumul_amortissements),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E10-biens-amortis-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE07Csv(
    entiteId: string,
    localisationId?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        localisation_code: string | null;
        localisation_libelle: string | null;
        site_code: string | null;
        code_bien: string;
        libelle: string;
        statut: string;
        detenteur_nom: string | null;
      }>(
        `SELECT localisation_code, localisation_libelle, site_code, code_bien, libelle, statut, detenteur_nom
         FROM reporting.v_registre_biens
         WHERE entite_id = $1
           AND ($2::uuid IS NULL OR localisation_code IN (
             SELECT code FROM referentiel.localisation WHERE id = $2::uuid
           ))
         ORDER BY localisation_code NULLS LAST, code_bien
         LIMIT 20000`,
        [entiteId, localisationId ?? null],
      );
      const lignes = [
        'localisation;libelle_localisation;site;code_bien;libelle;statut;detenteur',
        ...rows.rows.map((r) =>
          [
            csv(r.localisation_code ?? ''),
            csv(r.localisation_libelle ?? ''),
            csv(r.site_code ?? ''),
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.statut),
            csv(r.detenteur_nom ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E07-biens-localisation-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE08Csv(
    entiteId: string,
    detenteurId?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        detenteur_matricule: string | null;
        detenteur_nom: string | null;
        code_bien: string;
        libelle: string;
        statut: string;
        localisation_code: string | null;
      }>(
        `SELECT detenteur_matricule, detenteur_nom, code_bien, libelle, statut, localisation_code
         FROM reporting.v_registre_biens
         WHERE entite_id = $1
           AND ($2::uuid IS NULL OR bien_id IN (
             SELECT id FROM patrimoine.bien WHERE detenteur_agent_id = $2::uuid
           ))
         ORDER BY detenteur_matricule NULLS LAST, code_bien
         LIMIT 20000`,
        [entiteId, detenteurId ?? null],
      );
      const lignes = [
        'matricule;detenteur;code_bien;libelle;statut;localisation',
        ...rows.rows.map((r) =>
          [
            csv(r.detenteur_matricule ?? ''),
            csv(r.detenteur_nom ?? ''),
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.statut),
            csv(r.localisation_code ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E08-biens-detenteur-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE16Csv(entiteId: string): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        source_financement: string | null;
        bailleur: string | null;
        projet: string | null;
        nb_biens: string;
        valeur_brute: string;
        vnc: string;
      }>(
        `SELECT source_financement, bailleur, projet, nb_biens::text, valeur_brute::text, vnc::text
         FROM reporting.v_patrimoine_financement
         WHERE entite_id = $1
         ORDER BY source_financement NULLS LAST, bailleur NULLS LAST
         LIMIT 5000`,
        [entiteId],
      );
      const lignes = [
        'source_financement;bailleur;projet;nb_biens;valeur_brute;vnc',
        ...rows.rows.map((r) =>
          [
            csv(r.source_financement ?? ''),
            csv(r.bailleur ?? ''),
            csv(r.projet ?? ''),
            csv(r.nb_biens),
            csv(r.valeur_brute),
            csv(r.vnc),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E16-financement-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE18Csv(
    entiteId: string,
    du?: string,
    au?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        horodatage: Date;
        utilisateur: string | null;
        action: string;
        objet_type: string;
        objet_id: string | null;
        motif: string | null;
      }>(
        `SELECT horodatage, utilisateur, action, objet_type, objet_id::text, motif
         FROM reporting.v_piste_audit
         WHERE entite_id = $1
           AND ($2::date IS NULL OR horodatage::date >= $2::date)
           AND ($3::date IS NULL OR horodatage::date <= $3::date)
         ORDER BY horodatage DESC
         LIMIT 20000`,
        [entiteId, du ?? null, au ?? null],
      );
      const lignes = [
        'horodatage;utilisateur;action;objet_type;objet_id;motif',
        ...rows.rows.map((r) =>
          [
            csv(r.horodatage instanceof Date ? r.horodatage.toISOString() : ''),
            csv(r.utilisateur ?? ''),
            csv(r.action),
            csv(r.objet_type),
            csv(r.objet_id ?? ''),
            csv(r.motif ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E18-piste-audit-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE05Csv(
    entiteId: string,
    du?: string,
    au?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        mode_entree: string;
        date_acquisition: Date | null;
        valeur_origine: string;
        categorie_code: string;
        fournisseur: string | null;
        numero_piece_entree: string | null;
      }>(
        `SELECT code_bien, libelle, mode_entree, date_acquisition, valeur_origine::text,
                categorie_code, fournisseur, numero_piece_entree
         FROM reporting.v_acquisitions
         WHERE entite_id = $1
           AND ($2::date IS NULL OR date_acquisition >= $2::date)
           AND ($3::date IS NULL OR date_acquisition <= $3::date)
         ORDER BY date_acquisition NULLS LAST, code_bien
         LIMIT 20000`,
        [entiteId, du ?? null, au ?? null],
      );
      const lignes = [
        'code_bien;libelle;mode_entree;date_acquisition;valeur_origine;categorie;fournisseur;piece_entree',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.mode_entree),
            csv(r.date_acquisition instanceof Date ? r.date_acquisition.toISOString().slice(0, 10) : ''),
            csv(r.valeur_origine),
            csv(r.categorie_code),
            csv(r.fournisseur ?? ''),
            csv(r.numero_piece_entree ?? ''),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E05-acquisitions-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE06Csv(
    entiteId: string,
    du?: string,
    au?: string,
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        code_bien: string;
        libelle: string;
        numero_execution: string;
        date_sortie: Date | null;
        mode_sortie: string;
        vnc_sortie: string;
        prix_cession: string;
        resultat_sortie: string;
      }>(
        `SELECT code_bien, libelle, numero_execution, date_sortie, mode_sortie,
                vnc_sortie::text, prix_cession::text, resultat_sortie::text
         FROM reporting.v_sorties
         WHERE entite_id = $1
           AND ($2::date IS NULL OR date_sortie >= $2::date)
           AND ($3::date IS NULL OR date_sortie <= $3::date)
         ORDER BY date_sortie NULLS LAST, code_bien
         LIMIT 20000`,
        [entiteId, du ?? null, au ?? null],
      );
      const lignes = [
        'code_bien;libelle;execution;date_sortie;mode_sortie;vnc;prix_cession;resultat',
        ...rows.rows.map((r) =>
          [
            csv(r.code_bien),
            csv(r.libelle),
            csv(r.numero_execution),
            csv(r.date_sortie instanceof Date ? r.date_sortie.toISOString().slice(0, 10) : ''),
            csv(r.mode_sortie),
            csv(r.vnc_sortie),
            csv(r.prix_cession),
            csv(r.resultat_sortie),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E06-sorties-${new Date().toISOString().slice(0, 10)}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }

  async produireE04Csv(
    entiteId: string,
    exercice: number,
    plan = 'COMPTABLE',
  ): Promise<{ nomFichier: string; contenu: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        categorie_code: string;
        centre_cout_code: string | null;
        type_plan: string;
        total_dotations: string;
        nb_biens: string;
        periode_debut: Date | null;
        periode_fin: Date | null;
      }>(
        `SELECT categorie_code, centre_cout_code, type_plan, total_dotations::text, nb_biens::text,
                periode_debut, periode_fin
         FROM reporting.v_dotations_periode
         WHERE entite_id = $1
           AND type_plan = $2
           AND (
             exercice_id IN (SELECT id FROM comptabilite.exercice WHERE entite_id = $1 AND annee = $3)
             OR extract(year from periode_debut) = $3
           )
         ORDER BY categorie_code, centre_cout_code, periode_debut
         LIMIT 20000`,
        [entiteId, plan, exercice],
      );
      const lignes = [
        'categorie;centre_cout;type_plan;periode_debut;periode_fin;total_dotations;nb_biens;exercice',
        ...rows.rows.map((r) =>
          [
            csv(r.categorie_code),
            csv(r.centre_cout_code ?? ''),
            csv(r.type_plan),
            csv(r.periode_debut instanceof Date ? r.periode_debut.toISOString().slice(0, 10) : ''),
            csv(r.periode_fin instanceof Date ? r.periode_fin.toISOString().slice(0, 10) : ''),
            csv(r.total_dotations),
            csv(r.nb_biens),
            String(exercice),
          ].join(';'),
        ),
      ];
      return {
        nomFichier: `E04-dotations-${exercice}-${plan.toLowerCase()}.csv`,
        contenu: `${lignes.join('\n')}\n`,
      };
    });
  }
}

function csv(valeur: string): string {
  if (/[;"\n]/.test(valeur)) return `"${valeur.replaceAll('"', '""')}"`;
  return valeur;
}

function xml(valeur: string): string {
  return valeur
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function echapperPdf(texte: string): string {
  return texte
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)')
    .replaceAll(/[^\x20-\x7E]/g, '?');
}

function csvVersXlsx(contenuCsv: string, feuille: string): string {
  const lignes = contenuCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.length > 0);
  const cellules = (vals: string[]) =>
    vals
      .map(
        (v) =>
          `<Cell><Data ss:Type="String">${xml(v.replace(/^"|"$/g, '').replace(/""/g, '"'))}</Data></Cell>`,
      )
      .join('');
  const sheetRows = lignes
    .map((l) => {
      const sep = l.includes(';') ? ';' : ',';
      const parts: string[] = [];
      let courant = '';
      let guillemets = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i]!;
        if (c === '"') {
          if (guillemets && l[i + 1] === '"') {
            courant += '"';
            i++;
          } else guillemets = !guillemets;
        } else if (c === sep && !guillemets) {
          parts.push(courant);
          courant = '';
        } else courant += c;
      }
      parts.push(courant);
      return `<Row>${cellules(parts)}</Row>`;
    })
    .join('');
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${xml(feuille.slice(0, 31))}"><Table>${sheetRows}</Table></Worksheet>
</Workbook>`;
}

function csvVersPdf(contenuCsv: string, titre: string): Buffer {
  const lignes = contenuCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.length > 0)
    .slice(0, 45);
  const lignesPdf = [
    `BT /F1 14 Tf 40 800 Td (${echapperPdf(titre)}) Tj ET`,
    ...lignes.map((l, i) => {
      const y = 770 - i * 14;
      return `BT /F1 8 Tf 40 ${y} Td (${echapperPdf(l.slice(0, 110))}) Tj ET`;
    }),
  ];
  const contenuStream = lignesPdf.join('\n');
  const objets = [
    '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n',
    '2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n',
    '3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n',
    `4 0 obj<< /Length ${Buffer.byteLength(contenuStream, 'utf8')} >>stream\n${contenuStream}\nendstream\nendobj\n`,
    '5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n',
  ];
  let corps = '%PDF-1.4\n';
  const offsets = [0];
  for (const objet of objets) {
    offsets.push(Buffer.byteLength(corps, 'utf8'));
    corps += objet;
  }
  const xref = Buffer.byteLength(corps, 'utf8');
  corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objets.length; i++) {
    corps += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  corps += `trailer<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(corps, 'utf8');
}
