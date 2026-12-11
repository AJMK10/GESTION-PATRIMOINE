import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';

export type DemandeDroit = {
  id: string;
  typeDroit: 'ACCES' | 'RECTIFICATION' | 'EFFACEMENT' | 'OPPOSITION' | 'LIMITATION';
  message: string;
  statut: 'RECUE' | 'EN_COURS' | 'TRAITEE' | 'REJETEE';
  echeance: string;
  enRetard: boolean;
  reponse: string | null;
  demandeur: { utilisateurId: string; nom: string | null; email: string | null };
  agentId: string | null;
  traiteParNom: string | null;
  traiteLe: string | null;
  creeLe: string;
  version: number;
};

export const LIBELLES_DROITS: Record<DemandeDroit['typeDroit'], string> = {
  ACCES: 'Accès (copie de mes données)',
  RECTIFICATION: 'Rectification',
  EFFACEMENT: 'Effacement',
  OPPOSITION: 'Opposition',
  LIMITATION: 'Limitation du traitement',
};

export const STATUTS_DROITS: Record<DemandeDroit['statut'], { libelle: string; ton: string }> = {
  RECUE: { libelle: 'Reçue', ton: 'attente' },
  EN_COURS: { libelle: 'En cours', ton: 'attente' },
  TRAITEE: { libelle: 'Traitée', ton: 'succes' },
  REJETEE: { libelle: 'Rejetée', ton: 'erreur' },
};

/** Téléchargement d'un objet JSON (export des données personnelles). */
export function telechargerJson(donnees: unknown, nomFichier: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(donnees, null, 2)], { type: 'application/json' }));
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  lien.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Libre-service « Mes données personnelles » (SEC-07, ARTCI) : accès, demandes d'exercice des droits. */
export function MesDonneesPersonnelles({ entiteId }: { entiteId: string }) {
  const [demandes, setDemandes] = useState<DemandeDroit[]>([]);
  const [type, setType] = useState<DemandeDroit['typeDroit']>('RECTIFICATION');
  const [texte, setTexte] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      setDemandes(await appeler<DemandeDroit[]>('/api/v1/moi/demandes-droits', { entiteId }));
    } catch {
      /* liste facultative */
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function telecharger() {
    setEnCours(true);
    try {
      const donnees = await appeler<unknown>('/api/v1/moi/donnees-personnelles', { entiteId });
      telechargerJson(donnees, `mes-donnees-sigp-${new Date().toISOString().slice(0, 10)}.json`);
      setMessage('Export de vos données téléchargé.');
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Export impossible.');
    } finally {
      setEnCours(false);
    }
  }

  async function envoyer() {
    setEnCours(true);
    setMessage(null);
    try {
      await appeler('/api/v1/moi/demandes-droits', {
        entiteId,
        method: 'POST',
        corps: { typeDroit: type, message: texte.trim() },
      });
      setTexte('');
      setMessage('Demande transmise au responsable de la protection des données.');
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Demande refusée.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="ak-card">
      <div className="ak-card-header">
        <div>
          <h2>Mes données personnelles</h2>
          <p>
            Conformément à la réglementation sur la protection des données à caractère personnel (ARTCI), vous
            pouvez obtenir une copie des données que SIGP détient sur vous et demander leur rectification,
            leur effacement ou la limitation de leur traitement.
          </p>
        </div>
        <BoutonIcone
          action="voir"
          avecLibelle
          libelle="Télécharger mes données"
          disabled={enCours}
          onClick={() => void telecharger()}
        />
      </div>
      <div className="ak-card-body">
        <AlerteFlash message={message} />
        <form
          className="formulaire"
          style={{ boxShadow: 'none', border: 0, padding: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer();
          }}
        >
          <label>
            Exercer un droit
            <select value={type} onChange={(e) => setType(e.target.value as DemandeDroit['typeDroit'])}>
              {(Object.keys(LIBELLES_DROITS) as DemandeDroit['typeDroit'][]).map((t) => (
                <option key={t} value={t}>
                  {LIBELLES_DROITS[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Précisez votre demande
            <textarea
              rows={3}
              value={texte}
              maxLength={2000}
              onChange={(e) => setTexte(e.target.value)}
              placeholder="Ex. : mon numéro de téléphone professionnel est erroné, le bon est…"
              required
              minLength={3}
            />
          </label>
          <BoutonIcone
            action="valider"
            avecLibelle
            libelle="Envoyer la demande"
            type="submit"
            disabled={enCours}
          />
        </form>
        {demandes.length > 0 && (
          <div className="table-wrap" style={{ marginTop: '1rem' }}>
            <table className="tableau org-table" aria-label="Mes demandes">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Demande</th>
                  <th>Statut</th>
                  <th>Réponse attendue avant</th>
                  <th>Réponse</th>
                </tr>
              </thead>
              <tbody>
                {demandes.map((d) => (
                  <tr key={d.id}>
                    <td>{new Date(d.creeLe).toLocaleDateString('fr-FR')}</td>
                    <td>{LIBELLES_DROITS[d.typeDroit]}</td>
                    <td>
                      <span className={`badge-attribution badge-attribution-${STATUTS_DROITS[d.statut].ton}`}>
                        {STATUTS_DROITS[d.statut].libelle}
                      </span>
                    </td>
                    <td>{new Date(d.echeance).toLocaleDateString('fr-FR')}</td>
                    <td>{d.reponse ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
