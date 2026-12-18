import type { ReactNode } from 'react';

import { EDITEUR, ouACompleter } from './editeur.js';

/**
 * Pages légales du site SIGP (modèles rédigés pour un service SaaS B2B en zone OHADA / UEMOA).
 * À faire valider par un juriste avant mise en ligne ; les informations de l'éditeur
 * proviennent de editeur.ts.
 */
export type PageLegale = 'cgu' | 'confidentialite' | 'mentions-legales';

const MISE_A_JOUR = '10 décembre 2026';

function Document({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="section">
      <article className="conteneur etroit document-legal">
        <p className="surtitre">Informations légales</p>
        <h1>{titre}</h1>
        <p className="mention">Dernière mise à jour : {MISE_A_JOUR}</p>
        {children}
      </article>
    </section>
  );
}

export function PageLegaleVue({ page }: { page: PageLegale }) {
  if (page === 'mentions-legales') return <MentionsLegales />;
  if (page === 'confidentialite') return <Confidentialite />;
  return <Conditions />;
}

function MentionsLegales() {
  const e = EDITEUR;
  return (
    <Document titre="Mentions légales">
      <h2>Éditeur du site et du service</h2>
      <p>
        <strong>{e.raisonSociale}</strong>, {ouACompleter(e.formeCapital)}
        <br />
        Siège : {ouACompleter(e.adresse)}
        <br />
        RCCM : {ouACompleter(e.rccm)} — N° de compte contribuable : {ouACompleter(e.ncc)}
        <br />
        Téléphone : {ouACompleter(e.telephone)} — E-mail : {ouACompleter(e.email)}
      </p>
      <p>Directeur de la publication : {ouACompleter(e.directeurPublication)}</p>
      <h2>Hébergement</h2>
      <p>{ouACompleter(e.hebergeur)}</p>
      <h2>Propriété intellectuelle</h2>
      <p>
        SIGP, ses logiciels, contenus, marques et logos sont la propriété de {e.raisonSociale} ou font l’objet
        d’une autorisation d’usage. Toute reproduction sans autorisation écrite est interdite.
      </p>
      <h2>Paiements</h2>
      <p>
        Les paiements en ligne (Mobile Money ou carte bancaire) sont traités par Paystack, prestataire de
        services de paiement.
        {` ${e.raisonSociale}`} n’a jamais accès à vos identifiants de paiement ni à vos numéros de carte.
      </p>
    </Document>
  );
}

function Conditions() {
  const e = EDITEUR;
  return (
    <Document titre="Conditions générales d’utilisation et de vente">
      <h2>1. Objet</h2>
      <p>
        Les présentes conditions régissent l’accès et l’utilisation du service en ligne SIGP (gestion du
        patrimoine et des immobilisations) édité par {e.raisonSociale} (« l’Éditeur »), par toute organisation
        cliente (« le Client ») et ses utilisateurs. Le service est destiné aux professionnels et aux
        administrations.
      </p>
      <h2>2. Inscription et compte</h2>
      <p>
        L’inscription crée un espace dédié au Client et un compte administrateur. Le Client garantit
        l’exactitude des informations fournies, la confidentialité de ses identifiants et la vérification de
        son adresse e-mail. Il est responsable des utilisateurs qu’il invite et des droits qu’il leur
        attribue.
      </p>
      <h2>3. Essai gratuit</h2>
      <p>
        Chaque nouvel espace bénéficie d’un essai gratuit de 14 jours, sans moyen de paiement. À son terme,
        sans souscription, l’espace passe en lecture seule : les données restent consultables et exportables.
      </p>
      <h2>4. Offres, prix et plafonds</h2>
      <p>
        Les offres, leurs modules et leurs plafonds (biens, utilisateurs, entités) sont décrits sur la page
        Tarifs. Les prix sont exprimés hors taxes en francs CFA ; la TVA applicable s’ajoute à la facture.
        L’Éditeur peut faire évoluer ses tarifs moyennant un préavis de 30 jours ; la période en cours reste
        facturée à l’ancien prix.
      </p>
      <h2>5. Paiement, durée et renouvellement</h2>
      <p>
        L’abonnement est mensuel ou annuel, payable d’avance en ligne, par Mobile Money ou carte bancaire, via
        Paystack. Chaque paiement confirmé donne lieu à une facture numérotée. Sans renouvellement à
        l’échéance, un délai de grâce de 7 jours s’applique, puis l’espace passe en lecture seule jusqu’au
        règlement. Les sommes versées ne sont pas remboursables, sauf disposition légale contraire.
      </p>
      <h2>6. Changement d’offre</h2>
      <p>
        La montée en gamme est immédiate ; les jours restants de la période payée sont déduits au prorata. Le
        passage à une offre inférieure intervient à l’échéance, sous réserve du respect de ses plafonds.
      </p>
      <h2>7. Données du Client</h2>
      <p>
        Le Client reste propriétaire de ses données. L’Éditeur les traite pour son compte, dans le seul but de
        fournir le service (voir la Politique de confidentialité). Le Client peut exporter l’intégralité de
        ses données et documents à tout moment, y compris après la fin de l’abonnement, son espace restant
        accessible en lecture seule. Les données sont supprimées à la demande écrite du Client.
      </p>
      <h2>8. Disponibilité et support</h2>
      <p>
        L’Éditeur met en œuvre les moyens raisonnables pour assurer la disponibilité et la sécurité du
        service, hors maintenance programmée annoncée à l’avance. Des engagements de niveau de service (SLA)
        peuvent être convenus dans le cadre de l’offre sur devis.
      </p>
      <h2>9. Responsabilité</h2>
      <p>
        Le service est un outil d’aide à la gestion ; les choix comptables, fiscaux et réglementaires restent
        de la responsabilité du Client. La responsabilité de l’Éditeur est limitée aux dommages directs et
        plafonnée aux sommes versées au titre des douze derniers mois.
      </p>
      <h2>10. Résiliation</h2>
      <p>
        Le Client peut cesser de renouveler son abonnement à tout moment. L’Éditeur peut suspendre un espace
        en cas d’impayé ou de manquement grave aux présentes, après notification.
      </p>
      <h2>11. Droit applicable</h2>
      <p>
        Les présentes sont régies par le droit ivoirien et les Actes uniformes OHADA. À défaut d’accord
        amiable, tout litige relève des juridictions compétentes d’Abidjan.
      </p>
      <p className="mention">Contact : {ouACompleter(e.email)}</p>
    </Document>
  );
}

function Confidentialite() {
  const e = EDITEUR;
  return (
    <Document titre="Politique de confidentialité">
      <p>
        {e.raisonSociale} traite des données personnelles dans le respect de la loi ivoirienne n° 2013-450 du
        19 juin 2013 relative à la protection des données à caractère personnel, sous le contrôle de l’ARTCI.
        {e.declarationArtci
          ? ` Référence de déclaration / autorisation ARTCI : ${e.declarationArtci}.`
          : ' Référence de déclaration ARTCI : [à compléter].'}
      </p>
      <h2>Données traitées</h2>
      <ul>
        <li>Inscription et compte : nom, prénom, e-mail professionnel, téléphone, organisation, pays.</li>
        <li>Demande de démonstration : coordonnées et informations sur votre besoin.</li>
        <li>Facturation : offre, factures, références de paiement (aucune donnée de compte Mobile Money).</li>
        <li>Utilisation du service : journaux de connexion et d’audit, à des fins de sécurité.</li>
        <li>
          Données saisies par le Client dans son espace (agents détenteurs de biens, etc.), traitées pour son
          compte.
        </li>
      </ul>
      <h2>Finalités et bases légales</h2>
      <ul>
        <li>Fournir le service et gérer l’abonnement (exécution du contrat).</li>
        <li>Facturer et respecter les obligations comptables et fiscales (obligation légale).</li>
        <li>Sécuriser le service et prévenir la fraude (intérêt légitime).</li>
        <li>Répondre aux demandes de démonstration (mesures précontractuelles).</li>
      </ul>
      <h2>Destinataires</h2>
      <p>
        Les équipes habilitées de {e.raisonSociale}, l’hébergeur du service ({ouACompleter(e.hebergeur)}) et
        Paystack pour les paiements. Aucune donnée n’est vendue ni cédée à des fins publicitaires.
      </p>
      <h2>Durées de conservation</h2>
      <ul>
        <li>
          Compte et données du Client : durée de la relation, puis jusqu’à leur suppression à la demande du
          Client.
        </li>
        <li>Factures : durée imposée par les obligations comptables et fiscales.</li>
        <li>
          Demandes de démonstration : durée de la relation commerciale ; suppression sur simple demande.
        </li>
        <li>
          Journaux de sécurité et d’audit : durée nécessaire à la sécurité du service et à la preuve des
          opérations.
        </li>
      </ul>
      <h2>Vos droits</h2>
      <p>
        Vous disposez d’un droit d’accès, de rectification, d’opposition et de suppression de vos données.
        Écrivez à {ouACompleter(e.emailDonnees || e.email)}. Vous pouvez également saisir l’ARTCI.
      </p>
      <h2>Sécurité</h2>
      <p>
        Espaces clients cloisonnés au niveau de la base de données, chiffrement des échanges, journalisation
        des accès, authentification renforcée disponible.
      </p>
    </Document>
  );
}
