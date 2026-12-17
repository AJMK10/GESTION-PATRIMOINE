import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Ecriture,
  type Exercice,
  type LotExport,
  type PageEcriture,
  type PageExercice,
  type PageLotExport,
  type PagePeriode,
  type Periode,
  type TacheAsynchrone,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutGenerer: boolean;
  peutTransmettre?: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/** Écritures et lots d’export ERP (US-057) — après Dotations validées. */
export function Ecritures({
  entiteId,
  peutGenerer,
  peutTransmettre = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [ecritures, setEcritures] = useState<Ecriture[]>([]);
  const [lots, setLots] = useState<LotExport[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [periodeId, setPeriodeId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [debut, setDebut] = useState(filtresInitiaux?.debut ?? '');
  const [fin, setFin] = useState(filtresInitiaux?.fin ?? '');
  const [enCours, setEnCours] = useState(false);
  const [lotCibleId, setLotCibleId] = useState<string | null>(filtresInitiaux?.lotId ?? null);
  /** Longueur des comptes paramétrée dans le dossier Sage (vide = comptes tels quels). */
  const [longueurCompte, setLongueurCompte] = useState('');

  const charger = useCallback(async () => {
    const [pageE, pageL] = await Promise.all([
      appeler<PageEcriture>('/api/v1/ecritures?taille=50', { entiteId }),
      appeler<PageLotExport>('/api/v1/lots-export?taille=20', { entiteId }),
    ]);
    setEcritures((pageE.donnees as Ecriture[] | undefined) ?? []);
    setLots((pageL.donnees as LotExport[] | undefined) ?? []);
  }, [entiteId]);

  const chargerPeriodes = useCallback(async () => {
    const pageEx = await appeler<PageExercice>('/api/v1/exercices?taille=20', { entiteId });
    const exercices = (pageEx.donnees as Exercice[] | undefined) ?? [];
    const ouvert = exercices.find((e) => e.statut === 'OUVERT') ?? exercices[0];
    if (!ouvert) {
      setPeriodes([]);
      return;
    }
    const pageP = await appeler<PagePeriode>(`/api/v1/exercices/${ouvert.id}/periodes`, { entiteId });
    const liste = (pageP.donnees as Periode[] | undefined) ?? [];
    setPeriodes(liste);
    const ouverte = liste.find((p) => p.statut === 'OUVERTE') ?? liste[liste.length - 1];
    if (!filtresInitiaux?.debut && !filtresInitiaux?.fin && ouverte) {
      setPeriodeId((prev) => prev || ouverte.id);
      setDebut((prev) => prev || ouverte.dateDebut);
      setFin((prev) => prev || ouverte.dateFin);
    } else if (ouvert) {
      setDebut((prev) => prev || ouvert.dateDebut);
      setFin((prev) => prev || ouvert.dateFin);
    }
  }, [entiteId, filtresInitiaux?.debut, filtresInitiaux?.fin]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void chargerPeriodes().catch(() => undefined);
  }, [charger, chargerPeriodes]);

  useEffect(() => {
    if (filtresInitiaux?.debut) setDebut(filtresInitiaux.debut);
    if (filtresInitiaux?.fin) setFin(filtresInitiaux.fin);
    if (filtresInitiaux?.lotId) setLotCibleId(filtresInitiaux.lotId);
  }, [filtresInitiaux?.debut, filtresInitiaux?.fin, filtresInitiaux?.lotId]);

  useEffect(() => {
    if (!lotCibleId || lots.length === 0) return;
    document.getElementById(`lot-export-${lotCibleId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [lotCibleId, lots]);

  useActualisation(charger);

  async function genererLot() {
    setMessage(null);
    setEnCours(true);
    try {
      let tache = await appeler<TacheAsynchrone>('/api/v1/lots-export', {
        entiteId,
        method: 'POST',
        corps: { dateDebut: debut, dateFin: fin, format: 'CSV_NORME' },
      });
      setMessage(`Génération lancée (tâche ${tache.statut}). Actualisation…`);
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 700));
        try {
          tache = await appeler<TacheAsynchrone>(`/api/v1/taches-asynchrones/${tache.id}`, {
            entiteId,
          });
        } catch {
          /* ignore poll errors */
        }
        await charger();
        if (tache.statut === 'TERMINEE' || tache.statut === 'ECHOUEE') break;
      }
      const pageL = await appeler<PageLotExport>('/api/v1/lots-export?taille=5', { entiteId });
      const derniers = (pageL.donnees as LotExport[] | undefined) ?? [];
      if (derniers[0]) setLotCibleId(derniers[0].id);
      setMessage(
        tache.statut === 'ECHOUEE'
          ? 'Génération échouée — voir les tâches asynchrones.'
          : 'Lot généré — téléchargez le CSV puis transmettez à l’ERP (DAF).',
      );
      await charger();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Génération refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function telecharger(lotId: string, numero: string, format: 'CSV' | 'FEC' = 'CSV') {
    const params = new URLSearchParams({ format });
    if (format === 'FEC') {
      // ANSI : encodage recommandé pour le modèle d'import FEC de Sage 100.
      params.set('encodage', 'ANSI');
      if (longueurCompte.trim()) params.set('longueurCompte', longueurCompte.trim());
    }
    const reponse = await fetch(`/api/v1/lots-export/${lotId}/fichier?${params}`, {
      headers: { 'x-entite-id': entiteId },
    });
    if (!reponse.ok) {
      let detail = '';
      try {
        const probleme = (await reponse.json()) as { detail?: string };
        detail = probleme.detail ? ` — ${probleme.detail}` : '';
      } catch {
        // corps non JSON : on garde le code HTTP seul
      }
      setMessage(`Téléchargement impossible (${reponse.status})${detail}.`);
      return;
    }
    const nomServeur = /filename="([^"]+)"/.exec(reponse.headers.get('content-disposition') ?? '')?.[1];
    const nom = nomServeur ?? `${numero}.${format === 'FEC' ? 'txt' : 'csv'}`;
    const blob = await reponse.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Fichier ${nom} téléchargé.`);
  }

  async function transmettre(lot: LotExport) {
    setMessage(null);
    try {
      const apres = await appeler<LotExport>(`/api/v1/lots-export/${lot.id}/transmission`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${lot.version ?? 0}"`,
        corps: { canal: 'TELECHARGEMENT_ERP' },
      });
      setMessage(
        `Lot ${apres.numero} transmis (statut ${apres.statut}). Suite : Exercices → clôturer la période.`,
      );
      await charger();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Transmission refusée.');
    }
  }

  const lotPret = lots.find((l) => l.statut === 'GENERE');

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Écritures comptables</h1>
            <p>
              Lots d’écritures à transmettre à votre logiciel comptable, après validation des amortissements
              de l’exercice ouvert.
            </p>
          </div>
          <div className="actions-groupe">
            <BoutonIcone
              action="voir"
              avecLibelle
              libelle="Actualiser"
              onClick={() =>
                void charger().catch((e: unknown) => {
                  setMessage(e instanceof ErreurApi ? e.message : 'Actualisation impossible.');
                })
              }
            />
            {peutGenerer && (
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle={enCours ? 'Génération…' : 'Générer un lot CSV'}
                onClick={() => void genererLot()}
                disabled={!debut || !fin}
              />
            )}
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Parcours :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dotations')}
              >
                Amortissements
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('rapports', { code: 'E02' })}
              >
                États E02/E04
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('exercices')}
              >
                Exercices / clôture
              </button>
              {lotPret && peutTransmettre && <> — lot {lotPret.numero} prêt à transmettre.</>}
            </p>
          )}

          {peutGenerer && (
            <div className="toolbar-inline" style={{ marginBottom: '1rem' }}>
              {periodes.length > 0 && (
                <label>
                  Période (exercice ouvert)
                  <select
                    value={periodeId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPeriodeId(id);
                      const p = periodes.find((x) => x.id === id);
                      if (p) {
                        setDebut(p.dateDebut);
                        setFin(p.dateFin);
                      }
                    }}
                  >
                    {periodes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.libelle} ({p.statut})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Du
                <input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
              </label>
              <label>
                Au
                <input type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
              </label>
            </div>
          )}

          <h2>Lots d’export</h2>
          {lots.length > 0 && peutGenerer && (
            <div className="toolbar-inline" style={{ marginBottom: '0.75rem' }}>
              <label>
                Longueur des comptes (FEC / Sage)
                <input
                  type="number"
                  min={4}
                  max={20}
                  placeholder="ex. 8"
                  value={longueurCompte}
                  onChange={(e) => setLongueurCompte(e.target.value)}
                  style={{ width: '6rem' }}
                />
              </label>
              <span className="etat">
                Le FEC s’importe dans Sage 100 via son modèle d’import FEC ; la longueur doit être celle du
                dossier Sage.
              </span>
            </div>
          )}
          {lots.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun lot</strong>
              <span>
                {ecritures.length === 0
                  ? 'Aucune écriture VALIDEE à exporter — validez d’abord un calcul d’amortissements définitif.'
                  : 'Générez le lot CSV sur la période de l’exercice ouvert, puis transmission ERP.'}
              </span>
              {ecritures.length === 0 && onNaviguer ? (
                <BoutonIcone
                  action="ouvrir"
                  avecLibelle
                  libelle="Aller aux amortissements"
                  onClick={() => onNaviguer('dotations')}
                />
              ) : (
                peutGenerer && (
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Générer un lot CSV"
                    onClick={() => void genererLot()}
                    disabled={!debut || !fin}
                  />
                )
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Période</th>
                    <th>Écritures</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {lots.map((l) => (
                    <tr
                      key={l.id}
                      id={`lot-export-${l.id}`}
                      className={l.id === lotCibleId || l.statut === 'GENERE' ? 'ligne-active' : undefined}
                    >
                      <td>
                        <code className="org-code">{l.numero}</code>
                      </td>
                      <td>
                        {l.dateDebut} → {l.dateFin}
                      </td>
                      <td>{l.nombreEcritures}</td>
                      <td>
                        <span className="badge">{l.statut}</span>
                      </td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions lot ${l.numero}`}>
                          {peutGenerer && (
                            <>
                              <BoutonIcone
                                action="imprimer"
                                title="Télécharger CSV"
                                onClick={() => void telecharger(l.id, l.numero)}
                              />
                              <BoutonIcone
                                action="imprimer"
                                avecLibelle
                                libelle="FEC"
                                title="Télécharger au format FEC (Sage 100, autres logiciels)"
                                onClick={() => void telecharger(l.id, l.numero, 'FEC')}
                              />
                            </>
                          )}
                          {peutTransmettre && l.statut === 'GENERE' && (
                            <BoutonIcone
                              action="ouvrir"
                              title="Transmettre à l’ERP"
                              avecLibelle
                              libelle="Transmettre"
                              onClick={() => void transmettre(l)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 style={{ marginTop: '1.5rem' }}>Écritures récentes</h2>
          {ecritures.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune écriture</strong>
              <span>
                Les écritures naissent des événements (Dotation validée, IEC, mouvement). Pas de saisie
                manuelle.
              </span>
              {onNaviguer && (
                <BoutonIcone
                  action="ouvrir"
                  avecLibelle
                  libelle="Calculer les amortissements"
                  onClick={() => onNaviguer('dotations')}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Date</th>
                    <th>Événement</th>
                    <th>Journal</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {ecritures.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <code className="org-code">{e.numero}</code>
                      </td>
                      <td>{e.dateComptable}</td>
                      <td>{e.evenement}</td>
                      <td>{e.journal}</td>
                      <td>
                        <span className="badge">{e.statut}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
