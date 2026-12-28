import { economieAnnuelle } from './exploitation-offres-donnees.js';
import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { Trait } from './trait.js';

interface DevisPaquets {
  nombre: number;
  ht: number;
  tauxTva: number;
  tva: number;
  ttc: number;
  jusquAu: string;
}

interface Facture {
  id: string;
  numero: string | null;
  offre: string;
  periodicite: string;
  periodeDebut: string;
  periodeFin: string;
  montantHt: number;
  tauxTva: number;
  montantTva: number;
  montantTtc: number;
  statut: string;
  emiseLe: string;
  payeeLe: string | null;
}

interface EtatAbonnement {
  etat: 'ESSAI' | 'ESSAI_EXPIRE' | 'ACTIF' | 'A_RENOUVELER' | 'IMPAYE' | 'SUSPENDU' | 'RESILIE';
  lectureSeule: boolean;
  joursRestants: number | null;
  /** Date d'effet d'une résiliation demandée (YYYY-MM-DD), NULL si aucune en cours. */
  finPrevue: string | null;
  resiliationDemandeeLe: string | null;
  offre: Offre & {
    plafondUtilisateurs: number | null;
    plafondBiensOffre: number | null;
    paquet: { biens: number; prixMensuel: number; prixAnnuel: number } | null;
  };
  /** Paquets de biens payés, biens qu'ils ajoutent, biens offerts par Burinfort. */
  paquets: number;
  biensAchetes: number;
  biensOfferts: number;
  tauxTva: number | null;
  periodicite: 'MENSUELLE' | 'ANNUELLE';
  finEssai: string | null;
  prochaineEcheance: string | null;
  utilisation: { biens: number; utilisateurs: number };
  factures: Facture[];
  modules: { code: string; libelle: string; inclus: boolean }[];
  paiementEnLigne: { disponible: boolean; mode: string; moyens: string[]; modeTest: boolean };
}

interface Offre {
  clientele?: string[];
  code: string;
  libelle: string;
  prixMensuel: number | null;
  prixAnnuel: number | null;
  plafondBiens: number | null;
  surDevis: boolean;
}

interface Paiement {
  id: string;
  statut: 'EN_ATTENTE' | 'REUSSI' | 'ECHOUE';
  montant: number;
  urlPaiement: string | null;
  motifEchec: string | null;
  numeroFacture: string | null;
}

/** Historique des transactions (abonnement passé comme actuel) : chaque tentative de paiement. */
interface PaiementHistorique {
  id: string;
  creeLe: string;
  statut: 'EN_ATTENTE' | 'REUSSI' | 'ECHOUE';
  montant: number;
  moyen: string;
  motifEchec: string | null;
  factureId: string;
  numeroFacture: string | null;
  offre: string;
  periodeDebut: string;
  periodeFin: string;
}

const MOYENS: Record<string, { libelle: string; couleur: string }> = {
  wave: { libelle: 'Wave', couleur: '#1dc8f2' },
  orange: { libelle: 'Orange Money', couleur: '#ff7900' },
  mtn: { libelle: 'MTN MoMo', couleur: '#ffcb05' },
  moov: { libelle: 'Moov Money', couleur: '#0066b3' },
  djamo: { libelle: 'Djamo', couleur: '#111827' },
  paystack: { libelle: 'Paystack', couleur: '#0ba4db' },
  carte: { libelle: 'Carte bancaire', couleur: '#334155' },
  mobile_money: { libelle: 'Mobile Money', couleur: '#f59e0b' },
};

const LIBELLES_ETAT: Record<EtatAbonnement['etat'], string> = {
  ESSAI: 'Essai gratuit',
  ESSAI_EXPIRE: 'Essai terminé',
  ACTIF: 'Actif',
  A_RENOUVELER: 'À renouveler',
  IMPAYE: 'Impayé',
  SUSPENDU: 'Suspendu',
  RESILIE: 'Résilié',
};

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
const fr = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export interface PaiementTermine {
  id: string;
  reussi: boolean;
  numeroFacture: string | null;
  motifEchec: string | null;
}

const terminer = (p: Paiement): PaiementTermine => ({
  id: p.id,
  reussi: p.statut === 'REUSSI',
  numeroFacture: p.numeroFacture,
  // Annulé par le client : pas encore d'échec chez le prestataire, donc pas de motif.
  motifEchec: p.statut === 'ECHOUE' ? p.motifEchec : null,
});

interface Proprietes {
  /** Un particulier ne voit que les offres pour particuliers, et inversement. */
  particulier: boolean;
  entiteId: string;
  peutPayer: boolean;
  filtresInitiaux?: Record<string, string> | undefined;
  /** Issue connue : l'application relit les droits et montre le cadenas ouvert ou fermé. */
  onIssuePaiement: (entiteId: string, p: PaiementTermine) => Promise<void>;
}

/** Abonnement SaaS : état, consommation, paiement en ligne et factures. */
export function Abonnement({
  entiteId,
  particulier,
  peutPayer,
  filtresInitiaux,
  onIssuePaiement,
}: Proprietes) {
  const [etat, setEtat] = useState<EtatAbonnement | null>(null);
  const [offres, setOffres] = useState<Offre[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [offre, setOffre] = useState('');
  const [periodicite, setPeriodicite] = useState<'MENSUELLE' | 'ANNUELLE'>('MENSUELLE');
  const [moyen, setMoyen] = useState('wave');
  /** Paquets inclus dans le paiement d'abonnement (même offre), et paquets à acheter tout de suite. */
  const [paquetsAbo, setPaquetsAbo] = useState(0);
  const [paquetsAchat, setPaquetsAchat] = useState(1);
  /** Montant exact de l'achat de paquets, calculé par le serveur comme au paiement. */
  const [devis, setDevis] = useState<DevisPaquets | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [suivi, setSuivi] = useState<Paiement | null>(null);
  const [historique, setHistorique] = useState<PaiementHistorique[]>([]);

  const charger = useCallback(async () => {
    try {
      const e = await appeler<EtatAbonnement>('/api/v1/abonnement', { entiteId });
      setEtat(e);
      setOffre((o) => o || e.offre.code);
      setPeriodicite(e.periodicite);
      setPaquetsAbo(e.paquets);
      setMoyen((m) => (e.paiementEnLigne.moyens.includes(m) ? m : (e.paiementEnLigne.moyens[0] ?? m)));
      setErreur(null);
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Abonnement indisponible.');
    }
  }, [entiteId]);

  const chargerHistorique = useCallback(async () => {
    try {
      setHistorique(await appeler<PaiementHistorique[]>('/api/v1/abonnement/paiements', { entiteId }));
    } catch {
      // L'historique est secondaire : une panne ne doit pas bloquer l'affichage de l'abonnement.
    }
  }, [entiteId]);

  useEffect(() => {
    void chargerHistorique();
  }, [chargerHistorique]);

  useEffect(() => {
    void charger();
    void fetch('/api/v1/public/offres')
      .then((r) => r.json() as Promise<Offre[]>)
      .then((liste) =>
        setOffres(
          liste.filter((o) => !o.surDevis && (o.clientele?.includes('PARTICULIER') ?? false) === particulier),
        ),
      )
      .catch(() => undefined);
  }, [charger, particulier]);

  // Le montant affiché vient du serveur : c'est celui qui sera demandé au paiement, TVA comprise.
  const avecPaquets = !!etat?.offre.paquet && etat.etat === 'ACTIF';
  useEffect(() => {
    if (!avecPaquets) return;
    let actif = true;
    setDevis(null);
    const minuterie = setTimeout(() => {
      appeler<DevisPaquets | null>(`/api/v1/abonnement/paquets/devis?nombre=${paquetsAchat}`, { entiteId })
        .then((d) => {
          if (actif) setDevis(d);
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      actif = false;
      clearTimeout(minuterie);
    };
  }, [avecPaquets, paquetsAchat, entiteId]);

  // Retour depuis la page de paiement : on suit le paiement jusqu'à son issue.
  const paiementRetour = filtresInitiaux?.['paiement'];
  const retourAnnule = filtresInitiaux?.['retour'] === 'echec';
  useEffect(() => {
    if (!paiementRetour) return;
    let actif = true;
    let essais = 0;
    const suivre = async () => {
      try {
        const p = await appeler<Paiement>(`/api/v1/abonnement/paiements/${paiementRetour}`, { entiteId });
        if (!actif) return;
        setSuivi(p);
        if (p.statut === 'EN_ATTENTE' && !retourAnnule && essais++ < 20) {
          setTimeout(() => void suivre(), 3000);
        } else {
          void charger();
          void chargerHistorique();
          if (p.statut !== 'EN_ATTENTE' || retourAnnule) void onIssuePaiement(entiteId, terminer(p));
        }
      } catch {
        if (actif) setErreur('Impossible de vérifier le paiement.');
      }
    };
    void suivre();
    return () => {
      actif = false;
    };
  }, [paiementRetour, retourAnnule, entiteId, charger, chargerHistorique, onIssuePaiement]);

  /**
   * Le client peut avoir payé sans être renvoyé ici (page du prestataire bloquée, onglet fermé) :
   * on relit ses paiements récents encore en attente, à l'ouverture et au retour arrière du navigateur.
   */
  const verifierEnAttente = useCallback(async () => {
    try {
      const liste = await appeler<PaiementHistorique[]>('/api/v1/abonnement/paiements', { entiteId });
      const recents = liste
        .filter((p) => p.statut === 'EN_ATTENTE' && Date.now() - Date.parse(p.creeLe) < 24 * 3600 * 1000)
        .slice(0, 5);
      let resolu = false;
      let reussi: Paiement | null = null;
      for (const { id } of recents) {
        const p = await appeler<Paiement>(`/api/v1/abonnement/paiements/${id}`, { entiteId });
        if (p.statut === 'EN_ATTENTE') continue;
        resolu = true;
        if (p.statut === 'REUSSI') reussi ??= p;
      }
      if (reussi) setSuivi(reussi);
      if (resolu) await Promise.all([charger(), chargerHistorique()]);
      if (reussi) await onIssuePaiement(entiteId, terminer(reussi));
    } catch {
      // Vérification de confort : le webhook et la relance horaire restent les filets de sécurité.
    }
  }, [entiteId, charger, chargerHistorique, onIssuePaiement]);

  useEffect(() => {
    if (!paiementRetour) void verifierEnAttente();
    const auRetourArriere = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setEnvoi(false);
      void verifierEnAttente();
    };
    window.addEventListener('pageshow', auRetourArriere);
    return () => window.removeEventListener('pageshow', auRetourArriere);
  }, [paiementRetour, verifierEnAttente]);

  async function payer(achatPaquets?: number) {
    setEnvoi(true);
    setErreur(null);
    try {
      const corps =
        achatPaquets !== undefined && etat
          ? {
              moyen,
              offre: etat.offre.code,
              periodicite: etat.periodicite,
              paquets: etat.paquets + achatPaquets,
            }
          : {
              moyen,
              offre,
              periodicite,
              ...(etat && offre === etat.offre.code && etat.offre.paquet ? { paquets: paquetsAbo } : {}),
            };
      const p = await appeler<Paiement>('/api/v1/abonnement/paiements', {
        entiteId,
        method: 'POST',
        corps,
      });
      if (p.urlPaiement) window.location.href = p.urlPaiement;
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Paiement impossible.');
      setEnvoi(false);
    }
  }

  /** Résiliation signée électroniquement : l'attestation s'ouvre pour lecture avant la signature. */
  async function resilier() {
    const motif = window.prompt('Pouvez-vous nous dire pourquoi vous résiliez (facultatif) ?', '') ?? null;
    // Fenêtre ouverte dans le même tick que le clic : passé ce tick (par ex. après un await
    // réseau), certains navigateurs ne considèrent plus l'appel comme déclenché par un geste
    // utilisateur et bloquent la popup. Son contenu est injecté une fois l'aperçu reçu.
    const fenetre = window.open('', '_blank');
    if (!fenetre) {
      setErreur('Autorisez les fenêtres pop-up pour lire l’attestation avant de la signer.');
      return;
    }
    try {
      const apercu = await appeler<{ html: string; empreinte: string }>(
        '/api/v1/abonnement/resiliation/apercu',
        {
          entiteId,
          method: 'POST',
          corps: { motif },
        },
      );
      fenetre.document.write(apercu.html);
      fenetre.document.close();
      if (
        !window.confirm(
          'Après lecture de l’attestation ouverte dans le nouvel onglet : confirmez-vous la résiliation par signature électronique ? Cette action est sans remboursement.',
        )
      ) {
        return;
      }
      await appeler('/api/v1/abonnement/resiliation', {
        entiteId,
        method: 'POST',
        corps: { motif, empreinte: apercu.empreinte, attestationLecture: true },
      });
      setMessage('Résiliation signée et enregistrée. Un e-mail de confirmation vous a été envoyé.');
      await charger();
    } catch (err) {
      fenetre.close();
      setErreur(err instanceof ErreurApi ? err.message : 'Résiliation impossible.');
    }
  }

  async function annulerResiliation() {
    if (!window.confirm('Annuler la résiliation en cours et poursuivre votre abonnement ?')) return;
    try {
      await appeler('/api/v1/abonnement/resiliation', { entiteId, method: 'DELETE' });
      setMessage('Résiliation annulée : votre abonnement se poursuit normalement.');
      await charger();
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Annulation impossible.');
    }
  }

  if (erreur && !etat) {
    return (
      <div className="contenu">
        <div className="ak-card">
          <div className="ak-card-body">
            <p>{erreur}</p>
          </div>
        </div>
      </div>
    );
  }
  if (!etat) return <div className="contenu">Chargement de l’abonnement…</div>;

  // L'offre en cours reste payable même si elle n'est plus proposée aux nouveaux clients.
  const offresPayables =
    etat.offre.surDevis || offres.some((o) => o.code === etat.offre.code) ? offres : [etat.offre, ...offres];
  const offreChoisie = offresPayables.find((o) => o.code === offre);
  const cadeau = offreChoisie ? economieAnnuelle(offreChoisie.prixMensuel, offreChoisie.prixAnnuel) : null;
  const paquet = etat.offre.paquet;
  const memeOffre = offre === etat.offre.code;
  const prixPaquet = paquet ? (periodicite === 'ANNUELLE' ? paquet.prixAnnuel : paquet.prixMensuel) : 0;
  const prixOffre = offreChoisie
    ? periodicite === 'ANNUELLE'
      ? offreChoisie.prixAnnuel
      : offreChoisie.prixMensuel
    : null;
  const prixHt = prixOffre === null ? null : prixOffre + (memeOffre && paquet ? paquetsAbo * prixPaquet : 0);
  // Achat de paquets en cours de période : seuls les jours restants jusqu'à l'échéance sont dus.
  const joursRestants =
    etat.etat === 'ACTIF' && etat.prochaineEcheance
      ? Math.max(0, Math.round((Date.parse(etat.prochaineEcheance) - Date.now()) / 86_400_000))
      : 0;
  const achatPossible =
    !!paquet && peutPayer && etat.paiementEnLigne.disponible && !etat.finPrevue && joursRestants > 0;
  const limiteAtteinte =
    etat.offre.plafondBiens !== null && etat.utilisation.biens >= etat.offre.plafondBiens;
  const pctBiens = etat.offre.plafondBiens
    ? Math.min(100, (etat.utilisation.biens / etat.offre.plafondBiens) * 100)
    : 0;
  const pctUtil = etat.offre.plafondUtilisateurs
    ? Math.min(100, (etat.utilisation.utilisateurs / etat.offre.plafondUtilisateurs) * 100)
    : 0;
  const alerte =
    etat.lectureSeule ||
    etat.etat === 'A_RENOUVELER' ||
    (etat.etat === 'ESSAI' && (etat.joursRestants ?? 99) <= 5);

  return (
    <div className="contenu abonnement">
      <AlerteFlash message={message} />
      {suivi && (
        <div
          className={`abo-bandeau ${suivi.statut === 'REUSSI' ? 'succes' : suivi.statut === 'ECHOUE' ? 'echec' : 'attente'}`}
          role="status"
        >
          {suivi.statut === 'REUSSI' && (
            <>
              Paiement de {fcfa(suivi.montant)} confirmé — facture {suivi.numeroFacture}. Merci !
            </>
          )}
          {suivi.statut === 'ECHOUE' && (
            <>Paiement non abouti : {suivi.motifEchec ?? 'refusé ou annulé'}. Vous pouvez réessayer.</>
          )}
          {suivi.statut === 'EN_ATTENTE' &&
            (retourAnnule ? (
              <>Paiement non terminé. Vous pouvez réessayer.</>
            ) : (
              <>Paiement en cours de confirmation par l’opérateur…</>
            ))}
        </div>
      )}
      {alerte && !suivi && (
        <div className={`abo-bandeau ${etat.lectureSeule ? 'echec' : 'attente'}`} role="alert">
          {etat.lectureSeule
            ? 'Votre espace est en lecture seule : vos données restent consultables et exportables. Réglez votre abonnement pour reprendre les saisies.'
            : etat.etat === 'ESSAI'
              ? `Votre essai se termine dans ${etat.joursRestants} jour(s). Souscrivez pour ne pas être interrompu.`
              : 'Votre échéance est passée : réglez avant la fin du délai de grâce de 7 jours.'}
        </div>
      )}
      {etat.finPrevue && etat.etat !== 'RESILIE' && (
        <div className="abo-bandeau attente" role="status">
          Résiliation enregistrée, à effet le <strong>{dateFr(etat.finPrevue)}</strong>. Aucun remboursement
          sur la période en cours.
          <button
            type="button"
            className="bouton bouton-secondaire"
            onClick={() => void annulerResiliation()}
          >
            Annuler la résiliation
          </button>
        </div>
      )}

      <div className="abo-grille">
        <section className="ak-card">
          <div className="ak-card-header">
            <div>
              <h1>Mon abonnement</h1>
              <p>Offre, consommation et paiement</p>
            </div>
            <span className={`badge abo-statut abo-${etat.etat.toLowerCase()}`}>
              {LIBELLES_ETAT[etat.etat]}
            </span>
          </div>
          <div className="ak-card-body">
            <dl className="abo-infos">
              <div>
                <dt>Offre</dt>
                <dd>{etat.offre.libelle}</dd>
              </div>
              <div>
                <dt>Facturation</dt>
                <dd>{etat.periodicite === 'ANNUELLE' ? 'Annuelle' : 'Mensuelle'}</dd>
              </div>
              <div>
                <dt>
                  {etat.etat === 'ESSAI' || etat.etat === 'ESSAI_EXPIRE'
                    ? 'Fin de l’essai'
                    : 'Prochaine échéance'}
                </dt>
                <dd>
                  {etat.etat.startsWith('ESSAI')
                    ? etat.finEssai && dateFr(etat.finEssai)
                    : etat.prochaineEcheance
                      ? dateFr(etat.prochaineEcheance)
                      : '—'}
                </dd>
              </div>
            </dl>
            <h3>Consommation</h3>
            <Jauge
              libelle="Biens actifs"
              valeur={etat.utilisation.biens}
              plafond={etat.offre.plafondBiens}
              pct={pctBiens}
            />
            {(etat.biensAchetes > 0 || etat.biensOfferts > 0) && etat.offre.plafondBiensOffre !== null && (
              <p className="etat">
                {fr(etat.offre.plafondBiensOffre)} biens dans l’offre
                {etat.biensAchetes > 0 &&
                  ` + ${fr(etat.biensAchetes)} achetés (${etat.paquets} paquet${etat.paquets > 1 ? 's' : ''})`}
                {etat.biensOfferts > 0 && ` + ${fr(etat.biensOfferts)} offerts`}
              </p>
            )}
            <Jauge
              libelle="Utilisateurs"
              valeur={etat.utilisation.utilisateurs}
              plafond={etat.offre.plafondUtilisateurs}
              pct={pctUtil}
            />
            <h3>Modules de votre offre</h3>
            <p className="etat">
              Registre, acquisitions, affectations, inventaire mobile et états de base sont inclus dans toutes
              les offres.
            </p>
            <ul className="abo-modules">
              {etat.modules.map((m) => (
                <li key={m.code} className={m.inclus ? 'inclus' : 'verrouille'}>
                  <span aria-hidden>
                    <Trait nom={m.inclus ? 'check' : 'lock'} />
                  </span>
                  {m.libelle}
                  {!m.inclus && <em>offre supérieure</em>}
                </li>
              ))}
            </ul>
            {peutPayer && etat.etat !== 'RESILIE' && !etat.finPrevue && (
              <p className="abo-resilier">
                <button type="button" className="bouton bouton-texte" onClick={() => void resilier()}>
                  Résilier mon abonnement
                </button>
              </p>
            )}
          </div>
        </section>

        {paquet && peutPayer && (
          <section className={`ak-card abo-paquets${limiteAtteinte ? ' abo-paquets-alerte' : ''}`}>
            <div className="ak-card-header">
              <div>
                <h2>Ajouter des biens</h2>
                <p>
                  {limiteAtteinte
                    ? 'Vous avez atteint la limite de votre offre : ajoutez des biens sans changer d’offre.'
                    : `Par paquets de ${fr(paquet.biens)} biens, sans changer d’offre.`}
                </p>
              </div>
            </div>
            <div className="ak-card-body">
              <p>
                Un paquet de <strong>{fr(paquet.biens)} biens</strong> coûte{' '}
                <strong>
                  {fcfa(etat.periodicite === 'ANNUELLE' ? paquet.prixAnnuel : paquet.prixMensuel)} HT par{' '}
                  {etat.periodicite === 'ANNUELLE' ? 'an' : 'mois'}
                </strong>
                , ajouté à votre abonnement à chaque échéance.
              </p>
              {achatPossible ? (
                <div className="formulaire abo-paiement">
                  <label>
                    Nombre de paquets
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={paquetsAchat}
                      onChange={(e) =>
                        setPaquetsAchat(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                      }
                    />
                  </label>
                  <p className="abo-total">
                    +{fr(paquetsAchat * paquet.biens)} biens tout de suite.{' '}
                    {devis ? (
                      <>
                        À payer maintenant : <strong>{fcfa(devis.ttc)} TTC</strong>{' '}
                        <span>
                          ({fcfa(devis.ht)} HT + TVA {devis.tauxTva} % {fcfa(devis.tva)}, jusqu’au{' '}
                          {dateFr(devis.jusquAu)})
                        </span>
                      </>
                    ) : (
                      <span>Calcul du montant…</span>
                    )}
                  </p>
                  <button
                    type="button"
                    className="bouton bouton-primaire"
                    disabled={envoi || !devis}
                    onClick={() => {
                      setMessage(null);
                      void payer(paquetsAchat);
                    }}
                  >
                    {envoi
                      ? 'Redirection vers le paiement…'
                      : `Acheter ${paquetsAchat} paquet${paquetsAchat > 1 ? 's' : ''}`}
                  </button>
                </div>
              ) : (
                <p className="etat">
                  Ajoutez vos paquets dans « Payer mon abonnement » ci-contre : ils seront compris dans le
                  paiement de votre période.
                </p>
              )}
            </div>
          </section>
        )}

        <section className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>Payer mon abonnement</h2>
              <p>
                {etat.paiementEnLigne.mode === 'PAYSTACK'
                  ? 'Carte bancaire ou Mobile Money, sur la page sécurisée de Paystack'
                  : 'Mobile Money via Jèko — paiement sécurisé, agréé BCEAO'}
              </p>
            </div>
            {etat.paiementEnLigne.mode === 'SIMULATION' && <span className="badge">Mode simulation</span>}
            {etat.paiementEnLigne.modeTest && <span className="badge">Mode test, sans argent réel</span>}
          </div>
          <div className="ak-card-body">
            {!peutPayer ? (
              <p>Seul un administrateur de l’espace peut régler l’abonnement.</p>
            ) : !etat.paiementEnLigne.disponible ? (
              <p>
                Le paiement en ligne n’est pas encore activé. Contactez le support pour un règlement par
                virement.
              </p>
            ) : (
              <div className="formulaire abo-paiement">
                <div className="abo-ligne">
                  <label>
                    Offre
                    <select name="offre" value={offre} onChange={(e) => setOffre(e.target.value)}>
                      {offresPayables.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.libelle}
                          {o.plafondBiens
                            ? ` — ${new Intl.NumberFormat('fr-FR').format(o.plafondBiens)} biens`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Périodicité
                    <select
                      name="periodicite"
                      value={periodicite}
                      onChange={(e) => setPeriodicite(e.target.value as 'MENSUELLE' | 'ANNUELLE')}
                    >
                      <option value="MENSUELLE">Mensuelle</option>
                      <option value="ANNUELLE">Annuelle{cadeau && ` (${cadeau})`}</option>
                    </select>
                  </label>
                </div>
                {memeOffre && paquet && (
                  <label>
                    Paquets de {fr(paquet.biens)} biens en plus ({fcfa(prixPaquet)} HT chacun)
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={paquetsAbo}
                      onChange={(e) =>
                        setPaquetsAbo(Math.max(0, Math.min(1000, Number(e.target.value) || 0)))
                      }
                    />
                  </label>
                )}
                {!memeOffre && etat.paquets > 0 && (
                  <p className="etat">
                    En changeant d’offre, vos {etat.paquets} paquet(s) de biens sont remplacés par la limite
                    de la nouvelle offre.
                  </p>
                )}
                {etat.paiementEnLigne.moyens.length > 1 && (
                  <fieldset className="abo-moyens">
                    <legend>Moyen de paiement</legend>
                    {etat.paiementEnLigne.moyens.map((m) => (
                      <label key={m} className={moyen === m ? 'abo-moyen choisi' : 'abo-moyen'}>
                        <input
                          type="radio"
                          name="moyen"
                          value={m}
                          checked={moyen === m}
                          onChange={() => setMoyen(m)}
                        />
                        <span
                          className="abo-pastille"
                          style={{ background: MOYENS[m]?.couleur ?? '#64748b' }}
                        />
                        {MOYENS[m]?.libelle ?? m}
                      </label>
                    ))}
                  </fieldset>
                )}
                {prixHt !== null && (
                  <p className="abo-total">
                    Montant : <strong>{fcfa(prixHt)} HT</strong>
                    {etat.tauxTva !== null ? (
                      <>
                        , soit <strong>{fcfa(prixHt + Math.round((prixHt * etat.tauxTva) / 100))} TTC</strong>{' '}
                        <span>(TVA {etat.tauxTva} % ; une montée d’offre déduit les jours déjà payés)</span>
                      </>
                    ) : (
                      <span> (TVA ajoutée à la facture)</span>
                    )}
                  </p>
                )}
                {erreur && <p className="abo-erreur">{erreur}</p>}
                <button
                  type="button"
                  className="bouton bouton-primaire"
                  disabled={envoi || !offre}
                  onClick={() => {
                    setMessage(null);
                    void payer();
                  }}
                >
                  {envoi
                    ? 'Redirection vers le paiement…'
                    : moyen === 'paystack'
                      ? 'Payer par Mobile Money ou carte'
                      : `Payer avec ${MOYENS[moyen]?.libelle ?? moyen}`}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="ak-card">
        <div className="ak-card-header">
          <div>
            <h2>Factures</h2>
            <p>Numérotées à la confirmation du paiement</p>
          </div>
        </div>
        <div className="ak-card-body">
          {etat.factures.length === 0 ? (
            <p className="etat">Aucune facture pour le moment.</p>
          ) : (
            <div className="table-wrap">
              <table className="tableau">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Période</th>
                    <th>Offre</th>
                    <th>Montant TTC</th>
                    <th>Statut</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {etat.factures.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <code>{f.numero ?? 'Pro forma'}</code>
                      </td>
                      <td>
                        {dateFr(f.periodeDebut)} → {dateFr(f.periodeFin)}
                      </td>
                      <td>{f.offre}</td>
                      <td>{fcfa(f.montantTtc)}</td>
                      <td>
                        <span className="badge">{f.statut === 'PAYEE' ? 'Payée' : 'À payer'}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="bouton bouton-secondaire"
                          onClick={() => void ouvrirFacture(entiteId, f.id)}
                        >
                          Voir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="ak-card">
        <div className="ak-card-header">
          <div>
            <h2>Historique des transactions</h2>
            <p>Abonnement passé comme actuel : toutes les tentatives de paiement</p>
          </div>
        </div>
        <div className="ak-card-body">
          {historique.length === 0 ? (
            <p className="etat">Aucune transaction pour le moment.</p>
          ) : (
            <div className="table-wrap">
              <table className="tableau">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Offre</th>
                    <th>Période</th>
                    <th>Moyen</th>
                    <th>Montant</th>
                    <th>Statut</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {historique.map((p) => (
                    <tr key={p.id}>
                      <td>{new Date(p.creeLe).toLocaleString('fr-FR')}</td>
                      <td>{p.offre}</td>
                      <td>
                        {dateFr(p.periodeDebut)} → {dateFr(p.periodeFin)}
                      </td>
                      <td>{MOYENS[p.moyen]?.libelle ?? p.moyen}</td>
                      <td>{fcfa(p.montant)}</td>
                      <td>
                        <span className={`badge abo-transaction-${p.statut.toLowerCase()}`}>
                          {p.statut === 'REUSSI'
                            ? 'Réussie'
                            : p.statut === 'ECHOUE'
                              ? 'Échouée'
                              : 'En attente'}
                        </span>
                        {p.motifEchec && <small> — {p.motifEchec}</small>}
                      </td>
                      <td>
                        {p.numeroFacture && (
                          <button
                            type="button"
                            className="bouton bouton-secondaire"
                            onClick={() => void ouvrirFacture(entiteId, p.factureId)}
                          >
                            Facture
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function Jauge({
  libelle,
  valeur,
  plafond,
  pct,
}: {
  libelle: string;
  valeur: number;
  plafond: number | null;
  pct: number;
}) {
  return (
    <div className="abo-jauge">
      <div className="abo-jauge-texte">
        <span>{libelle}</span>
        <span>
          {new Intl.NumberFormat('fr-FR').format(valeur)} /{' '}
          {plafond ? new Intl.NumberFormat('fr-FR').format(plafond) : 'illimité'}
        </span>
      </div>
      <div className="abo-jauge-fond">
        <div
          className={pct >= 90 ? 'abo-jauge-barre critique' : 'abo-jauge-barre'}
          style={{ width: `${plafond ? pct : 4}%` }}
        />
      </div>
    </div>
  );
}

async function ouvrirFacture(entiteId: string, id: string) {
  // Fenêtre ouverte avant l'await réseau : au-delà de ce tick, le navigateur ne traite plus
  // l'appel comme déclenché par le clic et peut bloquer la popup.
  const fenetre = window.open('', '_blank');
  const r = await fetch(`/api/v1/abonnement/factures/${id}`, { headers: { 'x-entite-id': entiteId } });
  if (!r.ok) {
    fenetre?.close();
    return;
  }
  const html = await r.text();
  if (fenetre) {
    fenetre.document.write(html);
    fenetre.document.close();
  }
}
