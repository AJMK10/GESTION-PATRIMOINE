import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi, type BienPortail, type PageBienPortail, type PieceASigner } from './api.js';
import { ApercuDocument, type DocumentGenere } from './document-imprimable.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

type Proprietes = { entiteId: string };

/** Portail détenteur (US-047). */
export function Portail({ entiteId }: Proprietes) {
  const [biens, setBiens] = useState<BienPortail[]>([]);
  const [pieces, setPieces] = useState<PieceASigner[]>([]);
  const [chargement, setChargement] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [selection, setSelection] = useState<PieceASigner | null>(null);
  const [motifRefus, setMotifRefus] = useState('');
  const [verifie, setVerifie] = useState(false);
  const [documentSel, setDocumentSel] = useState<DocumentGenere | null>(null);
  const [incidentBien, setIncidentBien] = useState<BienPortail | null>(null);
  const [libelleIncident, setLibelleIncident] = useState('');
  const [descIncident, setDescIncident] = useState('');
  const [demandeEq, setDemandeEq] = useState(false);
  const [libelleDemande, setLibelleDemande] = useState('');

  const charger = useCallback(async () => {
    setChargement(true);
    setMessage(null);
    try {
      const [page, aSigner] = await Promise.all([
        appeler<PageBienPortail>('/api/v1/portail/mes-biens?taille=100', { entiteId }),
        appeler<PieceASigner[]>('/api/v1/portail/pieces-a-signer', { entiteId }),
      ]);
      setBiens((page.donnees as BienPortail[] | undefined) ?? []);
      setPieces(aSigner);
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    } finally {
      setChargement(false);
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  /** Ouvre la pièce à signer ; le PV est affiché tel qu'il sera signé (WKF-03). */
  async function selectionner(p: PieceASigner) {
    setSelection(p);
    setMotifRefus('');
    setVerifie(false);
    setDocumentSel(null);
    if (p.pieceType !== 'PIECE_MOUVEMENT') return;
    try {
      setDocumentSel(
        await appeler<DocumentGenere>(`/api/v1/pieces-mouvement/${p.pieceId}/document`, { entiteId }),
      );
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Document indisponible.');
    }
  }

  async function signer(decision: 'SIGNER' | 'REFUSER') {
    if (!selection) return;
    if (decision === 'SIGNER' && selection.pieceType === 'PIECE_MOUVEMENT' && !documentSel) {
      setMessage('Le document n’est pas encore affiché : patientez puis relisez-le avant de signer.');
      return;
    }
    if (decision === 'SIGNER' && !verifie) {
      setMessage('Cochez la case de vérification avant de signer.');
      return;
    }
    if (decision === 'REFUSER' && motifRefus.trim().length < 3) {
      setMessage('Motif de refus obligatoire (3 caractères minimum).');
      return;
    }
    setEnCours(true);
    setMessage(null);
    try {
      if (selection.pieceType === 'ATTESTATION_NON_DETENTION') {
        await appeler(`/api/v1/attestations-non-detention/${selection.pieceId}/signature`, {
          entiteId,
          method: 'POST',
          cleIdempotence: crypto.randomUUID(),
          corps: {
            decision,
            mode: 'PORTAIL',
            empreinteDocument: selection.empreinteDocument,
            attestationVerification: decision === 'SIGNER',
            ...(decision === 'REFUSER' ? { motif: motifRefus.trim() } : {}),
          },
        });
      } else {
        await appeler(`/api/v1/pieces-mouvement/${selection.pieceId}/signatures`, {
          entiteId,
          method: 'POST',
          cleIdempotence: crypto.randomUUID(),
          corps: {
            decision,
            mode: 'PORTAIL',
            empreinteDocument: documentSel?.empreinte ?? selection.empreinteDocument,
            attestationVerification: decision === 'SIGNER',
            ...(decision === 'REFUSER' ? { motif: motifRefus.trim() } : {}),
          },
        });
      }
      setSelection(null);
      setMotifRefus('');
      setVerifie(false);
      // Après le rechargement, qui efface le message précédent.
      await charger();
      setMessage(decision === 'SIGNER' ? 'Pièce signée.' : 'Signature refusée.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Signature refusée par le serveur.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Mon portail</h1>
            <p>Biens, signatures, incidents et demandes d’équipement (portail détenteur).</p>
          </div>
          <div className="org-actions">
            <BoutonIcone
              action="creer"
              avecLibelle
              libelle="Demander un équipement"
              onClick={() => {
                setDemandeEq(true);
                setLibelleDemande('');
              }}
            />
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <h2 className="section-titre">Pièces à signer</h2>
          {chargement ? (
            <p className="etat">Chargement…</p>
          ) : pieces.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune pièce en attente</strong>
              <span>Les PV et attestations à signer apparaîtront ici.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Biens</th>
                    <th>En attente depuis</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pieces.map((p) => (
                    <tr key={p.pieceId}>
                      <td>
                        <code>{p.numero ?? p.pieceId.slice(0, 8)}</code>
                      </td>
                      <td>
                        <span className="badge">{p.typePiece ?? p.pieceType}</span>
                      </td>
                      <td>{p.date ?? '—'}</td>
                      <td>{p.nombreBiens ?? '—'}</td>
                      <td>{p.enAttenteDepuis ? new Date(p.enAttenteDepuis).toLocaleString('fr-FR') : '—'}</td>
                      <td className="col-actions">
                        <div className="org-actions">
                          <BoutonIcone
                            action="valider"
                            libelle="Signer / refuser"
                            onClick={() => void selectionner(p)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="section-titre" style={{ marginTop: '1.75rem' }}>
            Mes biens
          </h2>
          {chargement ? (
            <p className="etat">Chargement…</p>
          ) : biens.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun bien affecté</strong>
              <span>Les biens dont vous êtes détenteur s’afficheront ici.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Libellé</th>
                    <th>Catégorie</th>
                    <th>Localisation</th>
                    <th>État</th>
                    <th>Affecté le</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {biens.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <code>{b.codeBien}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{b.libelle}</strong>
                      </td>
                      <td>{b.categorie?.libelle ?? b.categorie?.code ?? '—'}</td>
                      <td>{b.localisation?.libelle ?? '—'}</td>
                      <td>{b.etatPhysique ? <span className="badge">{b.etatPhysique}</span> : '—'}</td>
                      <td>{b.dateAffectation ?? '—'}</td>
                      <td className="col-actions">
                        <BoutonIcone
                          action="ouvrir"
                          title="Déclarer un incident"
                          onClick={() => {
                            setIncidentBien(b);
                            setLibelleIncident(`Panne — ${b.codeBien}`);
                            setDescIncident('');
                          }}
                        />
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
        ouvert={incidentBien != null}
        onFermer={() => setIncidentBien(null)}
        titre="Déclarer un incident"
        sousTitre={incidentBien ? `${incidentBien.codeBien} — ${incidentBien.libelle}` : undefined}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!incidentBien) return;
            setEnCours(true);
            void appeler('/api/v1/demandes-intervention', {
              entiteId,
              method: 'POST',
              corps: {
                bienId: incidentBien.id,
                libelle: libelleIncident.trim() || `Incident ${incidentBien.codeBien}`,
                ...(descIncident.trim() ? { description: descIncident.trim() } : {}),
                urgence: 'NORMALE',
              },
            })
              .then(() => {
                setIncidentBien(null);
                setMessage('Incident déclaré — une demande d’intervention a été créée.');
              })
              .catch((err: unknown) => {
                setMessage(err instanceof ErreurApi ? err.message : 'Déclaration refusée.');
              })
              .finally(() => setEnCours(false));
          }}
        >
          <label>
            Libellé
            <input value={libelleIncident} onChange={(e) => setLibelleIncident(e.target.value)} required />
          </label>
          <label>
            Description
            <textarea value={descIncident} onChange={(e) => setDescIncident(e.target.value)} rows={3} />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="enregistrer"
              avecLibelle
              libelle={enCours ? '…' : 'Déclarer'}
              type="submit"
              disabled={enCours}
            />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={demandeEq}
        onFermer={() => setDemandeEq(false)}
        titre="Demande d’équipement"
        sousTitre="Expression de besoin (EF-ACQ-01 / portail)"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setEnCours(true);
            void appeler('/api/v1/demandes-equipement', {
              entiteId,
              method: 'POST',
              corps: {
                libelle: libelleDemande.trim(),
                quantite: 1,
              },
            })
              .then(() => {
                setDemandeEq(false);
                setMessage('Demande d’équipement enregistrée.');
              })
              .catch((err: unknown) => {
                setMessage(err instanceof ErreurApi ? err.message : 'Demande refusée.');
              })
              .finally(() => setEnCours(false));
          }}
        >
          <label>
            Libellé du besoin
            <input value={libelleDemande} onChange={(e) => setLibelleDemande(e.target.value)} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="enregistrer"
              avecLibelle
              libelle={enCours ? '…' : 'Envoyer'}
              type="submit"
              disabled={enCours || !libelleDemande.trim()}
            />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={selection != null}
        onFermer={() => setSelection(null)}
        largeur={documentSel ? 'lg' : 'md'}
        titre="Signature portail"
        sousTitre={
          selection
            ? `${selection.typePiece ?? selection.pieceType} · ${selection.numero ?? selection.pieceId.slice(0, 8)}`
            : undefined
        }
      >
        {selection && (
          <div className="formulaire">
            <p className="etat">
              {selection.nombreBiens ?? '?'} bien(s) · date {selection.date ?? '—'} · empreinte{' '}
              <code>{(documentSel?.empreinte ?? selection.empreinteDocument).slice(0, 12)}…</code>
            </p>
            {documentSel && (
              <ApercuDocument html={documentSel.html} titre={documentSel.titre} hauteur={460} />
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                style={{ width: 'auto', flex: 'none' }}
                checked={verifie}
                onChange={(e) => setVerifie(e.target.checked)}
              />
              {selection.pieceType === 'PIECE_MOUVEMENT'
                ? 'J’ai lu le document ci-dessus et vérifié la présence et l’état des biens'
                : 'J’ai vérifié la présence et l’état des biens'}
            </label>
            <label>
              Motif de refus (si refus)
              <input
                value={motifRefus}
                onChange={(e) => setMotifRefus(e.target.value)}
                placeholder="Obligatoire en cas de refus"
                maxLength={500}
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle={enCours ? 'Signature…' : 'Signer'}
                disabled={enCours || !verifie}
                onClick={() => void signer('SIGNER')}
              />
              <BoutonIcone
                action="supprimer"
                avecLibelle
                libelle="Refuser"
                disabled={enCours}
                onClick={() => void signer('REFUSER')}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
