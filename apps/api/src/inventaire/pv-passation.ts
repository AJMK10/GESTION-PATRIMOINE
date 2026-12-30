import { type Donnees, empreinteContenu, envelopper, rendreGabarit } from '../socle/documents/gabarits.js';

/**
 * Procès-verbal de passation de service entre comptables-matières (EF-PUB-02).
 * Gabarit fixe : rendu avec échappement HTML de chaque valeur, dans l'enveloppe A4 commune
 * (politique de sécurité stricte, empreinte SHA-256 du contenu en pied de page).
 */
const GABARIT_PV_PASSATION = `<header class="entete">
  <div><strong>{{entite.raisonSociale}}</strong><br>{{entite.code}}</div>
  <div class="ref">N° {{passation.numero}}<br>Date de la passation : {{passation.date}}</div>
</header>
{{#projet}}<p style="text-align:center;color:#b45309;font-weight:700;letter-spacing:.1em">PROJET — NON APPROUVÉ</p>{{/projet}}
<h1>Procès-verbal de passation de service</h1>
<p>Le {{passation.date}}, il a été procédé à la passation de service entre le comptable-matières sortant et le
comptable-matières entrant de <strong>{{entite.raisonSociale}}</strong>, après inventaire contradictoire des biens
dont le comptable sortant avait la garde.</p>
<table>
  <thead><tr><th></th><th>Comptable sortant</th><th>Comptable entrant</th></tr></thead>
  <tbody>
    <tr><th>Nom et prénoms</th><td>{{sortant.nomComplet}}</td><td>{{entrant.nomComplet}}</td></tr>
    <tr><th>Matricule</th><td>{{sortant.matricule}}</td><td>{{entrant.matricule}}</td></tr>
    <tr><th>Fonction</th><td>{{sortant.fonction}}</td><td>{{entrant.fonction}}</td></tr>
    <tr><th>Acte de nomination</th><td>{{sortant.acte}}</td><td>{{entrant.acte}}</td></tr>
    <tr><th>Période</th><td>Du {{sortant.depuis}} au {{passation.date}}</td><td>À compter du {{passation.date}}</td></tr>
  </tbody>
</table>
<h2>1. Inventaire contradictoire</h2>
<p>Campagne <strong>{{campagne.code}}</strong> — {{campagne.libelle}}, menée du {{campagne.debut}} au {{campagne.fin}},
en présence des deux comptables.</p>
<table>
  <tbody>
    <tr><th>Biens inscrits à la date de l’inventaire</th><td>{{bilan.theoriques}}</td></tr>
    <tr><th>Valeur d’origine des biens inscrits</th><td>{{bilan.valeurTheorique}}</td></tr>
    <tr><th>Biens retrouvés conformes</th><td>{{bilan.conformes}}</td></tr>
    <tr><th>Biens retrouvés ailleurs que dans leur local</th><td>{{bilan.deplaces}}</td></tr>
    <tr><th>Biens retrouvés dans un autre état</th><td>{{bilan.changementsEtat}}</td></tr>
    <tr><th>Biens manquants</th><td><strong>{{bilan.manquants}}</strong> (valeur d’origine {{bilan.valeurManquants}})</td></tr>
    <tr><th>Biens trouvés en plus, non inscrits</th><td>{{bilan.excedentaires}}</td></tr>
    <tr><th>Biens actifs non couverts par l’inventaire</th><td>{{bilan.nonInventories}}</td></tr>
  </tbody>
</table>
{{#aManquants}}<h3>Biens manquants</h3>
<table>
  <thead><tr><th>#</th><th>Code</th><th>Désignation</th><th>Valeur d’origine</th><th>Décision sur l’écart</th></tr></thead>
  <tbody>{{#manquantsListe}}<tr><td>{{rang}}</td><td>{{code}}</td><td>{{libelle}}</td><td>{{valeur}}</td><td>{{decision}}</td></tr>{{/manquantsListe}}</tbody>
</table>{{/aManquants}}
<h2>2. Réserves</h2>
{{#reserves}}<p>• <strong>{{auteur}}</strong> — {{nature}}{{#bien}} ({{bien}}){{/bien}} : {{description}}</p>{{/reserves}}
{{^reserves}}<p>Aucune réserve : le comptable entrant prend en charge l’ensemble des biens inventoriés.</p>{{/reserves}}
{{#observations}}<h2>3. Observations</h2><p>{{observations}}</p>{{/observations}}
<p>Le comptable sortant est déchargé de la garde des biens à la date de la passation, sauf pour les manquants
et les points ayant fait l’objet de réserves. Le comptable entrant en prend la charge à compter de la même date.</p>
<section class="signatures">
  <div><h3>Le comptable sortant</h3>{{#signatureSortant}}<p class="signe">✔ {{texte}}</p>{{/signatureSortant}}{{^signatureSortant}}<p class="a-signer">Lu et approuvé — date et signature :</p>{{/signatureSortant}}</div>
  <div><h3>Le comptable entrant</h3>{{#signatureEntrant}}<p class="signe">✔ {{texte}}</p>{{/signatureEntrant}}{{^signatureEntrant}}<p class="a-signer">Lu et approuvé, sous les réserves ci-dessus — date et signature :</p>{{/signatureEntrant}}</div>
</section>
<section class="signatures" style="grid-template-columns:1fr">
  <div><h3>L’autorité qui approuve</h3>{{#approbation}}<p class="signe">✔ {{texte}}</p>{{/approbation}}{{^approbation}}<p class="a-signer">Vu et approuvé — date, nom et signature :</p>{{/approbation}}</div>
</section>
{{#entite.mentionsLegales}}<p class="mentions">{{entite.mentionsLegales}}</p>{{/entite.mentionsLegales}}`;

export const MODELE_PV_PASSATION = 'PV_PASSATION standard v1';

export function rendrePvPassation(
  donnees: Donnees,
  genereLe = new Date(),
  logo: string | null = null,
): { html: string; empreinte: string } {
  // Les signatures font partie du contenu approuvé : l'empreinte les couvre.
  const corps = rendreGabarit(GABARIT_PV_PASSATION, donnees);
  const empreinte = empreinteContenu(corps);
  const titre = `PV de passation de service ${String((donnees['passation'] as Donnees | undefined)?.['numero'] ?? '')}`;
  return {
    html: envelopper({ titre, corps, empreinte, modele: MODELE_PV_PASSATION, genereLe, logo }),
    empreinte,
  };
}
