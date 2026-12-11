import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { BoutonIcone } from './icones.js';

type EcheanceLocative = {
  id: string;
  rang: number;
  dateEcheance: string;
  loyer: string;
  interet: string;
  principal: string;
  soldeApres: string;
  statut: string;
  version: number;
};

type DetteLocative = {
  id: string;
  bienId: string;
  dateDebut: string;
  dureeMois: number;
  periodicite: string;
  tauxActualisation: string;
  loyerPeriodique: string;
  montantInitial: string;
  soldeRestant: string;
  statut: string;
  version: number;
  echeances: EcheanceLocative[];
};

const PERIODICITES: Record<string, string> = {
  MENSUELLE: 'Mensuelle',
  TRIMESTRIELLE: 'Trimestrielle',
  ANNUELLE: 'Annuelle',
};
const STATUTS: Record<string, string> = {
  ACTIVE: 'En cours',
  SOLDEE: 'Soldée',
  RESILIEE: 'Résiliée (restitution)',
};
const STATUTS_ECHEANCE: Record<string, string> = {
  A_ECHOIR: 'À échoir',
  COMPTABILISEE: 'Comptabilisée',
};

const fcfa = (v: string) => `${Number(v).toLocaleString('fr-FR')} FCFA`;

/**
 * Dette locative IFRS 16 (ENT-03) d'un bien en crédit-bail : échéancier intérêt / principal,
 * comptabilisation échéance par échéance (D 6762 intérêts, D 17x principal / C 4011 loyer).
 */
export function DetteLocativeBien({
  entiteId,
  bienId,
  peutGerer,
}: {
  entiteId: string;
  bienId: string;
  peutGerer: boolean;
}) {
  const [dette, setDette] = useState<DetteLocative | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [formulaire, setFormulaire] = useState(false);
  const [saisie, setSaisie] = useState({
    dateDebut: new Date().toISOString().slice(0, 10),
    dureeMois: '36',
    periodicite: 'MENSUELLE',
    tauxActualisation: '6',
    loyerPeriodique: '',
  });

  const charger = useCallback(async () => {
    const liste = await appeler<DetteLocative[]>(`/api/v1/dettes-locatives?bienId=${bienId}`, { entiteId });
    setDette(liste[0] ?? null);
  }, [entiteId, bienId]);

  useEffect(() => {
    void charger().catch(() => setDette(null));
  }, [charger]);

  async function declarer() {
    setMessage(null);
    try {
      await appeler(`/api/v1/biens/${bienId}/dette-locative`, {
        entiteId,
        method: 'POST',
        corps: { ...saisie, dureeMois: Number(saisie.dureeMois) },
      });
      setFormulaire(false);
      setMessage('Dette locative déclarée : droit d’utilisation reclassé en dette, échéancier généré.');
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Déclaration refusée.');
    }
  }

  async function comptabiliser(e: EcheanceLocative) {
    if (!dette) return;
    setMessage(null);
    try {
      await appeler(`/api/v1/dettes-locatives/${dette.id}/echeances/${e.id}/comptabilisation`, {
        entiteId,
        method: 'POST',
      });
      await charger();
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'Comptabilisation refusée.');
    }
  }

  return (
    <section className="fiche-section" aria-label="Dette locative (IFRS 16)">
      <h3>Dette locative (IFRS 16)</h3>
      {message && <p className="etat">{message}</p>}
      {!dette && !formulaire && (
        <p className="etat">
          Aucune dette locative déclarée pour ce bien en crédit-bail.
          {peutGerer && <> </>}
        </p>
      )}
      {dette && (
        <>
          <p className="etat">
            Contrat du {dette.dateDebut} — {dette.dureeMois} mois, périodicité{' '}
            {PERIODICITES[dette.periodicite] ?? dette.periodicite}, taux {dette.tauxActualisation} % —{' '}
            {STATUTS[dette.statut] ?? dette.statut}.
          </p>
          <p className="etat">
            Montant initial {fcfa(dette.montantInitial)} — solde restant{' '}
            <strong>{fcfa(dette.soldeRestant)}</strong>.
          </p>
          <div className="table-wrap">
            <table className="tableau org-table">
              <thead>
                <tr>
                  <th>Rang</th>
                  <th>Échéance</th>
                  <th className="num">Loyer</th>
                  <th className="num">Intérêt</th>
                  <th className="num">Principal</th>
                  <th className="num">Solde après</th>
                  <th>Statut</th>
                  {peutGerer && <th className="col-actions">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {dette.echeances.map((e) => (
                  <tr key={e.id}>
                    <td>{e.rang}</td>
                    <td>{e.dateEcheance}</td>
                    <td className="num">{fcfa(e.loyer)}</td>
                    <td className="num">{fcfa(e.interet)}</td>
                    <td className="num">{fcfa(e.principal)}</td>
                    <td className="num">{fcfa(e.soldeApres)}</td>
                    <td>{STATUTS_ECHEANCE[e.statut] ?? e.statut}</td>
                    {peutGerer && (
                      <td className="col-actions">
                        {e.statut === 'A_ECHOIR' && dette.statut === 'ACTIVE' && (
                          <BoutonIcone
                            action="valider"
                            title={`Comptabiliser l’échéance ${e.rang}`}
                            onClick={() => void comptabiliser(e)}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {peutGerer && !dette && !formulaire && (
        <BoutonIcone
          action="ajouter"
          avecLibelle
          libelle="Déclarer la dette locative"
          onClick={() => setFormulaire(true)}
        />
      )}
      {peutGerer && !dette && formulaire && (
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void declarer();
          }}
        >
          <label>
            Date de début
            <input
              type="date"
              value={saisie.dateDebut}
              onChange={(e) => setSaisie({ ...saisie, dateDebut: e.target.value })}
              required
            />
          </label>
          <label>
            Durée (mois)
            <input
              inputMode="numeric"
              value={saisie.dureeMois}
              onChange={(e) => setSaisie({ ...saisie, dureeMois: e.target.value })}
              required
            />
          </label>
          <label>
            Périodicité
            <select
              value={saisie.periodicite}
              onChange={(e) => setSaisie({ ...saisie, periodicite: e.target.value })}
            >
              <option value="MENSUELLE">Mensuelle</option>
              <option value="TRIMESTRIELLE">Trimestrielle</option>
              <option value="ANNUELLE">Annuelle</option>
            </select>
          </label>
          <label>
            Taux d’actualisation annuel (%)
            <input
              inputMode="decimal"
              value={saisie.tauxActualisation}
              onChange={(e) => setSaisie({ ...saisie, tauxActualisation: e.target.value })}
              required
            />
          </label>
          <label>
            Loyer périodique (FCFA)
            <input
              inputMode="decimal"
              value={saisie.loyerPeriodique}
              onChange={(e) => setSaisie({ ...saisie, loyerPeriodique: e.target.value })}
              required
            />
          </label>
          <BoutonIcone
            action="enregistrer"
            avecLibelle
            libelle="Enregistrer la dette locative"
            type="submit"
          />
        </form>
      )}
    </section>
  );
}
