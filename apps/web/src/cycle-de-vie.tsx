import type { CycleDeVie as Cycle, TransitionCycleVie } from '@sigp/contracts';
import { useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

/**
 * Libellé unique de chaque statut du bien (AJ-10), identique au référentiel
 * patrimoine.statut_cycle_vie : à utiliser partout où un statut de bien est affiché.
 */
export const LIBELLES_STATUT_BIEN: Record<string, string> = {
  RECEPTIONNE: 'Réceptionné',
  EN_STOCK: 'En stock',
  EN_SERVICE: 'En service',
  EN_TRANSIT: 'En transit',
  EN_PRET: 'En prêt',
  EN_MAINTENANCE: 'En maintenance',
  MANQUANT: 'Manquant',
  PROPOSE_REFORME: 'Proposé à la réforme',
  REFORME: 'Réformé, en attente de sortie',
  SORTI: 'Sorti de l’actif',
};

export const LIBELLES_REGIME: Record<string, string> = {
  PROPRIETE: 'Pleine propriété',
  CREDIT_BAIL: 'Crédit-bail',
  MISE_A_DISPOSITION: 'Mis à disposition',
};

export function libelleStatutBien(code: string | null | undefined): string {
  if (!code) return '—';
  return LIBELLES_STATUT_BIEN[code] ?? code;
}

const OBJETS: { objet: Cycle['statuts'][number]['objet']; titre: string }[] = [
  { objet: 'BIEN', titre: 'Statuts du bien' },
  { objet: 'REGIME', titre: 'Régimes de détention' },
  { objet: 'IMMOBILISATION_EN_COURS', titre: 'Immobilisations en cours' },
];

function TableTransitions({
  titre,
  transitions,
  libelle,
}: {
  titre: string;
  transitions: TransitionCycleVie[];
  libelle: (code: string | null) => string;
}) {
  return (
    <>
      <h3>{titre}</h3>
      <div className="table-wrap">
        <table className="tableau tableau-hover org-table" aria-label={titre}>
          <thead>
            <tr>
              <th>Code</th>
              <th>De</th>
              <th>Vers</th>
              <th>Déclencheur</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {transitions.map((t) => (
              <tr key={t.code}>
                <td>
                  <code>{t.code}</code>
                </td>
                <td>{libelle(t.de)}</td>
                <td>
                  {libelle(t.vers)}
                  {t.modeSortieRequis && (
                    <small className="muted"> ({t.modeSortieRequis.toLowerCase()})</small>
                  )}
                </td>
                <td>{t.declencheur}</td>
                <td>
                  <small className="muted">{t.source}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Référentiel du cycle de vie (AJ-09, AJ-10) : statuts, régimes et transitions autorisées. */
export function CycleDeVie({ entiteId }: { entiteId: string }) {
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void appeler<Cycle>('/api/v1/cycle-de-vie', { entiteId })
      .then(setCycle)
      .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Cycle de vie indisponible.'));
  }, [entiteId]);

  const libelles = new Map((cycle?.statuts ?? []).map((s) => [`${s.objet}:${s.code}`, s.libelle]));
  const libelleBien = (code: string | null) => (code ? (libelles.get(`BIEN:${code}`) ?? code) : 'Création');
  const libelleRegime = (code: string | null) => (code ? (libelles.get(`REGIME:${code}`) ?? code) : 'Entrée');

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Cycle de vie du bien</h1>
            <p>
              Statuts et transitions autorisées, contrôlés par la base de données : toute autre transition est
              refusée. Chaque statut a un libellé unique, utilisé sur tous les écrans et états.
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {cycle && (
            <>
              {OBJETS.map(({ objet, titre }) => (
                <div key={objet}>
                  <h3>{titre}</h3>
                  <div className="table-wrap">
                    <table className="tableau org-table" aria-label={titre}>
                      <thead>
                        <tr>
                          <th>Libellé</th>
                          <th>Code</th>
                          <th>Description</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cycle.statuts
                          .filter((s) => s.objet === objet)
                          .map((s) => (
                            <tr key={s.code}>
                              <td>
                                <strong>{s.libelle}</strong>
                                {s.terminal && <small className="muted"> · terminal</small>}
                              </td>
                              <td>
                                <code>{s.code}</code>
                              </td>
                              <td>{s.description}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              <TableTransitions
                titre="Transitions de statut du bien"
                transitions={cycle.transitions}
                libelle={libelleBien}
              />
              <TableTransitions
                titre="Transitions de régime de détention"
                transitions={cycle.transitionsRegime}
                libelle={libelleRegime}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
