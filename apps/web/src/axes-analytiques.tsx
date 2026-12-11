import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';

type Axe = {
  id: string;
  code: string;
  libelle: string;
  actif: boolean;
  dateDebut: string | null;
  dateFin: string | null;
  utilisations: number;
  version: number;
};

type Type = 'centres-cout' | 'projets';

const TEXTES: Record<Type, { titre: string; usage: string; aide: string }> = {
  'centres-cout': {
    titre: 'Centres de coût',
    usage: 'Structures rattachées',
    aide: 'Axe analytique des écritures et de la ventilation des dotations. Rattachez-le à une structure dans Organisation.',
  },
  projets: {
    titre: 'Projets et programmes',
    usage: 'Biens affectés',
    aide: 'Affectation des biens et des commandes à un projet (biens de bailleurs, programmes budgétaires).',
  },
};

function Tableau({ entiteId, type, peutGerer }: { entiteId: string; type: Type; peutGerer: boolean }) {
  const [axes, setAxes] = useState<Axe[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [saisie, setSaisie] = useState({ code: '', libelle: '', dateDebut: '', dateFin: '' });

  const charger = useCallback(async () => {
    setAxes(await appeler<Axe[]>(`/api/v1/axes-analytiques/${type}`, { entiteId }));
  }, [entiteId, type]);

  useEffect(() => {
    void charger().catch((e: unknown) =>
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.'),
    );
  }, [charger]);

  async function creer() {
    setMessage(null);
    try {
      await appeler(`/api/v1/axes-analytiques/${type}`, {
        entiteId,
        method: 'POST',
        corps: {
          code: saisie.code,
          libelle: saisie.libelle,
          ...(type === 'projets' && saisie.dateDebut ? { dateDebut: saisie.dateDebut } : {}),
          ...(type === 'projets' && saisie.dateFin ? { dateFin: saisie.dateFin } : {}),
        },
      });
      setSaisie({ code: '', libelle: '', dateDebut: '', dateFin: '' });
      setMessage(`« ${saisie.libelle} » créé.`);
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Création refusée.');
    }
  }

  async function basculer(a: Axe) {
    try {
      await appeler(`/api/v1/axes-analytiques/${type}/${a.id}`, {
        entiteId,
        method: 'PATCH',
        ifMatch: `"${a.version}"`,
        corps: { actif: !a.actif },
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Modification refusée.');
    }
  }

  const t = TEXTES[type];
  return (
    <section aria-label={t.titre} style={{ marginBottom: '2rem' }}>
      <h2>{t.titre}</h2>
      <p className="etat">{t.aide}</p>
      <AlerteFlash message={message} />
      {axes.length === 0 ? (
        <p className="etat">Aucun élément pour le moment.</p>
      ) : (
        <div className="table-wrap">
          <table className="tableau tableau-hover org-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Libellé</th>
                {type === 'projets' && <th>Période</th>}
                <th>{t.usage}</th>
                <th>État</th>
                {peutGerer && <th className="col-actions">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {axes.map((a) => (
                <tr key={a.id}>
                  <td>
                    <code>{a.code}</code>
                  </td>
                  <td>{a.libelle}</td>
                  {type === 'projets' && (
                    <td>
                      {a.dateDebut ?? '…'} → {a.dateFin ?? '…'}
                    </td>
                  )}
                  <td>{a.utilisations}</td>
                  <td>{a.actif ? 'Actif' : 'Inactif'}</td>
                  {peutGerer && (
                    <td className="col-actions">
                      <BoutonIcone
                        action={a.actif ? 'suspendre' : 'reactiver'}
                        title={a.actif ? `Désactiver ${a.code}` : `Réactiver ${a.code}`}
                        onClick={() => void basculer(a)}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {peutGerer && (
        <form
          className="formulaire formulaire-ligne"
          onSubmit={(e) => {
            e.preventDefault();
            void creer();
          }}
        >
          <label>
            Code
            <input
              value={saisie.code}
              onChange={(e) => setSaisie({ ...saisie, code: e.target.value.toUpperCase() })}
              required
              maxLength={30}
            />
          </label>
          <label>
            Libellé
            <input
              value={saisie.libelle}
              onChange={(e) => setSaisie({ ...saisie, libelle: e.target.value })}
              required
              maxLength={150}
            />
          </label>
          {type === 'projets' && (
            <>
              <label>
                Début
                <input
                  type="date"
                  value={saisie.dateDebut}
                  onChange={(e) => setSaisie({ ...saisie, dateDebut: e.target.value })}
                />
              </label>
              <label>
                Fin
                <input
                  type="date"
                  value={saisie.dateFin}
                  onChange={(e) => setSaisie({ ...saisie, dateFin: e.target.value })}
                />
              </label>
            </>
          )}
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle={type === 'projets' ? 'Ajouter le projet' : 'Ajouter le centre de coût'}
            type="submit"
          />
        </form>
      )}
    </section>
  );
}

/** Référentiel organisationnel : centres de coût et projets (REF-03, F-ADM-03). */
export function AxesAnalytiques({ entiteId, peutGerer }: { entiteId: string; peutGerer: boolean }) {
  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Centres de coût et projets</h1>
            <p>Axes d’analyse des coûts et d’affectation des biens.</p>
          </div>
        </div>
        <div className="ak-card-body">
          <Tableau entiteId={entiteId} type="centres-cout" peutGerer={peutGerer} />
          <Tableau entiteId={entiteId} type="projets" peutGerer={peutGerer} />
        </div>
      </div>
    </div>
  );
}
