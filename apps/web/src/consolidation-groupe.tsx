import type { ConsolidationGroupe as Consolidation, MontantsConsolides } from '@sigp/contracts';
import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

const DEVISES = ['XOF', 'EUR', 'USD'];

const LIBELLES_STATUT: Record<Consolidation['statut'], { libelle: string; ton: string }> = {
  COMPLETE: { libelle: 'Périmètre complet', ton: 'succes' },
  PARTIELLE: { libelle: 'Consolidation partielle', ton: 'attente' },
  INCOMPLETE: { libelle: 'Taux manquant', ton: 'erreur' },
};

const LIBELLES_ORIGINE_TAUX: Record<string, string> = {
  IDENTITE: 'même devise',
  SAISIE: 'saisi',
  IMPORT: 'importé',
  PARITE_FIXE: 'parité fixe',
};

const LIBELLES_ELIMINATION: Record<string, string> = {
  MARGE_INTERNE: 'Marge interne',
  DOUBLE_COMPTE: 'Double comptabilisation',
};

function montant(valeur: string | null | undefined, decimales: number): string {
  if (valeur === null || valeur === undefined) return '—';
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(Number(valeur));
}

const dateFr = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR') : '—');

function telechargerCsv(c: Consolidation): void {
  const l = (cellules: (string | number | null)[]) =>
    cellules.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(';');
  const lignes = [
    l(['Consolidation', c.groupe.libelle, 'Arrêté', c.dateArrete, 'Devise', c.devise, 'Statut', c.statut]),
    l(['Section', 'Entité / bordereau', 'Devise de tenue', 'Taux', 'Biens', 'Brut', 'Amortissements', 'VNC']),
    ...c.entites.map((e) =>
      l([
        'Contribution',
        e.code,
        e.deviseTenue,
        e.taux,
        e.nombreBiens,
        e.converti?.brut ?? null,
        e.converti?.amortissements ?? null,
        e.converti?.vnc ?? null,
      ]),
    ),
    ...c.eliminations.map((e) =>
      l([
        LIBELLES_ELIMINATION[e.type] ?? e.type,
        `${e.bordereauNumero ?? ''} ${e.cedant}>${e.receveur}`,
        '',
        '',
        e.nombreBiens,
        e.ajustement.brut,
        e.ajustement.amortissements,
        e.ajustement.vnc,
      ]),
    ),
    l([
      'Cumul des entités',
      '',
      '',
      '',
      '',
      c.totaux.cumul.brut,
      c.totaux.cumul.amortissements,
      c.totaux.cumul.vnc,
    ]),
    l([
      'Éliminations',
      '',
      '',
      '',
      '',
      c.totaux.eliminations.brut,
      c.totaux.eliminations.amortissements,
      c.totaux.eliminations.vnc,
    ]),
    l([
      'Consolidé',
      '',
      '',
      '',
      '',
      c.totaux.consolide.brut,
      c.totaux.consolide.amortissements,
      c.totaux.consolide.vnc,
    ]),
  ];
  const blob = new Blob([String.fromCharCode(0xfeff), lignes.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `consolidation-${c.groupe.code}-${c.dateArrete}-${c.devise}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Consolidation de groupe des immobilisations (ENT-01) : contributions des entités converties au
 * cours de clôture, éliminations intra-groupe (marges internes, doubles comptabilisations), totaux.
 */
export function ConsolidationGroupe({ entiteId }: { entiteId: string }) {
  const [dateArrete, setDateArrete] = useState(() => new Date().toISOString().slice(0, 10));
  const [devise, setDevise] = useState('');
  const [resultat, setResultat] = useState<Consolidation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const consolider = useCallback(async () => {
    setEnCours(true);
    setMessage(null);
    try {
      const params = new URLSearchParams({ dateArrete });
      if (devise) params.set('devise', devise);
      setResultat(await appeler<Consolidation>(`/api/v1/consolidation-groupe?${params}`, { entiteId }));
    } catch (e) {
      setResultat(null);
      setMessage(e instanceof ErreurApi ? e.message : 'Consolidation impossible.');
    } finally {
      setEnCours(false);
    }
  }, [entiteId, dateArrete, devise]);

  useEffect(() => {
    void consolider();
    // Calcul initial à l'ouverture et au changement d'entité ; ensuite sur demande.
  }, [entiteId]);

  const d = resultat?.decimales ?? 0;
  const cellules = (m: MontantsConsolides | null) => (
    <>
      <td className="num">{montant(m?.brut, d)}</td>
      <td className="num">{montant(m?.amortissements, d)}</td>
      <td className="num">{montant(m?.vnc, d)}</td>
    </>
  );

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Consolidation de groupe</h1>
            <p>
              Immobilisations des entités du groupe à la date d’arrêté, converties dans la devise de
              consolidation au cours de clôture, après élimination des opérations intra-groupe.
            </p>
          </div>
          {resultat && (
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => telechargerCsv(resultat)}
            >
              Exporter CSV
            </button>
          )}
        </div>
        <div className="ak-card-body">
          <form
            className="filtres-conso"
            onSubmit={(e) => {
              e.preventDefault();
              void consolider();
            }}
          >
            <label>
              Date d’arrêté
              <input
                type="date"
                value={dateArrete}
                required
                onChange={(e) => setDateArrete(e.target.value)}
              />
            </label>
            <label>
              Devise de consolidation
              <select value={devise} onChange={(e) => setDevise(e.target.value)}>
                <option value="">Devise de l’entité de travail</option>
                {DEVISES.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="bouton" disabled={enCours || !dateArrete}>
              {enCours ? 'Calcul…' : 'Consolider'}
            </button>
          </form>
          <AlerteFlash message={message} />

          {resultat && (
            <>
              <p className="conso-entete">
                <strong>{resultat.groupe.libelle}</strong> · arrêté au {dateFr(resultat.dateArrete)} ·
                montants en {resultat.devise}{' '}
                <span
                  className={`badge-attribution badge-attribution-${LIBELLES_STATUT[resultat.statut].ton}`}
                >
                  {LIBELLES_STATUT[resultat.statut].libelle}
                </span>
              </p>
              {resultat.horsPerimetre.length > 0 && (
                <p className="muted">
                  Entités du groupe hors de vos droits, non consolidées :{' '}
                  {resultat.horsPerimetre.map((e) => `${e.code} (${e.raisonSociale})`).join(', ')}.
                </p>
              )}

              <h3>Tableau consolidé</h3>
              <div className="table-wrap">
                <table className="tableau org-table" aria-label="Tableau consolidé">
                  <thead>
                    <tr>
                      <th>Rubrique</th>
                      <th className="num">Valeur brute</th>
                      <th className="num">Amortissements</th>
                      <th className="num">VNC</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Cumul des entités</td>
                      {cellules(resultat.totaux.cumul)}
                    </tr>
                    <tr>
                      <td>Éliminations intra-groupe</td>
                      {cellules(resultat.totaux.eliminations)}
                    </tr>
                    <tr className="ligne-total">
                      <td>Immobilisations consolidées</td>
                      {cellules(resultat.totaux.consolide)}
                    </tr>
                  </tbody>
                </table>
              </div>

              <h3>Contributions des entités</h3>
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table" aria-label="Contributions des entités">
                  <thead>
                    <tr>
                      <th>Entité</th>
                      <th>Devise de tenue</th>
                      <th>Cours de clôture</th>
                      <th className="num">Biens</th>
                      <th className="num">Valeur brute</th>
                      <th className="num">Amortissements</th>
                      <th className="num">VNC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultat.entites.map((e) => (
                      <tr key={e.entiteId}>
                        <td>
                          <strong>{e.code}</strong>
                          <br />
                          <small className="muted">{e.raisonSociale}</small>
                        </td>
                        <td>{e.deviseTenue}</td>
                        <td>
                          {e.taux === null ? (
                            <span className="badge-attribution badge-attribution-erreur">Taux manquant</span>
                          ) : (
                            <>
                              {Number(e.taux).toLocaleString('fr-FR', { maximumFractionDigits: 8 })}
                              <br />
                              <small className="muted">
                                {LIBELLES_ORIGINE_TAUX[e.origineTaux ?? ''] ?? e.origineTaux}
                                {e.dateTaux ? ` au ${dateFr(e.dateTaux)}` : ''}
                              </small>
                            </>
                          )}
                        </td>
                        <td className="num">{e.nombreBiens}</td>
                        {cellules(e.converti)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3>Éliminations intra-groupe</h3>
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table" aria-label="Éliminations intra-groupe">
                  <thead>
                    <tr>
                      <th>Nature</th>
                      <th>Bordereau</th>
                      <th>Cédant → receveur</th>
                      <th className="num">VNC cédée</th>
                      <th className="num">Valeur d’entrée</th>
                      <th className="num">Marge</th>
                      <th className="num">dont amortie</th>
                      <th className="num">Ajust. brut</th>
                      <th className="num">Ajust. amort.</th>
                      <th className="num">Ajust. VNC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultat.eliminations.length === 0 && (
                      <tr>
                        <td colSpan={10}>Aucune opération intra-groupe à éliminer à cette date.</td>
                      </tr>
                    )}
                    {resultat.eliminations.map((e) => (
                      <tr key={`${e.type}-${e.bordereauId}`}>
                        <td>{LIBELLES_ELIMINATION[e.type] ?? e.type}</td>
                        <td>{e.bordereauNumero ?? '—'}</td>
                        <td>
                          {e.cedant} → {e.receveur}
                          <br />
                          <small className="muted">
                            {dateFr(e.dateTransfert)} · {e.nombreBiens} bien(s)
                            {e.pieceEntreeNumero ? ` · ${e.pieceEntreeNumero}` : ''}
                          </small>
                        </td>
                        <td className="num">{montant(e.vncCedee, d)}</td>
                        <td className="num">{montant(e.valeurEntree, d)}</td>
                        <td className="num">{montant(e.marge, d)}</td>
                        <td className="num">{montant(e.amortissementMarge, d)}</td>
                        {cellules(e.ajustement)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {resultat.anomalies.length > 0 && (
                <>
                  <h3>Points d’attention</h3>
                  <ul className="conso-anomalies">
                    {resultat.anomalies.map((a, i) => (
                      <li key={i}>{a.message}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="muted conso-mention">{resultat.mention}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
