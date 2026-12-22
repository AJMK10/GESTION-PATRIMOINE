import { codeDepuisScan } from './lien-signalement.js';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Bien,
  type ModeleEtiquette,
  type PageBienResume,
  type ResultatLot,
} from './api.js';
import { EtiquetteVisuel } from './etiquette-visuel.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutImprimer: boolean;
  peutConfirmer: boolean;
}

interface BienLigne {
  id: string;
  codeBien: string;
  libelle: string;
  statut: string;
  statutEtiquetage?: string;
  typeEtiquette?: string;
  nature?: string;
}

function codeEtiquette(b: BienLigne): string {
  return b.codeBien;
}

function badgeEtiquetage(statut?: string): string {
  if (statut === 'CONFIRMEE' || statut === 'SANS_ETIQUETTE') return 'badge badge-ok';
  if (statut === 'IMPRIMEE') return 'badge badge-warn';
  return 'badge';
}

function estIncorporel(b: BienLigne): boolean {
  return b.typeEtiquette === 'AUCUNE';
}

function necessiteReimpression(biens: BienLigne[]): boolean {
  return biens.some((b) => b.statutEtiquetage === 'IMPRIMEE' || b.statutEtiquetage === 'CONFIRMEE');
}

/** Étiquetage des biens (US-023) — modèles, PDF, confirmation lot, réimpression. */
export function Etiquetage({ entiteId, peutImprimer, peutConfirmer }: Proprietes) {
  const [biens, setBiens] = useState<BienLigne[]>([]);
  const [modeles, setModeles] = useState<ModeleEtiquette[]>([]);
  const [modeleId, setModeleId] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [scan, setScan] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [feedbackScan, setFeedbackScan] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [modalScan, setModalScan] = useState(false);
  const [fileConfirm, setFileConfirm] = useState<string[]>([]);
  const [confirmesSession, setConfirmesSession] = useState(0);
  const [modalRfid, setModalRfid] = useState(false);
  const [modalApercu, setModalApercu] = useState<BienLigne | null>(null);
  const [modalReimp, setModalReimp] = useState<string[] | null>(null);
  const [motifReimp, setMotifReimp] = useState('');
  const [etiquetteRemplacee, setEtiquetteRemplacee] = useState(false);
  const [rfidBienId, setRfidBienId] = useState('');
  const [rfidTag, setRfidTag] = useState('');
  const [rfidVersion, setRfidVersion] = useState(1);
  const [filtre, setFiltre] = useState('');
  const scanRef = useRef<HTMLInputElement>(null);

  const biensFiltres = useMemo(() => {
    const q = filtre.trim().toLowerCase();
    if (!q) return biens;
    return biens.filter((b) => b.codeBien.toLowerCase().includes(q) || b.libelle.toLowerCase().includes(q));
  }, [biens, filtre]);

  const selectionBiens = useMemo(() => biens.filter((b) => selection.includes(b.id)), [biens, selection]);

  const fileBiens = useMemo(() => biens.filter((b) => fileConfirm.includes(b.id)), [biens, fileConfirm]);

  function charger() {
    setMessage(null);
    void Promise.all([
      appeler<PageBienResume>('/api/v1/biens?taille=100&statut=RECEPTIONNE', { entiteId }),
      appeler<PageBienResume>('/api/v1/biens?taille=100&statut=EN_STOCK', { entiteId }),
      appeler<PageBienResume>('/api/v1/biens?taille=100&statut=EN_SERVICE', { entiteId }),
      appeler<ModeleEtiquette[]>('/api/v1/parametres/modeles-etiquettes', { entiteId }),
    ])
      .then(([reception, stock, service, mods]) => {
        const map = new Map<string, BienLigne>();
        for (const page of [reception, stock, service]) {
          for (const b of (page.donnees ?? []) as BienLigne[]) {
            map.set(b.id, b);
          }
        }
        const liste = [...map.values()].sort((a, b) => a.codeBien.localeCompare(b.codeBien));
        setBiens(liste);
        const actifs = mods.filter((m) => m.statut === 'ACTIF' || !m.statut);
        setModeles(actifs);
        setModeleId((prev) => prev || actifs[0]?.id || '');
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les biens.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId]);

  useEffect(() => {
    if (modalScan) {
      const t = window.setTimeout(() => scanRef.current?.focus(), 50);
      return () => window.clearTimeout(t);
    }
  }, [modalScan, confirmesSession, fileConfirm.length]);

  function basculer(id: string) {
    setSelection((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function basculerTout() {
    if (selection.length === biensFiltres.length) {
      setSelection([]);
      return;
    }
    setSelection(biensFiltres.map((b) => b.id));
  }

  function lancerImpression(bienIds: string[]) {
    if (bienIds.length === 0) return;
    const cibles = biens.filter((b) => bienIds.includes(b.id));
    if (cibles.some(estIncorporel)) {
      setMessage('Un bien incorporel ne peut pas recevoir d’étiquette physique.');
      return;
    }
    if (necessiteReimpression(cibles)) {
      setMotifReimp('');
      setEtiquetteRemplacee(false);
      setModalReimp(bienIds);
      return;
    }
    void executerImpression(bienIds, 'PREMIERE_IMPRESSION');
  }

  async function executerImpression(
    bienIds: string[],
    motif: 'PREMIERE_IMPRESSION' | 'REIMPRESSION',
    opts?: { commentaire?: string; etiquetteRemplacee?: boolean },
    apres?: (crees: BienLigne[]) => void,
  ) {
    setMessage(null);
    setChargement(true);
    try {
      const reponse = await fetch('/api/v1/biens/etiquettes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          bienIds,
          motif,
          ...(modeleId ? { modeleEtiquetteId: modeleId } : {}),
          ...(opts?.commentaire ? { commentaire: opts.commentaire } : {}),
          ...(opts?.etiquetteRemplacee ? { etiquetteRemplacee: true } : {}),
        }),
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json()) as { detail?: string; title?: string };
        throw new Error(probleme.detail ?? probleme.title ?? 'Impression refusée.');
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `etiquettes-${bienIds.length}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      const crees = biens.filter((b) => bienIds.includes(b.id));
      setSelection([]);
      charger();
      setMessage(
        motif === 'REIMPRESSION'
          ? `${bienIds.length} étiquette(s) réimprimée(s).`
          : bienIds.length === 1
            ? `Étiquette créée pour ${crees[0]?.codeBien ?? 'le bien'}.`
            : `${bienIds.length} étiquettes créées et PDF téléchargé.`,
      );
      apres?.(crees);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof Error ? erreur.message : 'Impression refusée.');
    } finally {
      setChargement(false);
    }
  }

  function ouvrirConfirmationLot() {
    const base =
      selection.length > 0
        ? selectionBiens.filter(
            (b) =>
              !estIncorporel(b) &&
              b.statutEtiquetage !== 'CONFIRMEE' &&
              b.statutEtiquetage !== 'SANS_ETIQUETTE',
          )
        : biens.filter((b) => b.statutEtiquetage === 'IMPRIMEE' && !estIncorporel(b));
    const ids = base.map((b) => b.id);
    if (ids.length === 0) {
      setMessage('Aucun bien IMPRIMEE à confirmer. Sélectionnez des biens imprimés ou créez des étiquettes.');
      return;
    }
    setFileConfirm(ids);
    setConfirmesSession(0);
    setFeedbackScan(null);
    setScan('');
    setModalScan(true);
  }

  async function traiterScanLot(codeBrut: string) {
    // Nouvelle étiquette : le QR est un lien de signalement qui contient le code (paramètre c).
    const code = codeDepuisScan(codeBrut);
    if (!code || fileConfirm.length === 0) return;
    setFeedbackScan(null);
    let idCible = fileBiens.find(
      (b) =>
        b.codeBien.toLowerCase() === code.toLowerCase() ||
        codeEtiquette(b).toLowerCase() === code.toLowerCase(),
    )?.id;

    if (!idCible) {
      try {
        const trouve = await appeler<Bien>(`/api/v1/biens/par-etiquette/${encodeURIComponent(code)}`, {
          entiteId,
        });
        if (!fileConfirm.includes(trouve.id)) {
          setFeedbackScan(`Hors liste : ${trouve.codeBien}`);
          setScan('');
          return;
        }
        idCible = trouve.id;
      } catch {
        setFeedbackScan('ETIQUETTE_NE_CORRESPOND_PAS — code inconnu ou hors liste.');
        setScan('');
        return;
      }
    }

    try {
      const reponse = await fetch('/api/v1/biens/confirmations-etiquetage', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          confirmations: [
            {
              idLocal: crypto.randomUUID(),
              bienId: idCible,
              identifiantEtiquetteScanne: code,
            },
          ],
        }),
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json()) as { detail?: string; title?: string };
        throw new Error(probleme.detail ?? probleme.title ?? 'Confirmation refusée.');
      }
      const lot = (await reponse.json()) as ResultatLot;
      const r = lot.resultats[0];
      setScan('');
      if (r?.statut === 'ACCEPTE') {
        setFileConfirm((prev) => prev.filter((id) => id !== idCible));
        setConfirmesSession((n) => n + 1);
        setFeedbackScan(`ACCEPTE — confirmé`);
        charger();
      } else if (r?.statut === 'DEJA_TRAITE') {
        setFileConfirm((prev) => prev.filter((id) => id !== idCible));
        setFeedbackScan('DEJA_TRAITE — déjà confirmé');
        charger();
      } else {
        setFeedbackScan(`${r?.code ?? 'REJETE'} — ${r?.message ?? 'rejet'}`);
      }
    } catch (erreur: unknown) {
      setFeedbackScan(erreur instanceof Error ? erreur.message : 'Scan refusé.');
      setScan('');
    }
  }

  async function confirmerIncorporel(b: BienLigne) {
    setMessage(null);
    setChargement(true);
    try {
      await appeler(`/api/v1/biens/${b.id}/confirmation-etiquetage`, {
        entiteId,
        method: 'POST',
        cleIdempotence: crypto.randomUUID(),
        corps: { sansEtiquettePhysique: true, identifiantEtiquetteScanne: '' },
      });
      setMessage(`Immatriculation confirmée (sans étiquette) : ${b.codeBien}`);
      charger();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Confirmation refusée.');
    } finally {
      setChargement(false);
    }
  }

  const attendus = fileConfirm.length + confirmesSession;

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Étiquettes</h1>
            <p>Imprimez les étiquettes, collez-les, puis confirmez leur pose en les scannant.</p>
          </div>
          <div className="actions-groupe">
            {peutImprimer && (
              <BoutonIcone
                action="imprimer"
                avecLibelle
                libelle={chargement ? 'Création…' : `Créer / Imprimer (${selection.length})`}
                disabled={selection.length === 0 || chargement}
                onClick={() => lancerImpression(selection)}
              />
            )}
            {peutConfirmer && (
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle="Confirmer par scan"
                onClick={ouvrirConfirmationLot}
              />
            )}
            {peutImprimer && (
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle="Associer RFID/NFC"
                onClick={() => {
                  setRfidBienId(selection[0] ?? '');
                  setRfidTag('');
                  setRfidVersion(1);
                  setModalRfid(true);
                }}
              />
            )}
          </div>
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="etiquetage-outils">
            <label className="etiquetage-filtre">
              Filtrer
              <input
                value={filtre}
                onChange={(e) => setFiltre(e.target.value)}
                placeholder="Code ou libellé…"
              />
            </label>
            {peutImprimer && (
              <label className="etiquetage-filtre">
                Modèle d’étiquette
                <select value={modeleId} onChange={(e) => setModeleId(e.target.value)}>
                  {modeles.length === 0 ? <option value="">Aucun modèle</option> : null}
                  {modeles.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.libelle} ({m.largeurMm}×{m.hauteurMm} mm · {m.symbologie})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="aide" style={{ margin: 0 }}>
              {biensFiltres.length} bien(s) · cochez puis imprimez, ou confirmez la file des étiquettes
              imprimées.
            </p>
          </div>

          {biensFiltres.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun bien à étiqueter</strong>
              <span>Les biens réceptionnés, en stock ou en service apparaîtront ici.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table etiquetage-table">
                <thead>
                  <tr>
                    {peutImprimer ? (
                      <th>
                        <input
                          type="checkbox"
                          checked={selection.length > 0 && selection.length === biensFiltres.length}
                          onChange={basculerTout}
                          aria-label="Tout sélectionner"
                        />
                      </th>
                    ) : null}
                    <th>Code / étiquette</th>
                    <th>QR</th>
                    <th>Code-barres</th>
                    <th>Libellé</th>
                    <th>Statut</th>
                    <th>Étiquetage</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {biensFiltres.map((b) => {
                    const code = codeEtiquette(b);
                    return (
                      <tr key={b.id}>
                        {peutImprimer ? (
                          <td>
                            <input
                              type="checkbox"
                              checked={selection.includes(b.id)}
                              onChange={() => basculer(b.id)}
                              aria-label={`Sélectionner ${b.codeBien}`}
                              disabled={estIncorporel(b)}
                            />
                          </td>
                        ) : null}
                        <td>
                          <code>{code}</code>
                        </td>
                        <td className="etiquette-cell">
                          {estIncorporel(b) ? (
                            <span className="etat">—</span>
                          ) : (
                            <EtiquetteVisuel code={code} mode="qr" taille="compact" />
                          )}
                        </td>
                        <td className="etiquette-cell">
                          {estIncorporel(b) ? (
                            <span className="etat">—</span>
                          ) : (
                            <EtiquetteVisuel code={code} mode="code128" taille="compact" />
                          )}
                        </td>
                        <td>
                          <strong className="org-libelle">{b.libelle}</strong>
                        </td>
                        <td>
                          <span className="badge">{b.statut}</span>
                        </td>
                        <td>
                          <span className={badgeEtiquetage(b.statutEtiquetage)}>
                            {b.statutEtiquetage ?? 'NON_IMPRIMEE'}
                          </span>
                        </td>
                        <td className="col-actions">
                          <div className="org-actions">
                            {!estIncorporel(b) && (
                              <BoutonIcone
                                action="voir"
                                title="Aperçu QR / code-barres"
                                onClick={() => setModalApercu(b)}
                              />
                            )}
                            {peutImprimer && !estIncorporel(b) && (
                              <BoutonIcone
                                action="imprimer"
                                title="Créer / réimprimer l’étiquette (PDF)"
                                disabled={chargement}
                                onClick={() => lancerImpression([b.id])}
                              />
                            )}
                            {peutConfirmer &&
                              estIncorporel(b) &&
                              b.statutEtiquetage !== 'SANS_ETIQUETTE' &&
                              b.statutEtiquetage !== 'CONFIRMEE' && (
                                <BoutonIcone
                                  action="valider"
                                  title="Confirmer l’immatriculation (sans étiquette)"
                                  disabled={chargement}
                                  onClick={() => void confirmerIncorporel(b)}
                                />
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalApercu != null}
        onFermer={() => setModalApercu(null)}
        titre="Aperçu de l’étiquette"
        sousTitre={modalApercu ? `${modalApercu.codeBien} — ${modalApercu.libelle}` : undefined}
      >
        {modalApercu && (
          <div className="etiquette-apercu">
            <EtiquetteVisuel code={codeEtiquette(modalApercu)} taille="grand" mode="les-deux" />
            <p className="aide">
              Contenu encodé : <code>{codeEtiquette(modalApercu)}</code>
            </p>
            {peutImprimer && (
              <BoutonIcone
                action="imprimer"
                avecLibelle
                libelle="Créer / télécharger le PDF"
                disabled={chargement}
                onClick={() => {
                  const cible = modalApercu;
                  lancerImpression([cible.id]);
                }}
              />
            )}
          </div>
        )}
      </Modal>

      <Modal
        ouvert={modalReimp != null}
        onFermer={() => setModalReimp(null)}
        titre="Réimpression d’étiquette"
        sousTitre="Le motif est obligatoire"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!modalReimp || !motifReimp.trim()) return;
            const ids = modalReimp;
            setModalReimp(null);
            void executerImpression(ids, 'REIMPRESSION', {
              commentaire: motifReimp.trim(),
              etiquetteRemplacee,
            });
          }}
        >
          <label>
            Motif de réimpression
            <input
              value={motifReimp}
              onChange={(e) => setMotifReimp(e.target.value)}
              maxLength={500}
              required
              autoFocus
            />
          </label>
          <label className="case-a-cocher">
            <input
              type="checkbox"
              checked={etiquetteRemplacee}
              onChange={(e) => setEtiquetteRemplacee(e.target.checked)}
            />
            Étiquette remplacée (nouvelle confirmation requise)
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="imprimer"
              avecLibelle
              libelle="Réimprimer"
              type="submit"
              disabled={chargement}
            />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={modalScan}
        onFermer={() => {
          setModalScan(false);
          charger();
        }}
        titre="Confirmation par scan (lot)"
        sousTitre={`${confirmesSession} / ${attendus || confirmesSession} confirmé(s) · ${fileConfirm.length} restant(s)`}
        largeur="lg"
      >
        <div className="formulaire">
          {feedbackScan && <AlerteFlash message={feedbackScan} />}
          <label>
            Code scanné
            <input
              ref={scanRef}
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void traiterScanLot(scan);
                }
              }}
              autoFocus
              placeholder="Scannez ou saisissez puis Entrée"
            />
          </label>
          <div className="org-actions">
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Confirmer ce code"
              disabled={!scan.trim() || fileConfirm.length === 0}
              onClick={() => void traiterScanLot(scan)}
            />
          </div>
          {fileConfirm.length === 0 ? (
            <p className="etat">File vide — tous les biens de la session sont traités.</p>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 240, overflow: 'auto' }}>
              <table className="tableau">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Libellé</th>
                    <th>Étiquetage</th>
                  </tr>
                </thead>
                <tbody>
                  {fileBiens.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <code>{b.codeBien}</code>
                      </td>
                      <td>{b.libelle}</td>
                      <td>
                        <span className={badgeEtiquetage(b.statutEtiquetage)}>
                          {b.statutEtiquetage ?? '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        ouvert={modalRfid}
        onFermer={() => setModalRfid(false)}
        titre="Association RFID / NFC"
        sousTitre="Lie un tag physique au bien (Q-14)"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!rfidBienId || !rfidTag.trim()) return;
            setMessage(null);
            void appeler(`/api/v1/biens/${rfidBienId}/rfid`, {
              method: 'POST',
              entiteId,
              ifMatch: `"${rfidVersion}"`,
              corps: { identifiantRfid: rfidTag.trim(), support: 'RFID' },
            })
              .then(() => {
                setModalRfid(false);
                setMessage('RFID associé.');
                charger();
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof ErreurApi ? erreur.message : 'Association RFID refusée.');
              });
          }}
        >
          <label>
            Bien (UUID)
            <input value={rfidBienId} onChange={(e) => setRfidBienId(e.target.value)} required />
          </label>
          <label>
            Version (If-Match)
            <input
              type="number"
              value={rfidVersion}
              onChange={(e) => setRfidVersion(Number(e.target.value) || 1)}
              required
            />
          </label>
          <label>
            Identifiant RFID / NFC
            <input value={rfidTag} onChange={(e) => setRfidTag(e.target.value)} autoFocus required />
          </label>
          <BoutonIcone action="valider" avecLibelle libelle="Associer" type="submit" />
        </form>
      </Modal>
    </div>
  );
}
