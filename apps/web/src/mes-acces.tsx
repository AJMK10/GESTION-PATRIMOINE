import { Picto } from './picto.js';
import { metaProfil } from './profil-badges.js';

export interface GroupeAcces {
  titre: string;
  pages: { vue: string; titre: string; ouverte: boolean }[];
}

/**
 * Ce que la personne peut ouvrir. L'administrateur voit aussi ce que son offre ne comprend pas :
 * à lui, rien d'autre ne peut manquer.
 */
export function MesAcces({
  profils,
  particulier,
  groupes,
  onNaviguer,
}: {
  profils: readonly string[];
  /** Chez un particulier, les niveaux d'une entreprise (directeur, comptable…) ne disent rien. */
  particulier: boolean;
  groupes: GroupeAcces[];
  onNaviguer: (vue: string) => void;
}) {
  const administrateur = profils.includes('ADMIN_SYSTEME');
  const visibles = groupes
    .map((g) => ({ ...g, pages: administrateur ? g.pages : g.pages.filter((p) => p.ouverte) }))
    .filter((g) => g.pages.length > 0);
  const toutes = visibles.flatMap((g) => g.pages);
  const ouvertes = toutes.filter((p) => p.ouverte).length;
  const niveaux = (particulier ? [] : profils).map(metaProfil).sort((a, b) => a.priorite - b.priorite);

  return (
    <div className="ak-card mes-acces">
      <div className="ak-card-header">
        <div>
          <h2>Mes accès</h2>
          <p>
            {administrateur
              ? `Vous êtes administrateur : toutes les fonctions de votre offre vous sont ouvertes (${ouvertes} sur ${toutes.length}).`
              : `${ouvertes} fonctions vous sont ouvertes. Votre administrateur peut vous en donner d’autres.`}
          </p>
        </div>
      </div>
      <div className="ak-card-body">
        {niveaux.length > 0 && (
          <>
            <h3>Mes niveaux d’accès</h3>
            <ul className="mes-acces-niveaux">
              {niveaux.map((n) => (
                <li key={n.code}>
                  <i style={{ background: n.couleur }} aria-hidden />
                  {n.libelle}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mes-acces-groupes">
          {visibles.map((g) => (
            <section key={g.titre}>
              <h3>{g.titre}</h3>
              <ul>
                {g.pages.map((p) => (
                  <li key={p.vue}>
                    {p.ouverte ? (
                      <button type="button" onClick={() => onNaviguer(p.vue)}>
                        <Picto vue={p.vue} />
                        <span>{p.titre}</span>
                        <em className="mes-acces-oui">Ouvert</em>
                      </button>
                    ) : (
                      <span className="mes-acces-ferme">
                        <Picto vue={p.vue} />
                        <span>{p.titre}</span>
                        <em>Offre supérieure</em>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
