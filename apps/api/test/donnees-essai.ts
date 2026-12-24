import { deflateRawSync } from 'node:zlib';

import pg from 'pg';

/**
 * Données de départ propres aux essais : deux catégories et un lieu à identifiants réservés, créés
 * s'ils manquent. Les essais ne dépendent ainsi ni du jeu de démonstration ni des autres essais
 * (base neuve du serveur d'intégration ou base locale déjà remplie).
 */

export const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
export const AGENT_KONE = '40000000-0000-0000-0000-000000000004';

export const ESSAI = {
  categorieMobilier: 'e2e00000-0000-0000-0000-000000000103',
  libelleMobilier: 'Mobilier (essais)',
  categorieClim: 'e2e00000-0000-0000-0000-000000000203',
  libelleClim: 'Climatiseurs et groupes (essais)',
  pays: 'e2e00000-0000-0000-0000-000000000300',
  site: 'e2e00000-0000-0000-0000-000000000301',
  lieu: 'e2e00000-0000-0000-0000-000000000302',
  libelleLieu: 'Salle des essais',
} as const;

const ADMIN_URL = process.env['DATABASE_ADMIN_URL'] ?? 'postgres://postgres:postgres_dev@localhost:5432/sigp';
const SYSTEME = '00000000-0000-0000-0000-000000000000';
const VALIDEUR_SYSTEME = '00000000-0000-0000-0000-000000000001';

/** Connexion d'administration (préparation des données, lecture de valeurs internes). */
export async function avecAdmin<T>(travail: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    return await travail(client);
  } finally {
    await client.end();
  }
}

/** Crée, s'ils n'existent pas, les catégories et le lieu des essais (avec leurs règles comptables). */
export async function preparerDonneesEssai(): Promise<void> {
  await avecAdmin(async (client) => {
    await client.query('BEGIN');
    try {
      const categories = [
        {
          prefixe: 'e2e00000-0000-0000-0000-0000000001',
          code: 'XMOB',
          libelle: ESSAI.libelleMobilier,
          typeBien: 'MOBILIER',
          comptes: ['2444', '28444', '6813'],
          mois: 120,
        },
        {
          prefixe: 'e2e00000-0000-0000-0000-0000000002',
          code: 'XCLIM',
          libelle: ESSAI.libelleClim,
          typeBien: 'TECHNIQUE',
          comptes: ['234', '2834', '6813'],
          mois: 60,
        },
      ];
      for (const c of categories) {
        // Famille, sous-famille, catégorie : les trois niveaux exigés par le modèle.
        await client.query(
          `INSERT INTO referentiel.categorie
             (id, entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, type_etiquette, cree_par)
           VALUES ($1, $4, NULL, $5 || 'F', $6 || ' — famille', 'FAMILLE', $7, 'IMMOBILISATION', 'QR', $8),
                  ($2, $4, $1, $5 || 'SF', $6 || ' — sous-famille', 'SOUS_FAMILLE', $7, 'IMMOBILISATION', 'QR', $8),
                  ($3, $4, $2, $5, $6, 'CATEGORIE', $7, 'IMMOBILISATION', 'QR', $8)
           ON CONFLICT (id) DO NOTHING`,
          [
            `${c.prefixe}01`,
            `${c.prefixe}02`,
            `${c.prefixe}03`,
            ENTITE_PILOTE,
            c.code,
            c.libelle,
            c.typeBien,
            SYSTEME,
          ],
        );
        await client.query(
          `INSERT INTO referentiel.parametre_comptable_categorie
             (id, entite_id, categorie_id, date_effet, seuil_immobilisation, compte_immobilisation,
              compte_amortissement, compte_dotation, statut, initie_par, valide_par, valide_le, motif, cree_par)
           VALUES ($1, $2, $3, date '1990-01-01', 0, $4, $5, $6, 'VALIDE', $7, $8, now(),
                   'Règles comptables des essais automatiques.', $7)
           ON CONFLICT (id) DO NOTHING`,
          [`${c.prefixe}11`, ENTITE_PILOTE, `${c.prefixe}03`, ...c.comptes, SYSTEME, VALIDEUR_SYSTEME],
        );
        await client.query(
          `INSERT INTO referentiel.parametre_plan_categorie
             (id, entite_id, parametre_categorie_id, type_plan, methode, duree_mois, cree_par)
           VALUES ($1, $2, $3, 'COMPTABLE', 'LINEAIRE', $4, $5)
           ON CONFLICT (id) DO NOTHING`,
          [`${c.prefixe}12`, ENTITE_PILOTE, `${c.prefixe}11`, c.mois, SYSTEME],
        );
      }
      // Pays, site (de type siège), puis le local où sont rangés les biens des essais.
      await client.query(
        `INSERT INTO referentiel.localisation
           (id, entite_id, parent_id, site_id, code, libelle, niveau, type_localisation_id, identifiant_qr, cree_par)
         VALUES ($1, $4, NULL, NULL, 'XPAYS', 'Pays des essais', 'PAYS', NULL, NULL, $6),
                ($2, $4, $1, NULL, 'XSITE', 'Site des essais', 'SITE',
                 (SELECT id FROM referentiel.valeur_referentiel
                  WHERE type_referentiel = 'TYPE_LOCALISATION' AND code = 'SIEGE' AND entite_id IS NULL LIMIT 1),
                 NULL, $6),
                ($3, $4, $2, $2, 'XLIEU', $5, 'LOCAL', NULL, 'LOC-ESSAIS0000000001', $6)
         ON CONFLICT (id) DO NOTHING`,
        [ESSAI.pays, ESSAI.site, ESSAI.lieu, ENTITE_PILOTE, ESSAI.libelleLieu, SYSTEME],
      );
      await client.query(
        `UPDATE referentiel.localisation SET site_id = $1 WHERE id = $1 AND site_id IS NULL`,
        [ESSAI.site],
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  });
}

/** Image PNG d'un pixel : signature dessinée ou photo des essais. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

type Cellule = string | number;

/** Classeur Excel (.xlsx) minimal : une feuille, textes en ligne, nombres tels quels. */
export function classeurXlsx(lignes: Cellule[][]): Buffer {
  const echapper = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const colonne = (i: number) => String.fromCharCode(65 + i);
  const rangs = lignes
    .map((ligne, r) => {
      const cellules = ligne
        .map((v, c) => {
          const ref = `${colonne(c)}${r + 1}`;
          return typeof v === 'number'
            ? `<c r="${ref}"><v>${v}</v></c>`
            : `<c r="${ref}" t="inlineStr"><is><t>${echapper(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cellules}</row>`;
    })
    .join('');
  return zip({
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Biens" sheetId="1"/></sheets></workbook>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rangs}</sheetData></worksheet>`,
  });
}

/** Archive ZIP (méthode deflate), le format d'un fichier .xlsx. */
function zip(fichiers: Record<string, string>): Buffer {
  const locaux: Buffer[] = [];
  const centraux: Buffer[] = [];
  let decalage = 0;
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const brut = Buffer.from(contenu, 'utf8');
    const comp = deflateRawSync(brut);
    const n = Buffer.from(nom, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(brut.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(brut.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(decalage, 42);
    locaux.push(local, n, comp);
    centraux.push(central, n);
    decalage += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centraux);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(fichiers).length, 8);
  fin.writeUInt16LE(Object.keys(fichiers).length, 10);
  fin.writeUInt32LE(cd.length, 12);
  fin.writeUInt32LE(decalage, 16);
  return Buffer.concat([...locaux, cd, fin]);
}
