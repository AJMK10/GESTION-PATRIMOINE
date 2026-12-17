import { useEffect, useState } from 'react';

import { appeler, ErreurApi, type BienPortail, type PageBienPortail, type PieceASigner } from './api.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';

/** Accueil d'un simple utilisateur : ses biens et ce qu'il doit signer. */
export function RecapDetenteur({
  entiteId,
  onNaviguer,
}: {
  entiteId: string;
  onNaviguer: (vue: string) => void;
}) {
  const [biens, setBiens] = useState<BienPortail[] | null>(null);
  const [total, setTotal] = useState(0);
  const [aSigner, setASigner] = useState<PieceASigner[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      appeler<PageBienPortail>('/api/v1/portail/mes-biens?taille=5', { entiteId }),
      appeler<PieceASigner[]>('/api/v1/portail/pieces-a-signer', { entiteId }),
    ])
      .then(([page, pieces]) => {
        const liste = (page.donnees as BienPortail[] | undefined) ?? [];
        setBiens(liste);
        setTotal(page.total ?? liste.length);
        setASigner(pieces);
      })
      .catch((e: unknown) =>
        setMessage(e instanceof ErreurApi ? e.message : 'Impossible de charger vos biens.'),
      );
  }, [entiteId]);

  if (message) return <AlerteFlash message={message} />;
  if (!biens) return <p className="etat">Chargement…</p>;

  return (
    <div className="dash2-section">
      <h2>Mon récapitulatif</h2>
      <ul className="dash2-kpis">
        <li>
          <button type="button" className="dash2-kpi ton-bleu grand" onClick={() => onNaviguer('portail')}>
            <span className="dash2-kpi-tete">
              <span className="dash2-kpi-picto">
                <Picto vue="portail" />
              </span>
              <span className="dash2-kpi-libelle">Biens à mon nom</span>
            </span>
            <span className="dash2-kpi-valeur">{total}</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className={`dash2-kpi grand ton-${aSigner.length > 0 ? 'rouge' : 'gris'}`}
            onClick={() => onNaviguer('portail')}
          >
            <span className="dash2-kpi-tete">
              <span className="dash2-kpi-picto">
                <Picto vue="fiche" />
              </span>
              <span className="dash2-kpi-libelle">Remises à signer</span>
            </span>
            <span className="dash2-kpi-valeur">{aSigner.length}</span>
          </button>
        </li>
      </ul>
      <article className="dash2-carte">
        <header>
          <h2>
            <Picto vue="portail" />
            Mes biens
          </h2>
        </header>
        {biens.length === 0 ? (
          <p className="dash2-muet">Aucun bien ne vous a encore été confié.</p>
        ) : (
          <ul className="dash2-recents">
            {biens.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => onNaviguer('portail')}>
                  <Picto vue="biens" />
                  <span>
                    <strong>{b.libelle}</strong>
                    <small>{b.codeBien}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {total > biens.length && (
          <button type="button" className="lien" onClick={() => onNaviguer('portail')}>
            Voir mes {total} biens
          </button>
        )}
      </article>
    </div>
  );
}
