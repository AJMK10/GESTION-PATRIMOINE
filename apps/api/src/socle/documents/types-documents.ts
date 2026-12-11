import type { Donnees } from './gabarits.js';

/** Types de documents générés disposant d'un modèle personnalisable (WKF-04). */
export const TYPES_DOCUMENTS = ['PV_PRISE_EN_CHARGE', 'PV_DECHARGE', 'BORDEREAU_TRANSFERT'] as const;
export type TypeDocument = (typeof TYPES_DOCUMENTS)[number];

export const LIBELLES_TYPES: Record<TypeDocument, string> = {
  PV_PRISE_EN_CHARGE: 'PV de prise en charge (affectation)',
  PV_DECHARGE: 'PV de décharge (restitution)',
  BORDEREAU_TRANSFERT: 'Bordereau de transfert',
};

/** Variables utilisables dans les gabarits, avec leur description (aide de l'éditeur). */
export const VARIABLES_DOCUMENTS: { chemin: string; description: string }[] = [
  { chemin: 'entite.code', description: 'Code de l’organisation' },
  { chemin: 'entite.raisonSociale', description: 'Raison sociale' },
  { chemin: 'entite.mentionsLegales', description: 'Mentions légales' },
  { chemin: 'piece.numero', description: 'Numéro de la pièce' },
  { chemin: 'piece.type', description: 'Type de pièce (libellé)' },
  { chemin: 'piece.dateEffet', description: 'Date d’effet (jj/mm/aaaa)' },
  { chemin: 'piece.typeAffectation', description: 'Type d’affectation' },
  { chemin: 'piece.typeTransfert', description: 'Type de transfert' },
  { chemin: 'piece.motif', description: 'Motif' },
  { chemin: 'piece.observations', description: 'Observations' },
  { chemin: 'piece.dateRetourPrevue', description: 'Date de retour prévue' },
  { chemin: 'piece.dateExpeditionPrevue', description: 'Date d’expédition prévue' },
  { chemin: 'piece.transporteur', description: 'Transporteur' },
  { chemin: 'piece.referenceTransport', description: 'Référence de transport' },
  { chemin: 'piece.initiePar', description: 'Auteur de la pièce' },
  { chemin: 'piece.validePar', description: 'Valideur de la pièce' },
  { chemin: 'piece.valideLe', description: 'Date de validation' },
  { chemin: 'detenteur', description: 'Section : détenteur agent (absente si détention par une structure)' },
  { chemin: 'detenteur.nomComplet', description: 'Détenteur : nom et prénoms' },
  { chemin: 'detenteur.matricule', description: 'Détenteur : matricule' },
  { chemin: 'detenteur.fonction', description: 'Détenteur : fonction' },
  { chemin: 'restituant', description: 'Section : agent qui restitue (décharge)' },
  { chemin: 'restituant.nomComplet', description: 'Restituant : nom et prénoms' },
  { chemin: 'restituant.matricule', description: 'Restituant : matricule' },
  { chemin: 'restituant.fonction', description: 'Restituant : fonction' },
  { chemin: 'structure.libelle', description: 'Structure de destination / détentrice' },
  { chemin: 'localisation.libelle', description: 'Local de destination' },
  { chemin: 'site.libelle', description: 'Site de destination' },
  { chemin: 'destination.entite', description: 'Entité de destination (transfert inter-entités)' },
  { chemin: 'biens', description: 'Section répétée : un passage par bien' },
  { chemin: 'biens.rang', description: 'Bien : numéro de ligne' },
  { chemin: 'biens.code', description: 'Bien : code' },
  { chemin: 'biens.libelle', description: 'Bien : désignation' },
  { chemin: 'biens.categorie', description: 'Bien : catégorie' },
  { chemin: 'biens.numeroSerie', description: 'Bien : numéro de série' },
  { chemin: 'biens.etat', description: 'Bien : état constaté' },
  { chemin: 'biens.origine', description: 'Bien : local d’origine' },
  { chemin: 'biens.constat', description: 'Bien : constat (restitution / réception)' },
  { chemin: 'nombreBiens', description: 'Nombre de biens' },
  { chemin: 'signatures', description: 'Section répétée : signatures recueillies' },
  { chemin: 'signatures.qualite', description: 'Signature : qualité du signataire' },
  { chemin: 'signatures.nom', description: 'Signature : nom du signataire' },
  { chemin: 'signatures.date', description: 'Signature : date et heure' },
  { chemin: 'signatures.mode', description: 'Signature : mode (portail, tablette, papier)' },
];

export const CHEMINS_VARIABLES = VARIABLES_DOCUMENTS.map((v) => v.chemin);

const ENTETE = `<header class="entete">
  <div><strong>{{entite.raisonSociale}}</strong><br>{{entite.code}}</div>
  <div class="ref">N° {{piece.numero}}<br>Date d’effet : {{piece.dateEffet}}</div>
</header>`;

const TABLE_BIENS = `<table>
  <thead><tr><th>#</th><th>Code</th><th>Désignation</th><th>Catégorie</th><th>N° de série</th><th>État</th></tr></thead>
  <tbody>{{#biens}}<tr><td>{{rang}}</td><td>{{code}}</td><td>{{libelle}}</td><td>{{categorie}}</td><td>{{numeroSerie}}</td><td>{{etat}}</td></tr>{{/biens}}</tbody>
</table>
<p>Nombre de biens : <strong>{{nombreBiens}}</strong></p>`;

const SIGNATURES_RECUEILLIES = `{{#signatures}}<p class="signe">✔ Signé par {{nom}} ({{qualite}}) le {{date}} — {{mode}}</p>{{/signatures}}{{^signatures}}<p class="a-signer">Lu et approuvé — date et signature :</p>{{/signatures}}`;

const MENTIONS = `{{#entite.mentionsLegales}}<p class="mentions">{{entite.mentionsLegales}}</p>{{/entite.mentionsLegales}}`;

/** Gabarits standard (utilisés tant que l'organisation n'a pas validé son propre modèle). */
export const GABARITS_STANDARD: Record<TypeDocument, string> = {
  PV_PRISE_EN_CHARGE: `${ENTETE}
<h1>Procès-verbal de prise en charge</h1>
<p>Le présent procès-verbal constate la remise des biens désignés ci-dessous à
{{#detenteur}}<strong>{{nomComplet}}</strong> (matricule {{matricule}}{{#fonction}}, {{fonction}}{{/fonction}}){{/detenteur}}{{^detenteur}}<strong>{{structure.libelle}}</strong>{{/detenteur}},
au titre d’une affectation {{piece.typeAffectation}}, au local <strong>{{localisation.libelle}}</strong>{{#site.libelle}} ({{site.libelle}}){{/site.libelle}}.</p>
{{#piece.dateRetourPrevue}}<p>Date de retour prévue : {{piece.dateRetourPrevue}}.</p>{{/piece.dateRetourPrevue}}
${TABLE_BIENS}
{{#piece.observations}}<p>Observations : {{piece.observations}}</p>{{/piece.observations}}
<p>Le détenteur reconnaît avoir reçu les biens en bon état apparent, sauf réserves mentionnées ci-dessus, et s’engage à en assurer la garde, l’usage conforme et la restitution sur demande.</p>
<section class="signatures">
  <div><h3>Pour l’organisation</h3><p>{{piece.validePar}}</p><p>Validé le {{piece.valideLe}}</p></div>
  <div><h3>Le détenteur</h3>${SIGNATURES_RECUEILLIES}</div>
</section>
${MENTIONS}`,
  PV_DECHARGE: `${ENTETE}
<h1>Procès-verbal de décharge</h1>
<p>Le présent procès-verbal constate la restitution par
{{#restituant}}<strong>{{nomComplet}}</strong> (matricule {{matricule}}{{#fonction}}, {{fonction}}{{/fonction}}){{/restituant}}{{^restituant}}<strong>{{structure.libelle}}</strong>{{/restituant}}
des biens désignés ci-dessous{{#piece.motif}}, motif : {{piece.motif}}{{/piece.motif}}.</p>
<table>
  <thead><tr><th>#</th><th>Code</th><th>Désignation</th><th>N° de série</th><th>État</th><th>Constat</th></tr></thead>
  <tbody>{{#biens}}<tr><td>{{rang}}</td><td>{{code}}</td><td>{{libelle}}</td><td>{{numeroSerie}}</td><td>{{etat}}</td><td>{{constat}}</td></tr>{{/biens}}</tbody>
</table>
<p>Nombre de biens : <strong>{{nombreBiens}}</strong></p>
{{#piece.observations}}<p>Observations : {{piece.observations}}</p>{{/piece.observations}}
<p>La signature du présent procès-verbal décharge le détenteur de la garde des biens restitués.</p>
<section class="signatures">
  <div><h3>Pour l’organisation</h3><p>{{piece.validePar}}</p><p>Validé le {{piece.valideLe}}</p></div>
  <div><h3>Le restituant</h3>${SIGNATURES_RECUEILLIES}</div>
</section>
${MENTIONS}`,
  BORDEREAU_TRANSFERT: `${ENTETE}
<h1>Bordereau de transfert</h1>
<p>Transfert {{piece.typeTransfert}} vers {{#destination.entite}}l’entité <strong>{{destination.entite}}</strong>, {{/destination.entite}}le local <strong>{{localisation.libelle}}</strong>{{#site.libelle}} ({{site.libelle}}){{/site.libelle}}{{#structure.libelle}}, structure {{structure.libelle}}{{/structure.libelle}}.</p>
{{#detenteur}}<p>Détenteur à destination : {{nomComplet}} (matricule {{matricule}}).</p>{{/detenteur}}
<p>Expédition prévue le {{piece.dateExpeditionPrevue}}{{#piece.transporteur}} — transporteur : {{piece.transporteur}}{{/piece.transporteur}}{{#piece.referenceTransport}} (réf. {{piece.referenceTransport}}){{/piece.referenceTransport}}.</p>
<table>
  <thead><tr><th>#</th><th>Code</th><th>Désignation</th><th>N° de série</th><th>Local d’origine</th><th>État au départ</th></tr></thead>
  <tbody>{{#biens}}<tr><td>{{rang}}</td><td>{{code}}</td><td>{{libelle}}</td><td>{{numeroSerie}}</td><td>{{origine}}</td><td>{{etat}}</td></tr>{{/biens}}</tbody>
</table>
<p>Nombre de biens : <strong>{{nombreBiens}}</strong></p>
{{#piece.motif}}<p>Motif : {{piece.motif}}</p>{{/piece.motif}}
<section class="signatures">
  <div><h3>L’expéditeur</h3><p>{{piece.validePar}}</p><p>Validé le {{piece.valideLe}}</p></div>
  <div><h3>Le réceptionnaire</h3>${SIGNATURES_RECUEILLIES}</div>
</section>
${MENTIONS}`,
};

/** Données fictives pour l'aperçu d'un gabarit dans l'éditeur. */
export function donneesExemple(type: TypeDocument): Donnees {
  return {
    entite: {
      code: 'DEMO',
      raisonSociale: 'Organisation de démonstration',
      mentionsLegales: 'Mentions légales de l’organisation.',
    },
    piece: {
      numero:
        type === 'BORDEREAU_TRANSFERT'
          ? 'BTR-DEMO-2026-000012'
          : type === 'PV_DECHARGE'
            ? 'PVD-DEMO-2026-000007'
            : 'PPC-DEMO-2026-000031',
      type: LIBELLES_TYPES[type],
      dateEffet: '15/12/2026',
      typeAffectation: 'individuelle',
      typeTransfert: 'inter-sites',
      motif: type === 'PV_DECHARGE' ? 'Départ en mission longue durée' : null,
      observations: 'Chargeur et sacoche fournis.',
      dateRetourPrevue: null,
      dateExpeditionPrevue: '16/12/2026',
      transporteur: 'Service logistique',
      referenceTransport: 'LIV-4521',
      initiePar: 'Awa Bamba',
      validePar: 'Kouassi Traoré',
      valideLe: '15/12/2026',
    },
    detenteur: { nomComplet: 'Ibrahim Koné', matricule: 'MAT-0042', fonction: 'Chargé d’études' },
    restituant: { nomComplet: 'Ibrahim Koné', matricule: 'MAT-0042', fonction: 'Chargé d’études' },
    structure: { libelle: 'Direction des études' },
    localisation: { libelle: 'Bureau 204' },
    site: { libelle: 'Siège — Plateau' },
    destination: { entite: null },
    biens: [
      {
        rang: 1,
        code: 'INF-000123',
        libelle: 'Ordinateur portable',
        categorie: 'Matériel informatique',
        numeroSerie: 'PF3K21',
        etat: 'Bon',
        origine: 'Magasin central',
        constat: 'Conforme',
      },
      {
        rang: 2,
        code: 'MOB-000877',
        libelle: 'Fauteuil de bureau',
        categorie: 'Mobilier',
        numeroSerie: '',
        etat: 'Bon',
        origine: 'Magasin central',
        constat: 'Rayure légère',
      },
    ],
    nombreBiens: 2,
    signatures: [],
  };
}
