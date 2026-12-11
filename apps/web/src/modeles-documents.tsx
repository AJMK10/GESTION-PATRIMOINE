import { useCallback, useEffect, useRef, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { ApercuDocument } from './document-imprimable.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { useActualisation } from './use-actualisation.js';

type TypeResume = {
  code: string;
  libelle: string;
  enVigueur: { id: string; numeroVersion: number; valideLe: string | null } | null;
  brouillon: { id: string; numeroVersion: number; initieParNom: string | null } | null;
};

type Modele = {
  id: string;
  code: string;
  libelle: string;
  numeroVersion: number;
  statut: 'BROUILLON' | 'VALIDE' | 'REMPLACE';
  gabarit: string;
  initieParNom: string | null;
  valideParNom: string | null;
  valideLe: string | null;
  creeLe: string;
  version: number;
};

type Catalogue = {
  types: { code: string; libelle: string; gabaritStandard: string }[];
  variables: { chemin: string; description: string }[];
};

const STATUTS: Record<Modele['statut'], { libelle: string; ton: string }> = {
  BROUILLON: { libelle: 'Brouillon à valider', ton: 'attente' },
  VALIDE: { libelle: 'En vigueur', ton: 'succes' },
  REMPLACE: { libelle: 'Remplacé', ton: 'neutre' },
};

function Statut({ statut }: { statut: Modele['statut'] }) {
  const s = STATUTS[statut];
  return <span className={`badge-attribution badge-attribution-${s.ton}`}>{s.libelle}</span>;
}

function date(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString('fr-FR') : '—';
}

type Proprietes = { entiteId: string; peutGerer: boolean; peutValider: boolean };

/**
 * Modèles de documents (WKF-04) : l'administrateur fonctionnel adapte le gabarit des PV et
 * bordereaux ; un autre utilisateur habilité valide la version, qui s'applique aux documents produits.
 */
export function ModelesDocuments({ entiteId, peutGerer, peutValider }: Proprietes) {
  const [types, setTypes] = useState<TypeResume[]>([]);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [edition, setEdition] = useState<Modele | null>(null);
  const [gabarit, setGabarit] = useState('');
  const [libelle, setLibelle] = useState('');
  const [apercu, setApercu] = useState<string | null>(null);
  const [historique, setHistorique] = useState<{ code: string; versions: Modele[] } | null>(null);
  const [enCours, setEnCours] = useState(false);
  const zone = useRef<HTMLTextAreaElement>(null);

  const charger = useCallback(async () => {
    try {
      setTypes(await appeler<TypeResume[]>('/api/v1/modeles-documents', { entiteId }));
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
    void appeler<Catalogue>('/api/v1/modeles-documents/catalogue', { entiteId })
      .then(setCatalogue)
      .catch(() => undefined);
  }, [charger, entiteId]);
  useActualisation(charger, 30_000);

  async function executer<T>(action: () => Promise<T>, succes: string): Promise<T | null> {
    setEnCours(true);
    setMessage(null);
    try {
      const r = await action();
      setMessage(succes);
      await charger();
      return r;
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action refusée.');
      return null;
    } finally {
      setEnCours(false);
    }
  }

  function ouvrirEdition(m: Modele) {
    setEdition(m);
    setGabarit(m.gabarit);
    setLibelle(m.libelle);
    setApercu(null);
  }

  async function ouvrir(id: string) {
    try {
      ouvrirEdition(await appeler<Modele>(`/api/v1/modeles-documents/${id}`, { entiteId }));
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Modèle introuvable.');
    }
  }

  async function creerBrouillon(code: string) {
    const m = await executer(
      () => appeler<Modele>('/api/v1/modeles-documents', { entiteId, method: 'POST', corps: { code } }),
      'Brouillon créé à partir du modèle en vigueur.',
    );
    if (m) ouvrirEdition(m);
  }

  async function voirApercu() {
    if (!edition) return;
    try {
      const r = await appeler<{ html: string }>('/api/v1/modeles-documents/apercu', {
        entiteId,
        method: 'POST',
        corps: { code: edition.code, gabarit },
      });
      setApercu(r.html);
      setMessage(null);
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Aperçu impossible.');
    }
  }

  async function enregistrer() {
    if (!edition) return;
    const m = await executer(
      () =>
        appeler<Modele>(`/api/v1/modeles-documents/${edition.id}`, {
          entiteId,
          method: 'PUT',
          ifMatch: `"${edition.version}"`,
          corps: { libelle, gabarit },
        }),
      'Brouillon enregistré.',
    );
    if (m) ouvrirEdition(m);
  }

  async function abandonner() {
    if (!edition) return;
    const ok = await executer(
      () =>
        appeler(`/api/v1/modeles-documents/${edition.id}`, {
          entiteId,
          method: 'DELETE',
          ifMatch: `"${edition.version}"`,
        }),
      'Brouillon abandonné.',
    );
    if (ok !== null) setEdition(null);
  }

  async function valider() {
    if (!edition) return;
    const m = await executer(
      () =>
        appeler<Modele>(`/api/v1/modeles-documents/${edition.id}/validation`, {
          entiteId,
          method: 'POST',
          ifMatch: `"${edition.version}"`,
          corps: {},
        }),
      'Version validée : elle s’applique désormais aux documents produits.',
    );
    if (m) setEdition(null);
  }

  async function voirHistorique(code: string) {
    try {
      const versions = await appeler<Modele[]>(`/api/v1/modeles-documents/types/${code}/versions`, {
        entiteId,
      });
      setHistorique({ code, versions });
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Historique indisponible.');
    }
  }

  function inserer(chemin: string) {
    const t = zone.current;
    const balise = `{{${chemin}}}`;
    if (!t) {
      setGabarit((g) => g + balise);
      return;
    }
    const debut = t.selectionStart;
    const fin = t.selectionEnd;
    const suivant = gabarit.slice(0, debut) + balise + gabarit.slice(fin);
    setGabarit(suivant);
    requestAnimationFrame(() => {
      t.focus();
      t.setSelectionRange(debut + balise.length, debut + balise.length);
    });
  }

  function reinitialiser() {
    const standard = catalogue?.types.find((t) => t.code === edition?.code)?.gabaritStandard;
    if (standard) setGabarit(standard);
  }

  const modifiable = edition?.statut === 'BROUILLON' && peutGerer;

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Modèles de documents</h1>
            <p>
              Gabarits des procès-verbaux et bordereaux produits par SIGP. Une nouvelle version est préparée
              en brouillon puis validée par un autre responsable ; tant qu’aucune version n’est validée, le
              modèle standard s’applique.
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <div className="table-wrap">
            <table className="tableau tableau-hover org-table" aria-label="Modèles de documents">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Modèle appliqué</th>
                  <th>Version en préparation</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {types.map((t) => (
                  <tr key={t.code}>
                    <td>
                      <strong>{t.libelle}</strong>
                      <br />
                      <code>{t.code}</code>
                    </td>
                    <td>
                      {t.enVigueur ? (
                        <>
                          Version {t.enVigueur.numeroVersion}{' '}
                          <span className="muted">(validée le {date(t.enVigueur.valideLe)})</span>
                        </>
                      ) : (
                        <span className="muted">Modèle standard SIGP</span>
                      )}
                    </td>
                    <td>
                      {t.brouillon ? (
                        <>
                          <span className="badge-attribution badge-attribution-attente">
                            Brouillon v{t.brouillon.numeroVersion}
                          </span>{' '}
                          {t.brouillon.initieParNom && (
                            <span className="muted">par {t.brouillon.initieParNom}</span>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="col-actions">
                      {t.brouillon ? (
                        <BoutonIcone
                          action={peutGerer ? 'modifier' : 'valider'}
                          libelle={peutGerer ? 'Modifier le brouillon' : 'Examiner et valider'}
                          onClick={() => void ouvrir(t.brouillon!.id)}
                        />
                      ) : (
                        peutGerer && (
                          <BoutonIcone
                            action="creer"
                            libelle="Préparer une nouvelle version"
                            disabled={enCours}
                            onClick={() => void creerBrouillon(t.code)}
                          />
                        )
                      )}
                      <BoutonIcone
                        action="voir"
                        libelle="Historique des versions"
                        onClick={() => void voirHistorique(t.code)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Modal
        ouvert={edition != null}
        onFermer={() => setEdition(null)}
        titre={edition ? `${edition.libelle} — version ${edition.numeroVersion}` : ''}
        sousTitre={
          edition
            ? `${STATUTS[edition.statut].libelle}${edition.initieParNom ? ` · préparé par ${edition.initieParNom}` : ''}`
            : undefined
        }
        largeur="lg"
      >
        {edition && (
          <div className="modele-editeur">
            <div className="modele-editeur-saisie">
              <label>
                Libellé
                <input value={libelle} onChange={(e) => setLibelle(e.target.value)} disabled={!modifiable} />
              </label>
              <label>
                Gabarit (HTML et variables {'{{…}}'})
                <textarea
                  ref={zone}
                  value={gabarit}
                  onChange={(e) => setGabarit(e.target.value)}
                  readOnly={!modifiable}
                  spellCheck={false}
                  rows={18}
                  style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.8rem' }}
                />
              </label>
              <div className="attribution-actions">
                <BoutonIcone action="voir" avecLibelle libelle="Aperçu" onClick={() => void voirApercu()} />
                {modifiable && (
                  <>
                    <BoutonIcone
                      action="enregistrer"
                      avecLibelle
                      libelle="Enregistrer"
                      disabled={enCours}
                      onClick={() => void enregistrer()}
                    />
                    <button type="button" className="bouton-secondaire" onClick={reinitialiser}>
                      Repartir du standard
                    </button>
                    <BoutonIcone
                      action="supprimer"
                      avecLibelle
                      libelle="Abandonner"
                      disabled={enCours}
                      onClick={() => void abandonner()}
                    />
                  </>
                )}
                {edition.statut === 'BROUILLON' && peutValider && (
                  <BoutonIcone
                    action="valider"
                    avecLibelle
                    libelle="Valider cette version"
                    disabled={enCours}
                    onClick={() => void valider()}
                  />
                )}
              </div>
            </div>
            {modifiable && catalogue && (
              <aside className="modele-editeur-variables" aria-label="Variables disponibles">
                <h3>Variables</h3>
                <p className="muted">
                  Cliquez pour insérer. Sections : {'{{#biens}}…{{/biens}}'} répète par bien,{' '}
                  {'{{^x}}…{{/x}}'} s’affiche si x est vide.
                </p>
                <ul>
                  {catalogue.variables.map((v) => (
                    <li key={v.chemin}>
                      <button
                        type="button"
                        className="lien-inline"
                        onClick={() => inserer(v.chemin)}
                        title={v.description}
                      >
                        <code>{v.chemin}</code>
                      </button>
                      <small>{v.description}</small>
                    </li>
                  ))}
                </ul>
              </aside>
            )}
            {apercu && (
              <div className="modele-editeur-apercu">
                <h3>Aperçu (données fictives)</h3>
                <ApercuDocument html={apercu} titre="Aperçu du modèle" hauteur={520} />
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        ouvert={historique != null}
        onFermer={() => setHistorique(null)}
        titre="Historique des versions"
        sousTitre={historique?.code}
      >
        {historique && (
          <div className="table-wrap">
            <table className="tableau org-table" aria-label="Versions du modèle">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Statut</th>
                  <th>Préparée par</th>
                  <th>Validée par</th>
                  <th>Validée le</th>
                </tr>
              </thead>
              <tbody>
                {historique.versions.length === 0 && (
                  <tr>
                    <td colSpan={5}>Aucune version personnalisée : le modèle standard s’applique.</td>
                  </tr>
                )}
                {historique.versions.map((v) => (
                  <tr key={v.id}>
                    <td>v{v.numeroVersion}</td>
                    <td>
                      <Statut statut={v.statut} />
                    </td>
                    <td>{v.initieParNom ?? '—'}</td>
                    <td>{v.valideParNom ?? '—'}</td>
                    <td>{date(v.valideLe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}
