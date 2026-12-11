import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { BoutonIcone } from './icones.js';

type Subvention = {
  id: string;
  origine: string;
  organisme: string;
  compte: string;
  montant: string;
  dateOctroi: string;
  reference: string | null;
  cumulRepris: string;
  resteAReprendre: string;
  statut: string;
  version: number;
};

const ORIGINES: Record<string, string> = {
  DON: 'Don',
  LEGS: 'Legs',
  SUBVENTION_BAILLEUR: 'Financement d’un bailleur',
  SUBVENTION_ETAT: 'Subvention de l’État',
  AUTRE: 'Autre',
};
const STATUTS: Record<string, string> = {
  ACTIVE: 'En cours de reprise',
  SOLDEE: 'Entièrement reprise',
  ANNULEE: 'Annulée',
};

const fcfa = (v: string) => `${Number(v).toLocaleString('fr-FR')} FCFA`;

/**
 * Subventions d'investissement d'un bien (AJ-01) : la part financée par un don, un legs ou un
 * bailleur est reprise au résultat au rythme de l'amortissement (D 14x / C 799).
 */
export function SubventionsBien({
  entiteId,
  bienId,
  peutGerer,
}: {
  entiteId: string;
  bienId: string;
  peutGerer: boolean;
}) {
  const [liste, setListe] = useState<Subvention[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [formulaire, setFormulaire] = useState(false);
  const [saisie, setSaisie] = useState({
    origine: 'SUBVENTION_BAILLEUR',
    organisme: '',
    compte: '1417',
    montant: '',
    dateOctroi: new Date().toISOString().slice(0, 10),
    reference: '',
  });

  const charger = useCallback(async () => {
    setListe(await appeler<Subvention[]>(`/api/v1/subventions?bienId=${bienId}`, { entiteId }));
  }, [entiteId, bienId]);

  useEffect(() => {
    void charger().catch(() => setListe([]));
  }, [charger]);

  async function declarer() {
    setMessage(null);
    try {
      await appeler(`/api/v1/biens/${bienId}/subventions`, {
        entiteId,
        method: 'POST',
        corps: { ...saisie, reference: saisie.reference || null },
      });
      setFormulaire(false);
      setMessage('Subvention enregistrée : elle sera reprise au résultat à chaque dotation.');
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Enregistrement refusé.');
    }
  }

  async function annuler(s: Subvention) {
    const motif = window.prompt('Motif de l’annulation');
    if (!motif) return;
    try {
      await appeler(`/api/v1/subventions/${s.id}/annulation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${s.version}"`,
        corps: { motif },
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Annulation refusée.');
    }
  }

  return (
    <section className="fiche-section" aria-label="Subventions d’investissement">
      <h3>Subventions d’investissement</h3>
      {message && <p className="etat">{message}</p>}
      {liste.length === 0 ? (
        <p className="etat">Aucune subvention : le bien est entièrement financé sur fonds propres.</p>
      ) : (
        <div className="table-wrap">
          <table className="tableau org-table">
            <thead>
              <tr>
                <th>Origine</th>
                <th>Organisme</th>
                <th>Compte</th>
                <th>Montant</th>
                <th>Repris au résultat</th>
                <th>Reste</th>
                <th>Statut</th>
                {peutGerer && <th className="col-actions">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {liste.map((s) => (
                <tr key={s.id}>
                  <td>{ORIGINES[s.origine] ?? s.origine}</td>
                  <td>{s.organisme}</td>
                  <td>
                    <code>{s.compte}</code>
                  </td>
                  <td>{fcfa(s.montant)}</td>
                  <td>{fcfa(s.cumulRepris)}</td>
                  <td>{fcfa(s.resteAReprendre)}</td>
                  <td>{STATUTS[s.statut] ?? s.statut}</td>
                  {peutGerer && (
                    <td className="col-actions">
                      {s.statut === 'ACTIVE' && Number(s.cumulRepris) === 0 && (
                        <BoutonIcone
                          action="supprimer"
                          title="Annuler la subvention"
                          onClick={() => void annuler(s)}
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {peutGerer && !formulaire && (
        <BoutonIcone
          action="ajouter"
          avecLibelle
          libelle="Déclarer une subvention"
          onClick={() => setFormulaire(true)}
        />
      )}
      {peutGerer && formulaire && (
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void declarer();
          }}
        >
          <label>
            Origine
            <select
              value={saisie.origine}
              onChange={(e) => setSaisie({ ...saisie, origine: e.target.value })}
            >
              <option value="SUBVENTION_BAILLEUR">Financement d’un bailleur</option>
              <option value="SUBVENTION_ETAT">Subvention de l’État</option>
              <option value="AUTRE">Autre</option>
            </select>
          </label>
          <label>
            Organisme
            <input
              value={saisie.organisme}
              onChange={(e) => setSaisie({ ...saisie, organisme: e.target.value })}
              required
              maxLength={200}
            />
          </label>
          <label>
            Compte (14x)
            <input
              value={saisie.compte}
              onChange={(e) => setSaisie({ ...saisie, compte: e.target.value.toUpperCase() })}
              pattern="14[0-9A-Z]{0,18}"
              required
            />
          </label>
          <label>
            Montant (FCFA)
            <input
              inputMode="decimal"
              value={saisie.montant}
              onChange={(e) => setSaisie({ ...saisie, montant: e.target.value })}
              required
            />
          </label>
          <label>
            Date d’octroi
            <input
              type="date"
              value={saisie.dateOctroi}
              onChange={(e) => setSaisie({ ...saisie, dateOctroi: e.target.value })}
              required
            />
          </label>
          <label>
            Référence de la convention
            <input
              value={saisie.reference}
              onChange={(e) => setSaisie({ ...saisie, reference: e.target.value })}
              maxLength={100}
            />
          </label>
          <BoutonIcone action="enregistrer" avecLibelle libelle="Enregistrer la subvention" type="submit" />
        </form>
      )}
    </section>
  );
}
