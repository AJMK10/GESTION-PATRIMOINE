import pg from 'pg';

const c = new pg.Client({
  connectionString: process.env.DATABASE_URL || 'postgresql://sigp:sigp@localhost:5432/sigp',
});
await c.connect();
const camp = await c.query(
  `SELECT numero, statut FROM inventaire.campagne ORDER BY cree_le DESC LIMIT 3`,
);
const ec = await c.query(
  `SELECT e.statut, e.type_ecart, b.code_bien
   FROM inventaire.ecart_inventaire e
   LEFT JOIN patrimoine.bien b ON b.id = e.bien_id
   ORDER BY e.cree_le DESC LIMIT 10`,
);
const bi = await c.query(
  `SELECT code_bien, statut, mode_sortie, date_sortie
   FROM patrimoine.bien WHERE code_bien = 'BIEN-000001'`,
);
const dso = await c.query(
  `SELECT numero, statut FROM sortie.dossier_sortie ORDER BY cree_le DESC LIMIT 3`,
);
const exs = await c.query(
  `SELECT numero, statut, mode_sortie FROM sortie.execution_sortie ORDER BY cree_le DESC LIMIT 3`,
);
console.log(JSON.stringify({ campagnes: camp.rows, ecarts: ec.rows, bien: bi.rows, dossiers: dso.rows, executions: exs.rows }, null, 2));
await c.end();
