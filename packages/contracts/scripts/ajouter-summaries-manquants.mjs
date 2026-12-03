import { readFileSync, writeFileSync } from 'node:fs';

const chemin = new URL('../openapi.yaml', import.meta.url);
let text = readFileSync(chemin, 'utf8');

const summaries = {
  listerPolicesAssurance: "Lister les polices d'assurance",
  creerPoliceAssurance: "Créer une police d'assurance",
  listerFichesVehicule: 'Lister les fiches véhicule',
  creerFicheVehicule: 'Créer une fiche véhicule',
  listerBaux: 'Lister les baux',
  creerBail: 'Créer un bail',
  listerPiecesMro: 'Lister les pièces MRO',
  creerPieceMro: 'Créer une pièce MRO',
  consommerPieceMro: 'Consommer une pièce MRO',
  listerDemandesEquipement: "Lister les demandes d'équipement",
  creerDemandeEquipement: "Créer une demande d'équipement",
  validerDemandeEquipement: "Valider une demande d'équipement",
  listerPretsBiens: 'Lister les prêts de biens',
  creerPretBien: 'Créer un prêt de bien',
  retournerPretBien: "Enregistrer le retour d'un prêt",
};

for (const [oid, sm] of Object.entries(summaries)) {
  const re = new RegExp(`(operationId: ${oid}\\n)(?!      summary:)`);
  const next = text.replace(re, `$1      summary: ${sm}\n`);
  console.log(oid, next === text ? 0 : 1);
  text = next;
}

writeFileSync(chemin, text);
