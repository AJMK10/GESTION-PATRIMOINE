import { useEffect, useRef, useState } from 'react';

import { TITRES_BLOCS, type BlocAccueil, type IdBloc, type TailleBloc } from './accueil-disposition.js';
import { Trait } from './trait.js';

const TAILLES: { valeur: TailleBloc; libelle: string; aide: string }[] = [
  { valeur: 'petit', libelle: 'Petit', aide: 'Un tiers de la largeur' },
  { valeur: 'moyen', libelle: 'Moyen', aide: 'Deux tiers de la largeur' },
  { valeur: 'large', libelle: 'Large', aide: 'Toute la largeur' },
];

export interface ChiffreChoisi {
  code: string;
  libelle: string;
}

interface Proprietes {
  /** Blocs que ce compte peut afficher, dans l'ordre de l'accueil (masqués compris). */
  blocs: BlocAccueil[];
  onModifier: (id: IdBloc, changement: Partial<BlocAccueil>) => void;
  onDecaler: (id: IdBloc, sens: -1 | 1) => void;
  onDeplacer: (source: IdBloc, cible: IdBloc) => void;
  onReinitialiser: () => void;
  onFermer: () => void;
  /** Met en évidence, sur la page, le bloc survolé dans le panneau. */
  onReperer: (id: IdBloc | null) => void;
  /** Chiffres clés du haut ; absent quand ce bloc n'existe pas pour ce compte. */
  chiffres?: {
    choisis: ChiffreChoisi[];
    ajoutables: ChiffreChoisi[];
    maximum: number;
    personnalises: boolean;
    onDecaler: (code: string, sens: -1 | 1) => void;
    onRetirer: (code: string) => void;
    onAjouter: (code: string) => void;
    onOrigine: () => void;
  };
}

/** Panneau latéral « Personnaliser l'accueil » : l'accueil se met à jour en direct à côté. */
export function PanneauPersonnalisation({
  blocs,
  onModifier,
  onDecaler,
  onDeplacer,
  onReinitialiser,
  onFermer,
  onReperer,
  chiffres,
}: Proprietes) {
  const titre = useRef<HTMLHeadingElement>(null);
  const [glisse, setGlisse] = useState<IdBloc | null>(null);
  const [survol, setSurvol] = useState<IdBloc | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const nbAffiches = blocs.filter((b) => !b.masque).length;

  const fermer = useRef(onFermer);
  fermer.current = onFermer;

  useEffect(() => {
    titre.current?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fermer.current();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, []);

  return (
    <aside className="perso-panneau" aria-labelledby="perso-titre">
      <header className="perso-entete">
        <span className="perso-entete-picto" aria-hidden="true">
          <Trait nom="sliders-horizontal" />
        </span>
        <div>
          <h2 id="perso-titre" ref={titre} tabIndex={-1}>
            Personnaliser l’accueil
          </h2>
          <p>Les changements s’enregistrent tout seuls, pour vous seul.</p>
        </div>
        <button type="button" className="perso-fermer" aria-label="Fermer" title="Fermer" onClick={onFermer}>
          <Trait nom="x" />
        </button>
      </header>

      <div className="perso-corps">
        <section className="perso-section">
          <div className="perso-section-tete">
            <h3>Blocs</h3>
            <small>
              {nbAffiches} affiché{nbAffiches > 1 ? 's' : ''} sur {blocs.length}
            </small>
          </div>
          <p className="perso-aide">
            Glissez une ligne pour changer l’ordre. L’interrupteur montre ou cache le bloc.
          </p>
          <ul className="perso-liste" onMouseLeave={() => onReperer(null)}>
            {blocs.map((b, i) => {
              const nom = TITRES_BLOCS[b.id];
              return (
                <li
                  key={b.id}
                  className={[
                    'perso-ligne',
                    b.masque ? 'masque' : '',
                    glisse === b.id ? 'glisse' : '',
                    glisse && survol === b.id && glisse !== b.id ? 'cible' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  draggable
                  onMouseEnter={() => onReperer(b.masque ? null : b.id)}
                  onDragStart={(e) => {
                    setGlisse(b.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', b.id);
                  }}
                  onDragOver={(e) => {
                    if (!glisse) return;
                    e.preventDefault();
                    if (survol !== b.id) setSurvol(b.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (glisse && glisse !== b.id) onDeplacer(glisse, b.id);
                    setGlisse(null);
                    setSurvol(null);
                  }}
                  onDragEnd={() => {
                    setGlisse(null);
                    setSurvol(null);
                  }}
                >
                  <div className="perso-ligne-haut">
                    <span className="perso-poignee" aria-hidden="true" title="Glisser pour déplacer">
                      <Trait nom="grip-vertical" />
                    </span>
                    <span className="perso-nom">{nom}</span>
                    <span className="perso-ordre">
                      <button
                        type="button"
                        aria-label={`Monter « ${nom} »`}
                        title="Monter"
                        disabled={i === 0}
                        onClick={() => onDecaler(b.id, -1)}
                      >
                        <Trait nom="chevron-up" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Descendre « ${nom} »`}
                        title="Descendre"
                        disabled={i === blocs.length - 1}
                        onClick={() => onDecaler(b.id, 1)}
                      >
                        <Trait nom="chevron-down" />
                      </button>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      className="perso-interrupteur"
                      aria-checked={!b.masque}
                      aria-label={`Afficher « ${nom} »`}
                      title={b.masque ? 'Afficher ce bloc' : 'Cacher ce bloc'}
                      onClick={() => onModifier(b.id, { masque: !b.masque })}
                    >
                      <span />
                    </button>
                  </div>
                  {!b.masque && (
                    <div className="perso-tailles" role="radiogroup" aria-label={`Taille de « ${nom} »`}>
                      {TAILLES.map((t) => (
                        <button
                          key={t.valeur}
                          type="button"
                          role="radio"
                          aria-checked={b.taille === t.valeur}
                          title={t.aide}
                          onClick={() => onModifier(b.id, { taille: t.valeur })}
                        >
                          <span className={`perso-jauge ${t.valeur}`} aria-hidden="true" />
                          {t.libelle}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {chiffres && (
          <section className="perso-section">
            <div className="perso-section-tete">
              <h3>Chiffres clés</h3>
              <small>
                {chiffres.choisis.length} sur {chiffres.maximum} au plus
              </small>
            </div>
            <p className="perso-aide">Les grandes cartes en haut de l’accueil, dans cet ordre.</p>
            {chiffres.choisis.length === 0 ? (
              <p className="perso-vide">Aucun chiffre choisi.</p>
            ) : (
              <ol className="perso-chiffres">
                {chiffres.choisis.map((c, i) => (
                  <li key={c.code}>
                    <span className="perso-rang">{i + 1}</span>
                    <span className="perso-nom">{c.libelle}</span>
                    <span className="perso-ordre">
                      <button
                        type="button"
                        aria-label={`Avancer « ${c.libelle} »`}
                        title="Avancer"
                        disabled={i === 0}
                        onClick={() => chiffres.onDecaler(c.code, -1)}
                      >
                        <Trait nom="chevron-up" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Reculer « ${c.libelle} »`}
                        title="Reculer"
                        disabled={i === chiffres.choisis.length - 1}
                        onClick={() => chiffres.onDecaler(c.code, 1)}
                      >
                        <Trait nom="chevron-down" />
                      </button>
                      <button
                        type="button"
                        className="perso-retirer"
                        aria-label={`Retirer « ${c.libelle} »`}
                        title="Retirer ce chiffre"
                        onClick={() => chiffres.onRetirer(c.code)}
                      >
                        <Trait nom="x" />
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {chiffres.choisis.length >= chiffres.maximum ? (
              <p className="perso-aide">Retirez un chiffre pour en ajouter un autre.</p>
            ) : (
              chiffres.ajoutables.length > 0 && (
                <label className="perso-ajout">
                  <span>
                    <Trait nom="plus" /> Ajouter un chiffre
                  </span>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) chiffres.onAjouter(e.target.value);
                    }}
                  >
                    <option value="">Choisir dans la liste…</option>
                    {chiffres.ajoutables.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.libelle}
                      </option>
                    ))}
                  </select>
                </label>
              )
            )}
            {chiffres.personnalises && (
              <button type="button" className="perso-lien" onClick={chiffres.onOrigine}>
                Revenir aux chiffres d’origine
              </button>
            )}
          </section>
        )}
      </div>

      <footer className="perso-pied">
        {confirmer ? (
          <div className="perso-confirmer" role="alert">
            <span>Accueil d’origine ?</span>
            <button type="button" className="bouton bouton-secondaire" onClick={() => setConfirmer(false)}>
              Non
            </button>
            <button
              type="button"
              className="bouton"
              onClick={() => {
                onReinitialiser();
                setConfirmer(false);
              }}
            >
              Oui, rétablir
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="bouton bouton-secondaire" onClick={() => setConfirmer(true)}>
              <Trait nom="rotate-ccw" /> Remettre par défaut
            </button>
            <button type="button" className="bouton" onClick={onFermer}>
              <Trait nom="check" /> Terminer
            </button>
          </>
        )}
      </footer>
    </aside>
  );
}
