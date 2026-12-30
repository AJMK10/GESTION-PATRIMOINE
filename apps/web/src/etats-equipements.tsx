import { useCallback, useEffect, useState } from 'react';
import type {
  Categorie,
  EtatsEquipements as Etats,
  Localisation,
  PageCategorie,
  PageLocalisation,
} from '@sigp/contracts';

import { appeler, ErreurApi } from './api.js';
import { classeEtat, ETATS_PHYSIQUES, libelleEtat, NON_RENSEIGNE } from './etats-physiques.js';
import { AlerteFlash } from './flash.js';
import { Trait } from './trait.js';

interface Proprietes {
  entiteId: string;
  onBien: (bienId: string) => void;
  onInventaire: () => void;
}

const TAILLE = 50;

function ton(code: string): string {
  return ETATS_PHYSIQUES.find((e) => e.code === code)?.ton ?? 'neutre';
}

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * État des équipements : combien de biens sont neufs, bons, moyens, mauvais ou hors service, selon
 * l'état noté au dernier comptage d'inventaire (ou sur la fiche), et la liste des biens concernés.
 */
export function EtatsEquipements({ entiteId, onBien, onInventaire }: Proprietes) {
  const [donnees, setDonnees] = useState<Etats | null>(null);
  const [etat, setEtat] = useState('');
  const [categorieId, setCategorieId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [recherche, setRecherche] = useState('');
  const [rechercheAppliquee, setRechercheAppliquee] = useState('');
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<Categorie[]>([]);
  const [sites, setSites] = useState<Localisation[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    void appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId })
      .then((p) => setCategories((p.donnees as Categorie[] | undefined) ?? []))
      .catch(() => setCategories([]));
    void appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=SITE&statut=ACTIF', {
      entiteId,
    })
      .then((p) => setSites((p.donnees as Localisation[] | undefined) ?? []))
      .catch(() => setSites([]));
  }, [entiteId]);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    const params = new URLSearchParams({ page: String(page), taille: String(TAILLE) });
    if (etat) params.set('etat', etat);
    if (categorieId) params.set('categorieId', categorieId);
    if (siteId) params.set('localisationId', siteId);
    if (rechercheAppliquee) params.set('q', rechercheAppliquee);
    try {
      setDonnees(await appeler<Etats>(`/api/v1/biens/etats?${params.toString()}`, { entiteId }));
    } catch (e: unknown) {
      setErreur(e instanceof ErreurApi ? e.message : 'État des équipements indisponible.');
    } finally {
      setChargement(false);
    }
  }, [entiteId, page, etat, categorieId, siteId, rechercheAppliquee]);

  useEffect(() => {
    void charger();
  }, [charger]);

  const totalBiens = donnees?.resume.reduce((s, r) => s + r.nombre, 0) ?? 0;
  const nonNotes = donnees?.resume.find((r) => r.code === NON_RENSEIGNE)?.nombre ?? 0;
  const pages = donnees ? Math.max(1, Math.ceil(donnees.total / donnees.taille)) : 1;

  function choisirEtat(code: string) {
    setEtat((actuel) => (actuel === code ? '' : code));
    setPage(1);
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>État des équipements</h1>
            <p>
              L’état de chaque bien est celui noté au dernier comptage d’inventaire (téléphone ou ordinateur),
              ou sur sa fiche. Les ordinateurs qui ont l’Agent SIGP sont notés tout seuls, d’après leurs
              pannes (disque, batterie, surchauffe, plantages). Les biens sortis et réformés ne sont pas
              comptés. Cliquez sur un état pour voir ses biens.
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={erreur} />

          {donnees && (
            <ul className="etats-tuiles" aria-label="Biens par état">
              <li>
                <button
                  type="button"
                  className={etat === '' ? 'actif' : undefined}
                  onClick={() => choisirEtat('')}
                >
                  <strong>{totalBiens}</strong>
                  <span>Tous les biens</span>
                </button>
              </li>
              {donnees.resume.map((r) => (
                <li key={r.code}>
                  <button
                    type="button"
                    className={`ton-${ton(r.code)}${etat === r.code ? ' actif' : ''}`}
                    aria-pressed={etat === r.code}
                    onClick={() => choisirEtat(r.code)}
                  >
                    <strong>{r.nombre}</strong>
                    <span>{r.libelle}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {donnees && nonNotes > 0 && (
            <div className="notif-info" style={{ marginBottom: '1rem' }}>
              <strong>
                {nonNotes} bien{nonNotes > 1 ? 's' : ''} sans état noté
              </strong>
              <span>
                Leur état sera noté au prochain inventaire, à chaque bien compté (« Bon » par défaut, à
                changer pour un bien abîmé). Les ordinateurs reliés à l’Agent SIGP n’ont pas besoin d’attendre
                : leur état est noté tout seul.{' '}
                <button type="button" className="lien" onClick={onInventaire}>
                  Aller à l’inventaire
                </button>
              </span>
            </div>
          )}

          <form
            className="etats-filtres"
            onSubmit={(e) => {
              e.preventDefault();
              setRechercheAppliquee(recherche.trim());
              setPage(1);
            }}
          >
            <label>
              Rechercher
              <input
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Code, nom ou numéro de série"
              />
            </label>
            <label>
              Type de bien
              <select
                value={categorieId}
                onChange={(e) => {
                  setCategorieId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tous</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Site
              <select
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tous</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.libelle}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="bouton bouton-secondaire">
              <Trait nom="search" /> Chercher
            </button>
          </form>

          {chargement && !donnees ? (
            <p className="etat">
              <span className="spinner" aria-hidden /> Chargement…
            </p>
          ) : donnees && donnees.donnees.length === 0 ? (
            <p className="etat">Aucun bien pour ces critères.</p>
          ) : (
            donnees && (
              <>
                <div className="table-wrap">
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Bien</th>
                        <th>Code</th>
                        <th>État</th>
                        <th>Noté le</th>
                        <th>Type</th>
                        <th>Lieu</th>
                        <th>Responsable</th>
                      </tr>
                    </thead>
                    <tbody>
                      {donnees.donnees.map((b) => (
                        <tr key={b.bienId} style={{ cursor: 'pointer' }} onClick={() => onBien(b.bienId)}>
                          <td>{b.libelle}</td>
                          <td>
                            <code>{b.codeBien}</code>
                          </td>
                          <td>
                            <span
                              className={`badge ${classeEtat(b.etatCode)}`}
                              style={{ whiteSpace: 'nowrap' }}
                            >
                              {libelleEtat(b.etatCode)}
                            </span>
                          </td>
                          <td>
                            {b.moyen === 'AGENT_SIGP' ? (
                              <span title="État déduit des pannes matérielles remontées par l’Agent SIGP">
                                {b.noteLe ? `${dateCourte(b.noteLe)} · ` : ''}Agent SIGP
                                {b.pannesAgent && b.pannesAgent.length > 0 && (
                                  <small style={{ display: 'block', color: 'var(--sigp-muted)' }}>
                                    {b.pannesAgent.join(', ')}
                                  </small>
                                )}
                              </span>
                            ) : b.noteLe ? (
                              <span title={b.campagneLibelle ?? undefined}>
                                {dateCourte(b.noteLe)}
                                {b.campagneCode ? ` · ${b.campagneCode}` : ''}
                                {b.moyen ? ` · ${b.moyen === 'ORDINATEUR' ? 'ordinateur' : 'téléphone'}` : ''}
                              </span>
                            ) : b.etatCode === NON_RENSEIGNE ? (
                              '—'
                            ) : (
                              'Fiche du bien'
                            )}
                          </td>
                          <td>{b.categorieLibelle ?? '—'}</td>
                          <td>{b.localisationLibelle ?? '—'}</td>
                          <td>{b.detenteurLibelle ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {pages > 1 && (
                  <div className="actions-ligne" style={{ justifyContent: 'center', marginTop: '0.75rem' }}>
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Précédent
                    </button>
                    <span className="etat">
                      Page {page} sur {pages} · {donnees.total} biens
                    </span>
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      disabled={page >= pages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Suivant
                    </button>
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
