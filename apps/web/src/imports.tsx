import { useEffect, useMemo, useState } from 'react';

import { appeler, ErreurApi, type Import, type PageImport, type RapportImport } from './api.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutExecuter: boolean;
}

type TypeImport = 'AGENTS' | 'STRUCTURES' | 'LOCALISATIONS' | 'FOURNISSEURS';

const TYPES: { code: TypeImport; libelle: string; colonnes: string; modele: string }[] = [
  {
    code: 'AGENTS',
    libelle: 'Agents',
    colonnes: 'matricule;nom;prenoms;codeStructure;fonction;email',
    modele:
      'matricule;nom;prenoms;codeStructure;fonction;email\n;DEMO;Agent;DPAT;Gestionnaire;demo@sigp.ci\n',
  },
  {
    code: 'STRUCTURES',
    libelle: 'Structures',
    colonnes: 'code;libelle;niveau;codeParent',
    modele: 'code;libelle;niveau;codeParent\nSRV-DEMO;Service démo;SERVICE;DPAT\n',
  },
  {
    code: 'LOCALISATIONS',
    libelle: 'Localisations',
    colonnes: 'code;libelle;niveau;codeParent;typeSite',
    modele: 'code;libelle;niveau;codeParent;typeSite\nLOC-DEMO;Local démo;LOCAL;ETG-01;\n',
  },
  {
    code: 'FOURNISSEURS',
    libelle: 'Fournisseurs',
    colonnes: 'code;raisonSociale;identifiantFiscal',
    modele: 'code;raisonSociale;identifiantFiscal\nFOUR-DEMO;Fournisseur démo;CI999999999\n',
  },
];

/** Assistant d'import de référentiels (US-019). */
export function Imports({ entiteId, peutExecuter }: Proprietes) {
  const [lots, setLots] = useState<Import[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [rapport, setRapport] = useState<RapportImport | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [fichier, setFichier] = useState<File | null>(null);
  const [mode, setMode] = useState<'A_BLANC' | 'DEFINITIF'>('A_BLANC');
  const [type, setType] = useState<TypeImport>('AGENTS');
  const [enCours, setEnCours] = useState(false);

  const meta = useMemo(() => TYPES.find((t) => t.code === type) ?? TYPES[0]!, [type]);

  function charger() {
    setMessage(null);
    void appeler<PageImport>('/api/v1/imports?taille=20', { entiteId })
      .then((page) => setLots((page.donnees ?? []) as Import[]))
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les imports.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId]);

  function voirRapport(lotId: string) {
    void appeler<RapportImport>(`/api/v1/imports/${lotId}/rapport`, { entiteId })
      .then(setRapport)
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof Error ? erreur.message : 'Rapport indisponible.');
      });
  }

  function telechargerModele() {
    const blob = new Blob([meta.modele], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `modele-import-${type.toLowerCase()}.csv`;
    lien.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Importer des listes</h1>
            <p>
              Chargez vos personnes, services, lieux ou fournisseurs depuis un fichier CSV, vérifié avant
              d’être enregistré.
            </p>
          </div>
          {peutExecuter && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvel import"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {lots.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun import</strong>
              <span>Envoyez un fichier CSV : il est d’abord vérifié, puis enregistré.</span>
              {peutExecuter && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvel import"
                  onClick={() => setModalOuvert(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Fichier</th>
                    <th>Mode</th>
                    <th>Statut</th>
                    <th>Lignes</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {lots.map((lot) => (
                    <tr key={lot.id}>
                      <td>
                        <code className="org-code">{lot.type}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{lot.nomFichier}</strong>
                      </td>
                      <td>{lot.mode}</td>
                      <td>
                        <span className="badge">{lot.statut}</span>
                      </td>
                      <td>
                        {lot.lignesValides ?? 0}/{lot.nombreLignes ?? 0} valides
                        {(lot.lignesRejetees ?? 0) > 0 ? ` · ${lot.lignesRejetees} rejets` : ''}
                      </td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions ${lot.nomFichier}`}>
                          <BoutonIcone
                            action="voir"
                            title="Voir le rapport"
                            onClick={() => voirRapport(lot.id)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rapport && (
            <div style={{ marginTop: '1.5rem' }}>
              <h2>Rapport</h2>
              <p className="etat">
                {rapport.lignesValides ?? 0} valides · {rapport.rejets.length} rejets
              </p>
              {rapport.rejets.length > 0 && (
                <div className="table-wrap">
                  <table className="tableau tableau-hover org-table">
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
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvel import"
        sousTitre="CSV référentiel — contrôle à blanc ou chargement définitif"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!fichier || enCours) return;
            setEnCours(true);
            setMessage(null);
            setRapport(null);
            const corps = new FormData();
            corps.append('fichier', fichier);
            corps.append('type', type);
            corps.append('mode', mode);
            void fetch('/api/v1/imports', {
              method: 'POST',
              headers: {
                'x-entite-id': entiteId,
                'idempotency-key': crypto.randomUUID(),
              },
              body: corps,
              credentials: 'include',
            })
              .then(async (reponse) => {
                if (!reponse.ok) {
                  const probleme = (await reponse.json()) as { detail?: string; title?: string };
                  throw new Error(probleme.detail ?? probleme.title ?? 'Import refusé.');
                }
                setMessage(mode === 'A_BLANC' ? 'Contrôle à blanc terminé.' : 'Chargement terminé.');
                setFichier(null);
                setModalOuvert(false);
                charger();
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Import refusé.');
              })
              .finally(() => setEnCours(false));
          }}
        >
          <label>
            Type de référentiel
            <select value={type} onChange={(e) => setType(e.target.value as TypeImport)}>
              {TYPES.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.libelle}
                </option>
              ))}
            </select>
          </label>
          <p className="etat">Colonnes : {meta.colonnes}</p>
          <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
            <BoutonIcone
              action="imprimer"
              avecLibelle
              libelle="Télécharger le modèle"
              onClick={telechargerModele}
            />
          </div>
          <label>
            Fichier
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
              required
            />
          </label>
          <label>
            Mode
            <select value={mode} onChange={(e) => setMode(e.target.value as 'A_BLANC' | 'DEFINITIF')}>
              <option value="A_BLANC">Contrôle à blanc</option>
              <option value="DEFINITIF">Chargement définitif</option>
            </select>
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle={enCours ? 'Traitement…' : 'Lancer'}
              type="submit"
              disabled={!fichier || enCours}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
