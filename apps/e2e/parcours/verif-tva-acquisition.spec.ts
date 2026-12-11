import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { COMPTES, MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — matrice de conformité, CPT-05 (TVA) :
 *  - achat avec TVA déductible : immobilisation en HT, TVA en 4451, fournisseur crédité en TTC ;
 *  - catégorie à TVA non récupérable : TVA capitalisée dans la valeur d'origine, aucune ligne 4451.
 * Remise en état en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE = '20000000-0000-0000-0000-000000000001';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const LOCAL = '58e75e43-9721-4812-bd54-b440388167a1';
const FOURNISSEUR = '128258cf-ea7b-41e8-8740-0961a8e1c765';
const entetes = { 'x-entite-id': ENTITE, 'content-type': 'application/json' };

function sql(requete: string): string {
  return execFileSync('docker', [
    'exec',
    'sigp-postgres-1',
    'psql',
    '-U',
    'postgres',
    '-d',
    'sigp',
    '-Atc',
    requete,
  ])
    .toString()
    .trim();
}

/** Comme sql(), mais pour une requête à une seule ligne de résultat (ex. INSERT ... RETURNING id) :
 *  psql ajoute parfois une ligne de compte-rendu (« INSERT 0 1 ») après la ligne utile. */
function sqlValeur(requete: string): string {
  return sql(requete).split('\n')[0]!.trim();
}

async function connecter(browser: Browser, identifiant: string): Promise<Page> {
  const contexte = await browser.newContext();
  const page = await contexte.newPage();
  await page.goto('/');
  await page.fill('#username', identifiant);
  await page.fill('#password', MOT_DE_PASSE_DEMO);
  await page.click('#kc-login');
  await page
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  return page;
}

type Ligne = { id: string; valeurOrigine: string; biensCreesIds?: string[] };
type Piece = { id: string; version: number; statut: string; lignes: Ligne[] };

function lignesEcriture(pieceId: string): string {
  return sql(
    `SELECT string_agg(l.compte || ':' || l.debit || ':' || l.credit, ' ' ORDER BY l.rang)
     FROM comptabilite.ecriture e JOIN comptabilite.ligne_ecriture l ON l.ecriture_id = e.id
     WHERE e.source_type = 'PIECE_ENTREE' AND e.source_id = '${pieceId}' AND e.evenement_comptable = 'ACQUISITION'`,
  );
}

test('TVA sur acquisition : déductible en 4451, ou capitalisée si non récupérable (CPT-05)', async ({
  browser,
}) => {
  let pieceDeductible: string | null = null;
  let pieceCapitalisee: string | null = null;
  let parametreEntiteId: string | null = null;
  try {
    // 0. L'entité est assujettie à la TVA (aucun écran de paramétrage livré : seedé directement, Q-21).
    parametreEntiteId = sqlValeur(
      `INSERT INTO referentiel.parametre_entite
         (entite_id, date_effet, assujetti_tva, compte_tva_deductible, compte_tva_collectee,
          statut, initie_par, valide_par, valide_le, cree_par)
       VALUES ('${ENTITE}', '2000-01-01', true, '4451', '4431',
               'VALIDE', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
               now(), '00000000-0000-0000-0000-000000000000')
       RETURNING id`,
    );

    const createur = await connecter(browser, COMPTES.gestionnaire);
    const valideur = await connecter(browser, COMPTES.directeur);

    // 1. Catégorie à TVA récupérable (par défaut) : la TVA est déductible, non capitalisée.
    const creation = await createur.request.post('/api/v1/pieces-entree', {
      headers: { ...entetes, 'idempotency-key': `tva-deductible-${Date.now()}` },
      data: {
        typePiece: 'PV_RECEPTION',
        dateReception: new Date().toISOString().slice(0, 10),
        dateFacture: new Date().toISOString().slice(0, 10),
        localisationReceptionId: LOCAL,
        fournisseurId: FOURNISSEUR,
        numeroFacture: `FAC-TVA-${Date.now()}`,
        lignes: [
          {
            categorieId: CATEGORIE,
            libelle: 'Vérification TVA déductible',
            quantiteRecue: 1,
            quantiteConforme: 1,
            prixUnitaireHt: '500000',
            montantTva: '90000',
          },
        ],
      },
    });
    expect(creation.status()).toBe(201);
    let piece = (await creation.json()) as Piece;
    pieceDeductible = piece.id;

    const soumission = await createur.request.post(`/api/v1/pieces-entree/${piece.id}/soumission`, {
      headers: { ...entetes, 'if-match': `"${piece.version}"` },
      data: {},
    });
    expect(soumission.status()).toBe(200);
    piece = (await soumission.json()) as Piece;

    const validation = await valideur.request.post(`/api/v1/pieces-entree/${piece.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${piece.version}"` },
      data: {},
    });
    expect(validation.status()).toBe(200);
    piece = (await validation.json()) as Piece;
    expect(piece.statut).toBe('VALIDEE');
    // Valeur d'origine hors taxes : la TVA récupérable n'est pas capitalisée.
    expect(piece.lignes[0]!.valeurOrigine).toBe('500000.00');

    expect(lignesEcriture(piece.id)).toBe('2441:500000.00:0.00 4011:0.00:590000.00 4451:90000.00:0.00');

    // 2. Catégorie à TVA non récupérable : la TVA est capitalisée, aucune ligne 4451.
    sql(
      `UPDATE referentiel.parametre_comptable_categorie SET tva_recuperable = false
       WHERE categorie_id = '${CATEGORIE}' AND statut = 'VALIDE'`,
    );
    const creationCapitalisee = await createur.request.post('/api/v1/pieces-entree', {
      headers: { ...entetes, 'idempotency-key': `tva-capitalisee-${Date.now()}` },
      data: {
        typePiece: 'PV_RECEPTION',
        dateReception: new Date().toISOString().slice(0, 10),
        dateFacture: new Date().toISOString().slice(0, 10),
        localisationReceptionId: LOCAL,
        fournisseurId: FOURNISSEUR,
        numeroFacture: `FAC-TVA2-${Date.now()}`,
        lignes: [
          {
            categorieId: CATEGORIE,
            libelle: 'Vérification TVA non récupérable',
            quantiteRecue: 1,
            quantiteConforme: 1,
            prixUnitaireHt: '500000',
            montantTva: '90000',
          },
        ],
      },
    });
    expect(creationCapitalisee.status()).toBe(201);
    let piece2 = (await creationCapitalisee.json()) as Piece;
    pieceCapitalisee = piece2.id;

    const soumission2 = await createur.request.post(`/api/v1/pieces-entree/${piece2.id}/soumission`, {
      headers: { ...entetes, 'if-match': `"${piece2.version}"` },
      data: {},
    });
    expect(soumission2.status()).toBe(200);
    piece2 = (await soumission2.json()) as Piece;

    const validation2 = await valideur.request.post(`/api/v1/pieces-entree/${piece2.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${piece2.version}"` },
      data: {},
    });
    expect(validation2.status()).toBe(200);
    piece2 = (await validation2.json()) as Piece;
    // TVA non récupérable : capitalisée dans la valeur d'origine (500000 + 90000).
    expect(piece2.lignes[0]!.valeurOrigine).toBe('590000.00');
    expect(lignesEcriture(piece2.id)).toBe('2441:590000.00:0.00 4011:0.00:590000.00');
  } finally {
    sql(`UPDATE referentiel.parametre_comptable_categorie SET tva_recuperable = true
         WHERE categorie_id = '${CATEGORIE}' AND statut = 'VALIDE'`);
    if (pieceDeductible) {
      sql(`SET session_replication_role = replica;
           DELETE FROM comptabilite.ligne_ecriture WHERE ecriture_id IN
             (SELECT id FROM comptabilite.ecriture WHERE source_type='PIECE_ENTREE' AND source_id='${pieceDeductible}');
           DELETE FROM comptabilite.ecriture WHERE source_type='PIECE_ENTREE' AND source_id='${pieceDeductible}';
           DELETE FROM patrimoine.bien WHERE piece_entree_id='${pieceDeductible}';
           DELETE FROM acquisition.ligne_piece_entree WHERE piece_entree_id='${pieceDeductible}';
           DELETE FROM acquisition.piece_entree WHERE id='${pieceDeductible}';
           SET session_replication_role = origin;`);
    }
    if (pieceCapitalisee) {
      sql(`SET session_replication_role = replica;
           DELETE FROM comptabilite.ligne_ecriture WHERE ecriture_id IN
             (SELECT id FROM comptabilite.ecriture WHERE source_type='PIECE_ENTREE' AND source_id='${pieceCapitalisee}');
           DELETE FROM comptabilite.ecriture WHERE source_type='PIECE_ENTREE' AND source_id='${pieceCapitalisee}';
           DELETE FROM patrimoine.bien WHERE piece_entree_id='${pieceCapitalisee}';
           DELETE FROM acquisition.ligne_piece_entree WHERE piece_entree_id='${pieceCapitalisee}';
           DELETE FROM acquisition.piece_entree WHERE id='${pieceCapitalisee}';
           SET session_replication_role = origin;`);
    }
    if (parametreEntiteId) sql(`DELETE FROM referentiel.parametre_entite WHERE id = '${parametreEntiteId}'`);
  }
});
