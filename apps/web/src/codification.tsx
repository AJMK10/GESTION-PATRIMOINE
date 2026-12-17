import { useEffect, useState } from 'react';

import { appeler, ErreurApi, type ApercuMasqueCode, type MasqueCode, type ModeleEtiquette } from './api.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutModifier: boolean;
  peutValider: boolean;
  peutGererEtiquettes: boolean;
}

type EntreeHistorique = {
  id: string;
  gabarit: string;
  dateEffet: string;
  statut: string;
  creeLe: string;
};

const SEGMENTS = ['{ENTITE}', '{CATEGORIE}', '{FAMILLE}', '{SITE}', '{ANNEE}', '{SEQ:6}'] as const;

const LIBELLE_SYMBOLOGIE: Record<ModeleEtiquette['symbologie'], string> = {
  CODE_128: 'Code 128',
  QR: 'QR',
  LES_DEUX: 'Code 128 + QR',
};

const LIBELLE_STATUT_MASQUE: Record<MasqueCode['statutValidation'], string> = {
  EN_VIGUEUR: 'En vigueur',
  EN_ATTENTE_VALIDATION: 'En attente de validation',
};

const LIBELLE_STATUT_HISTO: Record<string, string> = {
  VALIDE: 'Validé',
  REMPLACE: 'Remplacé',
  SOUMIS: 'Soumis',
};

function dateAujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Masque de code et modèles d'étiquettes (US-018). */
export function Codification({ entiteId, peutModifier, peutValider, peutGererEtiquettes }: Proprietes) {
  const [masque, setMasque] = useState<MasqueCode | null>(null);
  const [historique, setHistorique] = useState<EntreeHistorique[]>([]);
  const [modeles, setModeles] = useState<ModeleEtiquette[]>([]);
  const [gabarit, setGabarit] = useState('{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}');
  const [dateEffet, setDateEffet] = useState(dateAujourdhui);
  const [apercu, setApercu] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalMasque, setModalMasque] = useState(false);
  const [modalModele, setModalModele] = useState(false);
  const [libelle, setLibelle] = useState('');

  function charger() {
    setMessage(null);
    void Promise.all([
      appeler<MasqueCode>('/api/v1/parametres/masque-code', { entiteId }),
      appeler<ModeleEtiquette[]>('/api/v1/parametres/modeles-etiquettes', { entiteId }),
      appeler<EntreeHistorique[]>('/api/v1/parametres/masque-code/historique', { entiteId }),
    ])
      .then(([m, e, h]) => {
        setMasque(m);
        setGabarit(m.gabaritPropose ?? m.gabarit);
        setDateEffet(m.dateEffet || dateAujourdhui());
        setModeles(e);
        setHistorique(h);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger la codification.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId]);

  function insererSegment(segment: string) {
    setGabarit((g) => (g.endsWith('-') || g.length === 0 ? `${g}${segment}` : `${g}-${segment}`));
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Codes et étiquettes</h1>
            <p>Le format du code de vos biens et l’aspect des étiquettes.</p>
          </div>
          <div className="actions-groupe">
            {peutModifier && masque && (
              <BoutonIcone
                action="modifier"
                avecLibelle
                libelle="Proposer un masque"
                onClick={() => {
                  setGabarit(masque.gabaritPropose ?? masque.gabarit);
                  setDateEffet(masque.dateEffet || dateAujourdhui());
                  setApercu(null);
                  setModalMasque(true);
                }}
              />
            )}
            {peutValider && masque?.statutValidation === 'EN_ATTENTE_VALIDATION' && (
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle="Valider"
                onClick={() => {
                  setMessage(null);
                  void appeler<MasqueCode>('/api/v1/parametres/masque-code/validation', {
                    entiteId,
                    method: 'POST',
                    ifMatch: `"${masque.version}"`,
                    corps: { commentaire: 'Validation depuis l’écran de codification' },
                  })
                    .then(() => {
                      setMessage('Masque validé.');
                      charger();
                    })
                    .catch((erreur: unknown) => {
                      setMessage(erreur instanceof Error ? erreur.message : 'Validation refusée.');
                    });
                }}
              />
            )}
            {peutGererEtiquettes && (
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle="Nouveau modèle"
                onClick={() => setModalModele(true)}
              />
            )}
          </div>
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {masque && (
            <div className="table-wrap" style={{ marginBottom: '1.25rem' }}>
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Gabarit en vigueur</th>
                    <th>Date d’effet</th>
                    <th>Statut</th>
                    <th>Proposition</th>
                    {peutModifier || peutValider ? <th className="col-actions">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code className="org-code">{masque.gabarit}</code>
                    </td>
                    <td>{masque.dateEffet}</td>
                    <td>
                      <span className="badge">{LIBELLE_STATUT_MASQUE[masque.statutValidation]}</span>
                    </td>
                    <td>
                      {masque.gabaritPropose ? (
                        <code className="org-code">{masque.gabaritPropose}</code>
                      ) : (
                        <span className="etat">—</span>
                      )}
                    </td>
                    {peutModifier || peutValider ? (
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label="Actions masque">
                          {peutModifier && (
                            <BoutonIcone
                              action="modifier"
                              title="Proposer un masque"
                              onClick={() => {
                                setGabarit(masque.gabaritPropose ?? masque.gabarit);
                                setDateEffet(masque.dateEffet || dateAujourdhui());
                                setApercu(null);
                                setModalMasque(true);
                              }}
                            />
                          )}
                          {peutValider && masque.statutValidation === 'EN_ATTENTE_VALIDATION' && (
                            <BoutonIcone
                              action="valider"
                              title="Valider le masque"
                              onClick={() => {
                                setMessage(null);
                                void appeler<MasqueCode>('/api/v1/parametres/masque-code/validation', {
                                  entiteId,
                                  method: 'POST',
                                  ifMatch: `"${masque.version}"`,
                                  corps: { commentaire: 'Validation depuis l’écran de codification' },
                                })
                                  .then(() => {
                                    setMessage('Masque validé.');
                                    charger();
                                  })
                                  .catch((erreur: unknown) => {
                                    setMessage(
                                      erreur instanceof Error ? erreur.message : 'Validation refusée.',
                                    );
                                  });
                              }}
                            />
                          )}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {historique.length > 0 && (
            <>
              <h2>Historique</h2>
              <div className="table-wrap" style={{ marginBottom: '1.25rem' }}>
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>Gabarit</th>
                      <th>Date d’effet</th>
                      <th>Statut</th>
                      <th>Créé le</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historique.map((h) => (
                      <tr key={h.id}>
                        <td>
                          <code className="org-code">{h.gabarit}</code>
                        </td>
                        <td>{h.dateEffet}</td>
                        <td>
                          <span className="badge">{LIBELLE_STATUT_HISTO[h.statut] ?? h.statut}</span>
                        </td>
                        <td>{h.creeLe.slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h2>Modèles d’étiquettes</h2>
          {modeles.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun modèle</strong>
              <span>Créez un modèle d’étiquette pour l’impression.</span>
              {peutGererEtiquettes && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouveau modèle"
                  onClick={() => setModalModele(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Libellé</th>
                    <th>Dimensions</th>
                    <th>Symbologie</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {modeles.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong className="org-libelle">{m.libelle}</strong>
                        {m.parDefaut ? (
                          <span className="badge" style={{ marginLeft: '0.5rem' }}>
                            Par défaut
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {m.largeurMm ?? '—'}×{m.hauteurMm ?? '—'} mm
                      </td>
                      <td>{LIBELLE_SYMBOLOGIE[m.symbologie]}</td>
                      <td>
                        <span className="badge">{m.statut ?? '—'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalMasque}
        onFermer={() => setModalMasque(false)}
        titre="Proposer un masque"
        sousTitre="Gabarit de code bien"
        largeur="lg"
      >
        <div className="formulaire">
          <label>
            Gabarit
            <input value={gabarit} onChange={(e) => setGabarit(e.target.value)} maxLength={100} />
          </label>
          <div className="org-actions" style={{ flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.75rem' }}>
            {SEGMENTS.map((s) => (
              <button
                key={s}
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => insererSegment(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <label>
            Date d’effet
            <input type="date" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="voir"
              avecLibelle
              libelle="Aperçu"
              onClick={() => {
                setMessage(null);
                void appeler<ApercuMasqueCode>(
                  `/api/v1/parametres/masque-code/apercu?gabarit=${encodeURIComponent(gabarit)}`,
                  { entiteId },
                )
                  .then((a) => setApercu(a.exemple))
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Aperçu impossible.');
                  });
              }}
            />
            {peutModifier && masque && (
              <BoutonIcone
                action="modifier"
                avecLibelle
                libelle="Proposer"
                onClick={() => {
                  setMessage(null);
                  void appeler<MasqueCode>('/api/v1/parametres/masque-code', {
                    entiteId,
                    method: 'PUT',
                    ifMatch: `"${masque.version}"`,
                    corps: {
                      gabarit,
                      dateEffet,
                      motif: 'Proposition depuis l’écran de codification',
                    },
                  })
                    .then(() => {
                      setModalMasque(false);
                      setMessage('Masque proposé.');
                      charger();
                    })
                    .catch((erreur: unknown) => {
                      setMessage(erreur instanceof Error ? erreur.message : 'Proposition refusée.');
                    });
                }}
              />
            )}
          </div>
          {apercu && (
            <p className="etat">
              Exemple : <code>{apercu}</code>
            </p>
          )}
        </div>
      </Modal>

      <Modal ouvert={modalModele} onFermer={() => setModalModele(false)} titre="Nouveau modèle d’étiquette">
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage(null);
            void appeler<ModeleEtiquette>('/api/v1/parametres/modeles-etiquettes', {
              entiteId,
              method: 'POST',
              corps: { libelle, symbologie: 'LES_DEUX', largeurMm: 50, hauteurMm: 25 },
            })
              .then(() => {
                setLibelle('');
                setModalModele(false);
                setMessage('Modèle créé.');
                charger();
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
              });
          }}
        >
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={100} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="ajouter" avecLibelle libelle="Créer" type="submit" />
          </div>
        </form>
      </Modal>
    </div>
  );
}
