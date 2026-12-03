import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type PageTauxChange,
  type PageValeurReferentiel,
  type TauxChange,
  type ValeurReferentiel,
} from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGererListes: boolean;
  peutSaisirTaux: boolean;
  peutLireTaux?: boolean;
}

const TYPES = [
  { code: 'MOTIF_TRANSFERT', libelle: 'Motifs de transfert' },
  { code: 'MOTIF_MOUVEMENT', libelle: 'Motifs de mouvement' },
  { code: 'MOTIF_RESTITUTION', libelle: 'Motifs de restitution' },
  { code: 'MOTIF_REFORME', libelle: 'Motifs de réforme' },
  { code: 'MOTIF_ECART', libelle: 'Motifs d’écart inventaire' },
  { code: 'ETAT_PHYSIQUE', libelle: 'États physiques' },
  { code: 'MODE_ENTREE', libelle: 'Modes d’entrée' },
  { code: 'MODE_SORTIE', libelle: 'Modes de sortie' },
  { code: 'SOURCE_FINANCEMENT', libelle: 'Sources de financement' },
  { code: 'TYPE_LOCALISATION', libelle: 'Types de localisation' },
  { code: 'TYPE_DOCUMENT', libelle: 'Types de document' },
  { code: 'TYPE_ENGAGEMENT', libelle: 'Types d’engagement' },
  { code: 'TYPE_PIECE', libelle: 'Types de pièce' },
  { code: 'UNITE', libelle: 'Unités' },
  { code: 'UNITE_OEUVRE', libelle: 'Unités d’œuvre' },
  { code: 'METHODE_ESTIMATION', libelle: 'Méthodes d’estimation' },
  { code: 'TYPE_PANNE', libelle: 'Types de panne' },
  { code: 'BAILLEUR', libelle: 'Bailleurs' },
] as const;

type CodeListe = (typeof TYPES)[number]['code'];

/** Listes de valeurs et taux (US-016). */
export function Listes({ entiteId, peutGererListes, peutSaisirTaux, peutLireTaux = true }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [type, setType] = useState<CodeListe>('MOTIF_TRANSFERT');
  const [valeurs, setValeurs] = useState<ValeurReferentiel[]>([]);
  const [taux, setTaux] = useState<TauxChange[]>([]);
  const [messageListes, setMessageListes] = useState<string | null>(null);
  const [messageTaux, setMessageTaux] = useState<string | null>(null);
  const [chargementListes, setChargementListes] = useState(true);
  const [chargementTaux, setChargementTaux] = useState(true);
  const [modalValeur, setModalValeur] = useState(false);
  const [modalModifier, setModalModifier] = useState<ValeurReferentiel | null>(null);
  const [modalTaux, setModalTaux] = useState(false);
  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [libelleModif, setLibelleModif] = useState('');
  const [dateTaux, setDateTaux] = useState(() => new Date().toISOString().slice(0, 10));
  const [valeurTaux, setValeurTaux] = useState('655.957');

  const typeCourant = TYPES.find((t) => t.code === type) ?? TYPES[0];

  const chargerListes = useCallback(async () => {
    setChargementListes(true);
    setMessageListes(null);
    try {
      const page = await appeler<PageValeurReferentiel>(
        `/api/v1/referentiels/listes/${type}?taille=200&statut=ACTIF`,
        { entiteId },
      );
      setValeurs((page.donnees as ValeurReferentiel[]) ?? []);
    } catch (erreur: unknown) {
      setValeurs([]);
      setMessageListes(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les listes.');
    } finally {
      setChargementListes(false);
    }
  }, [entiteId, type]);

  const chargerTaux = useCallback(async () => {
    if (!peutLireTaux) {
      setTaux([]);
      setChargementTaux(false);
      setMessageTaux(null);
      return;
    }
    setChargementTaux(true);
    setMessageTaux(null);
    try {
      const page = await appeler<PageTauxChange>('/api/v1/referentiels/devises/EUR/taux?taille=20', {
        entiteId,
      });
      setTaux((page.donnees as TauxChange[]) ?? []);
    } catch (erreur: unknown) {
      setTaux([]);
      setMessageTaux(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les taux.');
    } finally {
      setChargementTaux(false);
    }
  }, [entiteId, peutLireTaux]);

  useEffect(() => {
    void chargerListes();
  }, [chargerListes]);

  useEffect(() => {
    void chargerTaux();
  }, [chargerTaux]);

  function ouvrirModification(v: ValeurReferentiel) {
    setLibelleModif(v.libelle);
    setModalModifier(v);
  }

  function desactiverValeur(v: ValeurReferentiel) {
    demander({
      titre: 'Confirmer la désactivation',
      message: `Désactiver « ${v.libelle} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Désactiver',
      onConfirmer: async () => {
        setMessageListes(null);
        try {
          await appeler<ValeurReferentiel>(`/api/v1/referentiels/valeurs/${v.id}/desactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(v.version ?? 1),
            corps: { typeReferentiel: type },
          });
          setMessageListes(`« ${v.libelle} » désactivé.`);
          await chargerListes();
        } catch (erreur: unknown) {
          setMessageListes(erreur instanceof ErreurApi ? erreur.message : 'Désactivation refusée.');
        }
      },
    });
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="listes-grille">
        <section className="ak-card">
          <div className="ak-card-header">
            <div>
              <h1>Listes de valeurs</h1>
              <p>Codes métier réutilisés dans les formulaires patrimoniaux (US-016).</p>
            </div>
            {peutGererListes ? (
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle="Nouvelle valeur"
                onClick={() => setModalValeur(true)}
              />
            ) : (
              <span className="badge">Lecture seule</span>
            )}
          </div>
          <div className="ak-card-body">
            <label className="filtre-champ">
              Type de liste
              <select value={type} onChange={(e) => setType(e.target.value as CodeListe)}>
                {TYPES.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.libelle}
                  </option>
                ))}
              </select>
            </label>

            <AlerteFlash message={messageListes} />

            {chargementListes ? (
              <p className="etat">Chargement…</p>
            ) : valeurs.length === 0 ? (
              <div className="empty-state">
                <strong>Aucune valeur active</strong>
                <span>
                  {peutGererListes
                    ? `Ajoutez une valeur pour « ${typeCourant.libelle} ».`
                    : 'Aucune valeur pour cette liste, ou droits insuffisants pour en créer.'}
                </span>
                {peutGererListes && (
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Ajouter une valeur"
                    onClick={() => setModalValeur(true)}
                  />
                )}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Libellé</th>
                      <th>Portée</th>
                      <th>Statut</th>
                      {peutGererListes ? <th className="col-actions">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {valeurs.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <code className="org-code">{v.code}</code>
                        </td>
                        <td>
                          <strong className="org-libelle">{v.libelle}</strong>
                        </td>
                        <td>{v.systeme ? 'Système' : 'Entité'}</td>
                        <td>
                          <span className="badge">{v.statut}</span>
                        </td>
                        {peutGererListes ? (
                          <td className="col-actions">
                            <div className="org-actions" role="group" aria-label={`Actions ${v.libelle}`}>
                              <BoutonIcone
                                action="modifier"
                                title="Modifier le libellé"
                                onClick={() => ouvrirModification(v)}
                              />
                              {!v.systeme ? (
                                <BoutonIcone
                                  action="supprimer"
                                  title="Désactiver"
                                  onClick={() => desactiverValeur(v)}
                                />
                              ) : (
                                <span className="org-action-spacer" aria-hidden />
                              )}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section className="ak-card">
          <div className="ak-card-header">
            <div>
              <h1>Taux EUR → XOF</h1>
              <p>Cours utilisés pour les valorisations en devise (proposés à la date de facture).</p>
            </div>
            {peutSaisirTaux ? (
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle="Saisir un taux"
                onClick={() => setModalTaux(true)}
              />
            ) : peutLireTaux ? (
              <span className="badge">Lecture seule</span>
            ) : null}
          </div>
          <div className="ak-card-body">
            {!peutLireTaux ? (
              <div className="empty-state">
                <strong>Consultation non autorisée</strong>
                <span>
                  La permission <code>parametre-entite:lire</code> est requise pour afficher les taux sur
                  cette entité. Contactez un administrateur fonctionnel.
                </span>
              </div>
            ) : (
              <>
                <AlerteFlash message={messageTaux} />
                {chargementTaux ? (
                  <p className="etat">Chargement…</p>
                ) : taux.length === 0 ? (
                  <div className="empty-state">
                    <strong>Aucun taux saisi</strong>
                    <span>Enregistrez un cours EUR → XOF pour les conversions.</span>
                    {peutSaisirTaux && (
                      <BoutonIcone
                        action="ajouter"
                        avecLibelle
                        libelle="Saisir un taux"
                        onClick={() => setModalTaux(true)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="tableau tableau-hover org-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Taux</th>
                          <th>Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {taux.map((t) => (
                          <tr key={t.id}>
                            <td>
                              <code className="org-code">{t.date}</code>
                            </td>
                            <td>
                              <strong className="org-libelle">{t.taux}</strong>
                            </td>
                            <td>{t.source ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      <Modal
        ouvert={modalValeur}
        onFermer={() => setModalValeur(false)}
        titre="Nouvelle valeur"
        sousTitre={typeCourant.libelle}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessageListes(null);
            void appeler<ValeurReferentiel>(`/api/v1/referentiels/listes/${type}`, {
              entiteId,
              method: 'POST',
              corps: { code, libelle },
            })
              .then(async () => {
                setCode('');
                setLibelle('');
                setModalValeur(false);
                setMessageListes('Valeur créée.');
                await chargerListes();
              })
              .catch((erreur: unknown) => {
                setMessageListes(erreur instanceof Error ? erreur.message : 'Création refusée.');
              });
          }}
        >
          <label>
            Code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={30}
              required
            />
          </label>
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={150} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="ajouter" avecLibelle libelle="Créer" type="submit" />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={modalModifier != null}
        onFermer={() => setModalModifier(null)}
        titre="Modifier le libellé"
        sousTitre={
          modalModifier ? `${modalModifier.code}${modalModifier.systeme ? ' (système)' : ''}` : undefined
        }
      >
        {modalModifier && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              const cible = modalModifier;
              setMessageListes(null);
              void appeler<ValeurReferentiel>(`/api/v1/referentiels/valeurs/${cible.id}`, {
                entiteId,
                method: 'PUT',
                ifMatch: String(cible.version ?? 1),
                corps: { typeReferentiel: type, libelle: libelleModif },
              })
                .then(async () => {
                  setModalModifier(null);
                  setMessageListes(`Libellé de « ${cible.code} » mis à jour.`);
                  await chargerListes();
                })
                .catch((erreur: unknown) => {
                  setMessageListes(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                });
            }}
          >
            <p className="etat">
              Le code <code>{modalModifier.code}</code> ne peut pas être modifié
              {modalModifier.systeme ? ' (valeur système)' : ''}.
            </p>
            <label>
              Libellé
              <input
                value={libelleModif}
                onChange={(e) => setLibelleModif(e.target.value)}
                maxLength={150}
                required
                autoFocus
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone action="modifier" avecLibelle libelle="Enregistrer" type="submit" />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        ouvert={modalTaux}
        onFermer={() => setModalTaux(false)}
        titre="Saisir un taux"
        sousTitre="EUR → XOF"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessageTaux(null);
            void appeler<TauxChange>('/api/v1/referentiels/devises/EUR/taux', {
              entiteId,
              method: 'POST',
              corps: { deviseCible: 'XOF', date: dateTaux, taux: valeurTaux },
            })
              .then(async () => {
                setModalTaux(false);
                setMessageTaux('Taux enregistré.');
                await chargerTaux();
              })
              .catch((erreur: unknown) => {
                setMessageTaux(erreur instanceof Error ? erreur.message : 'Saisie refusée.');
              });
          }}
        >
          <label>
            Date
            <input type="date" value={dateTaux} onChange={(e) => setDateTaux(e.target.value)} required />
          </label>
          <label>
            Taux
            <input value={valeurTaux} onChange={(e) => setValeurTaux(e.target.value)} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="ajouter" avecLibelle libelle="Enregistrer" type="submit" />
          </div>
        </form>
      </Modal>
    </div>
  );
}
