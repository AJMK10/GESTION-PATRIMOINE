import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi, type PageReprise, type Reprise, type TacheAsynchrone } from './api.js';
import { Modal } from './modal.js';

type Proprietes = {
  entiteId: string;
  peutExecuter: boolean;
  peutValiderTotaux: boolean;
};

/** Reprise patrimoniale (US-031). */
export function Reprises({ entiteId, peutExecuter, peutValiderTotaux }: Proprietes) {
  const [reprises, setReprises] = useState<Reprise[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modalDepot, setModalDepot] = useState(false);
  /** Travail en cours (lecture, vérification, import) : indicateur de chargement plein écran. */
  const [travail, setTravail] = useState<string | null>(null);

  /** Affiche l'indicateur pendant l'action, au moins 3 secondes pour qu'on le voie. */
  async function avecIndicateur(texte: string, action: () => Promise<void>) {
    setTravail(texte);
    const debut = Date.now();
    try {
      await action();
    } finally {
      const reste = 3000 - (Date.now() - debut);
      if (reste > 0) await new Promise((r) => setTimeout(r, reste));
      setTravail(null);
    }
  }
  const [dateReprise, setDateReprise] = useState(() => new Date().toISOString().slice(0, 10));
  const [fichier, setFichier] = useState<File | null>(null);
  const [notif, setNotif] = useState<{
    titre: string;
    detail: string;
    type: 'succes' | 'info';
  } | null>(null);
  const [selection, setSelection] = useState<Reprise | null>(null);
  const [rapport, setRapport] = useState<{
    lignesValides: number;
    rejets: { ligne: number; colonne?: string; message: string }[];
    informations?: { ligne: number; message: string }[];
  } | null>(null);

  const charger = useCallback(async () => {
    const page = await appeler<PageReprise>('/api/v1/reprises?taille=30', { entiteId });
    const liste = (page.donnees as Reprise[] | undefined) ?? [];
    setReprises(liste);
    setSelection((prev) => (prev ? (liste.find((r) => r.id === prev.id) ?? null) : null));
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useEffect(() => {
    if (!selection?.id) {
      setRapport(null);
      return;
    }
    void appeler<{
      lignesValides: number;
      rejets: { ligne: number; colonne?: string; message: string }[];
      informations?: { ligne: number; message: string }[];
    }>(`/api/v1/reprises/${selection.id}/rapport`, { entiteId })
      .then(setRapport)
      .catch(() => setRapport(null));
  }, [entiteId, selection?.id, selection?.statut]);

  useEffect(() => {
    const enAttente = reprises.some((r) => r.statut === 'DEPOSEE' && r.tacheAsynchroneId);
    if (!enAttente) return;
    const timer = window.setInterval(() => {
      void charger().catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [reprises, charger]);

  async function deposer() {
    if (!fichier) {
      setMessage('Choisissez votre fichier Excel ou CSV.');
      return;
    }
    setMessage(null);
    try {
      const corps = new FormData();
      corps.append('fichier', fichier);
      corps.append('dateReprise', dateReprise);
      const reponse = await fetch('/api/v1/reprises', {
        method: 'POST',
        headers: {
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: corps,
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json().catch(() => null)) as { detail?: string } | null;
        setMessage(probleme?.detail ?? `Dépôt refusé (${reponse.status}).`);
        return;
      }
      const tache = (await reponse.json()) as TacheAsynchrone;
      setFichier(null);
      setModalDepot(false);
      // Le contrôle des lignes suit tout seul : l'utilisateur voit tout de suite ce qui passe.
      const page = await appeler<PageReprise>('/api/v1/reprises?taille=30', { entiteId });
      const nouveau = ((page.donnees as Reprise[] | undefined) ?? []).find((r) => r.statut === 'DEPOSEE');
      if (nouveau) await controler(nouveau, true);
      const apres = await appeler<PageReprise>('/api/v1/reprises?taille=30', { entiteId });
      const lot = ((apres.donnees as Reprise[] | undefined) ?? []).find((r) => r.id === nouveau?.id);
      setNotif({
        titre: 'Fichier lu',
        detail: `${tache.message ?? 'Fichier déposé.'}${
          lot
            ? ` ${lot.lignesValides ?? 0} bien(s) prêt(s) à charger, ${lot.lignesRejetees ?? 0} ligne(s) à corriger.`
            : ''
        }`,
        type: 'succes',
      });
      await charger();
      if (lot) setSelection(lot);
    } catch {
      setMessage('Dépôt impossible.');
    }
  }

  async function controler(r: Reprise, silencieux = false) {
    setMessage(null);
    try {
      await appeler<TacheAsynchrone>(`/api/v1/reprises/${r.id}/controle-a-blanc`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
        cleIdempotence: crypto.randomUUID(),
      });
      if (silencieux) return;
      setNotif({
        titre: 'Contrôle à blanc lancé',
        detail: `Reprise ${r.numero ?? r.id.slice(0, 8)} — vérification des lignes en cours.`,
        type: 'info',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Contrôle refusé.');
    }
  }

  async function valider(r: Reprise) {
    setMessage(null);
    try {
      await appeler<Reprise>(`/api/v1/reprises/${r.id}/validation-totaux`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
      });
      setNotif({
        titre: 'Totaux validés',
        detail: `Reprise ${r.numero ?? r.id.slice(0, 8)} prête pour le chargement.`,
        type: 'succes',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Validation refusée.');
    }
  }

  async function chargerLot(r: Reprise) {
    setMessage(null);
    try {
      await appeler<TacheAsynchrone>(`/api/v1/reprises/${r.id}/chargement`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
        cleIdempotence: crypto.randomUUID(),
      });
      setNotif({
        titre: 'Chargement lancé',
        detail: `Import définitif de la reprise ${r.numero ?? r.id.slice(0, 8)}.`,
        type: 'succes',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement refusé.');
    }
  }

  /** Modèle à remplir, ouvert directement par Excel (CSV « ; » avec BOM). */
  function telechargerModele() {
    const lignes = [
      'Nom;Catégorie;Lieu;Date d’achat;Valeur (FCFA);Code',
      'Ordinateur portable HP;Matériel informatique;Bureau du directeur;15/06/2024;450000;INV-001',
      'Fauteuil de bureau;Mobilier;Salle de réunion;02/01/2023;85000;INV-002',
    ];
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(
      new Blob([`\uFEFF${lignes.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }),
    );
    lien.download = 'modele-import-biens.csv';
    lien.click();
    URL.revokeObjectURL(lien.href);
  }

  function badgeStatut(statut: string): string {
    switch (statut) {
      case 'CHARGEE':
      case 'TOTAUX_VALIDES':
        return 'badge-ok';
      case 'CONTROLEE':
      case 'DEPOSEE':
        return 'badge-warn';
      case 'REJETEE':
      case 'ERREUR':
        return 'badge-danger';
      default:
        return 'badge-info';
    }
  }

  function libelleStatut(statut: string): string {
    const map: Record<string, string> = {
      DEPOSEE: 'Déposée',
      CONTROLEE: 'Contrôlée',
      TOTAUX_VALIDES: 'Totaux validés',
      CHARGEE: 'Chargée',
      REJETEE: 'Rejetée',
      ERREUR: 'Erreur',
    };
    return map[statut] ?? statut;
  }

  return (
    <div className="contenu">
      {travail && (
        <div className="chargement-voile" role="status" aria-live="polite">
          <div className="chargement-boite">
            <span className="spinner spinner-grand" aria-hidden />
            <strong>{travail}</strong>
            <span>Ne fermez pas la page, cela peut prendre un moment pour un gros fichier.</span>
          </div>
        </div>
      )}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Importer mes biens</h1>
            <p>
              Chargez les biens que vous avez déjà dans un fichier Excel ou CSV. Les colonnes, les catégories
              et les lieux sont reconnus automatiquement.
            </p>
          </div>
          {peutExecuter && (
            <button type="button" className="bouton" onClick={() => setModalDepot(true)}>
              Nouveau dépôt
            </button>
          )}
        </div>
        <div className="ak-card-body">
          {message && <p className="alerte">{message}</p>}

          {reprises.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun import</strong>
              <span>
                Envoyez votre fichier Excel ou CSV, tel que vous l’avez : il est lu automatiquement.
              </span>
              {peutExecuter && (
                <button type="button" className="bouton" onClick={() => setModalDepot(true)}>
                  Nouveau dépôt
                </button>
              )}
            </div>
          ) : (
            <table className="tableau tableau-hover">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>N°</th>
                  <th>Statut</th>
                  <th>Lignes</th>
                  <th>Valides</th>
                  <th>Rejets</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reprises.map((r) => (
                  <tr
                    key={r.id}
                    style={{ cursor: 'pointer' }}
                    className={selection?.id === r.id ? 'selectionnee' : undefined}
                    onClick={() => setSelection(r)}
                  >
                    <td>{r.dateReprise}</td>
                    <td>{r.numero ?? '—'}</td>
                    <td>
                      <span className={`badge ${badgeStatut(r.statut)}`}>{libelleStatut(r.statut)}</span>
                    </td>
                    <td>{r.nombreLignes ?? 0}</td>
                    <td>{r.lignesValides ?? 0}</td>
                    <td>{r.lignesRejetees ?? 0}</td>
                    <td className="actions-ligne" onClick={(e) => e.stopPropagation()}>
                      {peutExecuter && (r.statut === 'DEPOSEE' || r.statut === 'CONTROLEE') && (
                        <button
                          type="button"
                          className="bouton bouton-info"
                          title="Relit les lignes avec les catégories et les lieux actuels"
                          onClick={() => void avecIndicateur('Vérification des lignes…', () => controler(r))}
                        >
                          {r.statut === 'DEPOSEE' ? 'Contrôler' : 'Recontrôler'}
                        </button>
                      )}
                      {peutValiderTotaux && r.statut === 'CONTROLEE' && (
                        <button
                          type="button"
                          className="bouton bouton-warning"
                          onClick={() => void avecIndicateur('Validation des totaux…', () => valider(r))}
                        >
                          Valider totaux
                        </button>
                      )}
                      {peutExecuter && r.statut === 'TOTAUX_VALIDES' && (
                        <button
                          type="button"
                          className="bouton bouton-succes"
                          onClick={() =>
                            void avecIndicateur('Import de vos biens en cours…', () => chargerLot(r))
                          }
                        >
                          Charger
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selection && (
            <div style={{ marginTop: '1.5rem' }}>
              <h2>
                Détail · {selection.numero ?? selection.id.slice(0, 8)}{' '}
                <span className={`badge ${badgeStatut(selection.statut)}`}>
                  {libelleStatut(selection.statut)}
                </span>
              </h2>
              <p className="etat">
                {selection.lignesValides ?? 0} valides · {selection.lignesRejetees ?? 0} rejets ·{' '}
                {selection.nombreLignes ?? 0} lignes · date {selection.dateReprise}
              </p>
              {rapport?.informations && rapport.informations.length > 0 && (
                <details className="import-decisions" open>
                  <summary>Décidé automatiquement, à vérifier ({rapport.informations.length})</summary>
                  <ul>
                    {rapport.informations.slice(0, 200).map((d, i) => (
                      <li key={`${d.ligne}-${i}`}>
                        Ligne {d.ligne} — {d.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {rapport && rapport.rejets.length > 0 ? (
                <div className="table-wrap">
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Ligne</th>
                        <th>Colonne</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rapport.rejets.slice(0, 50).map((r, i) => (
                        <tr key={`${r.ligne}-${i}`}>
                          <td>{r.ligne}</td>
                          <td>{r.colonne ?? '—'}</td>
                          <td>{r.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="etat">
                  {selection.statut === 'DEPOSEE'
                    ? 'Lancez le contrôle à blanc pour produire le rapport de rejets.'
                    : 'Aucun rejet listé pour ce lot.'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalDepot}
        onFermer={() => setModalDepot(false)}
        titre="Nouveau dépôt"
        sousTitre="Votre fichier Excel (.xlsx) ou CSV, tel quel"
      >
        <div className="formulaire">
          <div className="aide-import">
            <p>
              Il faut au moins une colonne avec le <strong>nom</strong> du bien (« Nom », « Désignation »…).
              Sont aussi reconnues : <strong>Catégorie</strong>, <strong>Lieu</strong>,{' '}
              <strong>Date d’achat</strong>, <strong>Valeur</strong> et <strong>Code</strong>.
            </p>
            <p>
              Une catégorie ou un lieu absent de SIGP est créé automatiquement. Une nouvelle catégorie reprend
              les comptes SYSCOHADA et la durée d’amortissement de la catégorie la plus proche (à confirmer
              par votre comptable). Sans catégorie, elle est déduite du nom du bien.
            </p>
            <p>
              Vos biens ont déjà un code (« N° inventaire », « Référence »…) ? SIGP le garde comme code du
              bien : vos étiquettes déjà posées restent valables. Sans code, SIGP en crée un.
            </p>
            <button type="button" className="bouton secondaire" onClick={telechargerModele}>
              Télécharger un modèle
            </button>
          </div>
          <label>
            Date de reprise
            <input
              type="date"
              value={dateReprise}
              onChange={(e) => setDateReprise(e.target.value)}
              required
            />
          </label>
          <label>
            Fichier Excel ou CSV
            <input
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
              required
            />
          </label>
          <button
            type="button"
            className="bouton"
            onClick={() => void avecIndicateur('Lecture et vérification de votre fichier…', deposer)}
            disabled={!fichier || !!travail}
          >
            Déposer
          </button>
        </div>
      </Modal>

      <Modal ouvert={notif != null} onFermer={() => setNotif(null)} titre={notif?.titre ?? ''}>
        {notif && (
          <div className="avancement-panel">
            <div className={notif.type === 'succes' ? 'notif-succes' : 'notif-info'}>
              <strong>{notif.titre}</strong>
              <span>{notif.detail}</span>
            </div>
            <button type="button" className="bouton" onClick={() => setNotif(null)}>
              Fermer
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
