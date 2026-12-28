import { useEffect, useRef } from 'react';
import { Trait } from './trait.js';

/** Offre souscrite par entité (fournie par /api/v1/moi), null hors abonnement SaaS. */
export type OffreSouscrite = { code: string; libelle: string };

const TRACES_OFFRE: Record<string, string> = {
  // Maison
  PARTICULIER: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  // Cube : la base du registre
  ESSENTIEL: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9zM3 7.5 12 12l9-4.5M12 12v9',
  // Mallette
  PROFESSIONNEL: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18M12 12v2',
  // Immeuble
  ENTREPRISE: 'M5 21V3h9v18M14 9h5v12M3 21h18M8 7h3M8 11h3M8 15h3',
  // Diamant
  SUR_DEVIS: 'M6 4h12l4 6-10 11L2 10l4-6zM2 10h20M9 10l3 11 3-11-3-6z',
};

/** Pastille « mon offre » du tableau de bord : icône propre à chaque offre, cadenas si lecture seule. */
export function PastilleOffre({
  offre,
  essai,
  lectureSeule,
  onOuvrir,
}: {
  offre: OffreSouscrite;
  essai: boolean;
  lectureSeule: boolean;
  /** Absent pour les utilisateurs qui n'ont pas accès à l'écran Abonnement. */
  onOuvrir?: (() => void) | undefined;
}) {
  const contenu = (
    <>
      <span className="offre-pastille-icone">
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d={TRACES_OFFRE[offre.code] ?? TRACES_OFFRE['ESSENTIEL']} />
        </svg>
      </span>
      <span className="offre-pastille-texte">
        <small>Mon offre</small>
        <strong>{offre.libelle}</strong>
      </span>
      {(essai || lectureSeule) && (
        <span className={`offre-pastille-etat${lectureSeule ? ' verrouillee' : ''}`}>
          {lectureSeule ? (
            <>
              <Trait nom="lock" /> Lecture seule
            </>
          ) : (
            'Essai'
          )}
        </span>
      )}
    </>
  );
  const classe = `offre-pastille offre-${offre.code.toLowerCase().replace('_', '-')}`;
  return onOuvrir ? (
    <button type="button" className={classe} onClick={onOuvrir} title="Voir mon abonnement">
      {contenu}
    </button>
  ) : (
    <div className={classe}>{contenu}</div>
  );
}

export type IssuePaiement =
  | { issue: 'succes'; offre: string; modules: string[]; numeroFacture: string | null }
  | { issue: 'echec'; motif: string | null };

/** Retour de paiement : le cadenas s'ouvre si l'offre est activée, sinon il résiste et reste fermé. */
export function CadenasPaiement({
  resultat,
  onFermer,
  onVoirFacture,
}: {
  resultat: IssuePaiement;
  onFermer: () => void;
  onVoirFacture: () => void;
}) {
  const boutonRef = useRef<HTMLButtonElement | null>(null);
  const succes = resultat.issue === 'succes';

  useEffect(() => {
    boutonRef.current?.focus();
    const auClavier = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer();
    };
    window.addEventListener('keydown', auClavier);
    return () => window.removeEventListener('keydown', auClavier);
  }, [onFermer]);

  return (
    <div className="modal-backdrop cadenas-fond">
      <div
        className={`cadenas-carte ${succes ? 'cadenas-succes' : 'cadenas-echec'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cadenas-titre"
      >
        <svg className="cadenas" viewBox="0 0 120 140" aria-hidden>
          <path className="cadenas-anse" d="M36 80V42a24 24 0 0 1 48 0v38" />
          <rect className="cadenas-corps" x="22" y="62" width="76" height="62" rx="12" />
          <circle className="cadenas-serrure" cx="60" cy="88" r="7" />
          <path className="cadenas-serrure" d="M57 90h6l2 16H55z" />
          <path className="cadenas-coche" d="M44 94l11 11 22-23" pathLength={1} />
        </svg>
        {resultat.issue === 'succes' ? (
          <>
            <h2 id="cadenas-titre">Offre {resultat.offre} activée</h2>
            <p>
              Paiement confirmé
              {resultat.numeroFacture ? `, facture ${resultat.numeroFacture}` : ''}.
            </p>
            {resultat.modules.length > 0 ? (
              <ul className="cadenas-modules">
                {resultat.modules.map((m, i) => (
                  <li key={m} style={{ animationDelay: `${1.5 + i * 0.12}s` }}>
                    <span aria-hidden>✓</span> {m}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Registre, acquisitions, affectations, inventaire mobile et états de base sont ouverts.</p>
            )}
          </>
        ) : (
          <>
            <h2 id="cadenas-titre">Paiement non abouti</h2>
            <p>{resultat.motif ?? 'Le paiement n’a pas été terminé.'}</p>
            <p>Votre offre n’a pas changé. Vous pouvez réessayer.</p>
          </>
        )}
        <div className="cadenas-actions">
          {succes && (
            <button type="button" className="bouton bouton-secondaire" onClick={onVoirFacture}>
              Voir ma facture
            </button>
          )}
          <button ref={boutonRef} type="button" className="bouton bouton-primaire" onClick={onFermer}>
            {succes ? 'Commencer' : 'Fermer'}
          </button>
        </div>
      </div>
    </div>
  );
}
