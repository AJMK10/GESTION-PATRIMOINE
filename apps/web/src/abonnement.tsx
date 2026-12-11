import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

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
  offre: { code: string; libelle: string; plafondBiens: number | null; plafondUtilisateurs: number | null };
  periodicite: 'MENSUELLE' | 'ANNUELLE';
  finEssai: string | null;
  prochaineEcheance: string | null;
  utilisation: { biens: number; utilisateurs: number };
  factures: Facture[];
  modules: { code: string; libelle: string; inclus: boolean }[];
  paiementEnLigne: { disponible: boolean; mode: string; moyens: string[] };
}

interface Offre {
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

const MOYENS: Record<string, { libelle: string; couleur: string }> = {
  wave: { libelle: 'Wave', couleur: '#1dc8f2' },
  orange: { libelle: 'Orange Money', couleur: '#ff7900' },
  mtn: { libelle: 'MTN MoMo', couleur: '#ffcb05' },
  moov: { libelle: 'Moov Money', couleur: '#0066b3' },
  djamo: { libelle: 'Djamo', couleur: '#111827' },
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
const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

interface Proprietes {
  entiteId: string;
  peutPayer: boolean;
  filtresInitiaux?: Record<string, string> | undefined;
}

/** Abonnement SaaS : état, consommation, paiement Jèko (Mobile Money) et factures. */
export function Abonnement({ entiteId, peutPayer, filtresInitiaux }: Proprietes) {
  const [etat, setEtat] = useState<EtatAbonnement | null>(null);
  const [offres, setOffres] = useState<Offre[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [offre, setOffre] = useState('');
  const [periodicite, setPeriodicite] = useState<'MENSUELLE' | 'ANNUELLE'>('MENSUELLE');
  const [moyen, setMoyen] = useState('wave');
  const [envoi, setEnvoi] = useState(false);
  const [suivi, setSuivi] = useState<Paiement | null>(null);

  const charger = useCallback(async () => {
    try {
      const e = await appeler<EtatAbonnement>('/api/v1/abonnement', { entiteId });
      setEtat(e);
      setOffre((o) => o || e.offre.code);
      setPeriodicite(e.periodicite);
      setErreur(null);
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Abonnement indisponible.');
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
    void fetch('/api/v1/public/offres')
      .then((r) => r.json() as Promise<Offre[]>)
      .then((liste) => setOffres(liste.filter((o) => !o.surDevis)))
      .catch(() => undefined);
  }, [charger]);

  // Retour depuis la page de paiement : on suit le paiement jusqu'à son issue.
  const paiementRetour = filtresInitiaux?.['paiement'];
  useEffect(() => {
    if (!paiementRetour) return;
    let actif = true;
    let essais = 0;
    const suivre = async () => {
      try {
        const p = await appeler<Paiement>(`/api/v1/abonnement/paiements/${paiementRetour}`, { entiteId });
        if (!actif) return;
        setSuivi(p);
        if (p.statut === 'EN_ATTENTE' && essais++ < 20) {
          setTimeout(() => void suivre(), 3000);
        } else {
          void charger();
        }
      } catch {
        if (actif) setErreur('Impossible de vérifier le paiement.');
      }
    };
    void suivre();
    return () => {
      actif = false;
    };
  }, [paiementRetour, entiteId, charger]);

  async function payer() {
    setEnvoi(true);
    setErreur(null);
    try {
      const p = await appeler<Paiement>('/api/v1/abonnement/paiements', {
        entiteId,
        method: 'POST',
        corps: { moyen, offre, periodicite },
      });
      if (p.urlPaiement) window.location.href = p.urlPaiement;
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Paiement impossible.');
      setEnvoi(false);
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

  const offreChoisie = offres.find((o) => o.code === offre);
  const prixHt = offreChoisie
    ? periodicite === 'ANNUELLE'
      ? offreChoisie.prixAnnuel
      : offreChoisie.prixMensuel
    : null;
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
          {suivi.statut === 'EN_ATTENTE' && <>Paiement en cours de confirmation par l’opérateur…</>}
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
                  <span aria-hidden>{m.inclus ? '✓' : '🔒'}</span>
                  {m.libelle}
                  {!m.inclus && <em>offre supérieure</em>}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>Payer mon abonnement</h2>
              <p>Mobile Money via Jèko — paiement sécurisé, agréé BCEAO</p>
            </div>
            {etat.paiementEnLigne.mode === 'SIMULATION' && <span className="badge">Mode simulation</span>}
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
                      {offres.map((o) => (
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
                      <option value="ANNUELLE">Annuelle (2 mois offerts)</option>
                    </select>
                  </label>
                </div>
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
                {prixHt !== null && (
                  <p className="abo-total">
                    Montant : <strong>{fcfa(prixHt)} HT</strong> <span>(TVA ajoutée à la facture)</span>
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
                  {envoi ? 'Redirection vers le paiement…' : `Payer avec ${MOYENS[moyen]?.libelle ?? moyen}`}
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
  const r = await fetch(`/api/v1/abonnement/factures/${id}`, { headers: { 'x-entite-id': entiteId } });
  if (!r.ok) return;
  const html = await r.text();
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank', 'noopener');
}
