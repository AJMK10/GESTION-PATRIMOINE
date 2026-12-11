import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type DeclarationPerte,
  type PageBienResume,
  type PageDeclarationPerte,
} from './api.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutDeclarer: boolean;
  peutQualifier?: boolean;
  /** Deep-link depuis une notification (declarationId). */
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

function prochaineEtapePerte(d: DeclarationPerte): string {
  switch (d.statut) {
    case 'DECLAREE':
      return '1. Qualifier la déclaration';
    case 'QUALIFIEE':
      return '2. Suivre le dossier de sortie lié';
    case 'REJETEE':
      return 'Clôturée (rejetée)';
    default:
      return d.statut;
  }
}

/** Déclarations perte / vol (US-083). */
export function DeclarationsPerte({
  entiteId,
  peutDeclarer,
  peutQualifier = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [declarations, setDeclarations] = useState<DeclarationPerte[]>([]);
  const [biens, setBiens] = useState<BienResume[]>([]);
  const [bienId, setBienId] = useState('');
  const [type, setType] = useState<'PERTE' | 'VOL'>('PERTE');
  const [lieu, setLieu] = useState('');
  const [circonstances, setCirconstances] = useState('');
  const [plainteNumero, setPlainteNumero] = useState('');
  const [plainteDate, setPlainteDate] = useState(dateEffetAujourdhui());
  const [plainteAutorite, setPlainteAutorite] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [declarationCibleId, setDeclarationCibleId] = useState<string | null>(
    filtresInitiaux?.declarationId ?? null,
  );

  const charger = useCallback(async () => {
    const page = await appeler<PageDeclarationPerte>('/api/v1/declarations-perte?taille=50', { entiteId });
    setDeclarations((page.donnees as DeclarationPerte[] | undefined) ?? []);
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void appeler<PageBienResume>('/api/v1/biens?taille=50&statut=EN_SERVICE', { entiteId })
      .then((page) => {
        const liste = (page.donnees as BienResume[] | undefined) ?? [];
        setBiens(liste);
        if (liste[0]) setBienId(liste[0].id);
      })
      .catch(() => undefined);
  }, [charger, entiteId]);

  useActualisation(charger);

  useEffect(() => {
    setDeclarationCibleId(filtresInitiaux?.declarationId ?? null);
  }, [filtresInitiaux?.declarationId]);

  useEffect(() => {
    if (!declarationCibleId || declarations.length === 0) return;
    const el = document.getElementById(`declaration-perte-${declarationCibleId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [declarationCibleId, declarations]);

  function ouvrirModal() {
    setLieu('');
    setCirconstances('');
    setType('PERTE');
    setPlainteNumero('');
    setPlainteDate(dateEffetAujourdhui());
    setPlainteAutorite('');
    setModalOuvert(true);
  }

  async function declarer() {
    setMessage(null);
    if (!bienId || !circonstances.trim()) {
      setMessage('Bien et circonstances requis.');
      return;
    }
    try {
      const declaration = await appeler<DeclarationPerte>('/api/v1/declarations-perte', {
        entiteId,
        method: 'POST',
        corps: {
          bienId,
          type,
          dateConstat: dateEffetAujourdhui(),
          lieuConstat: lieu,
          circonstances: circonstances.trim(),
          ...(type === 'VOL' && plainteNumero.trim() && plainteAutorite.trim()
            ? {
                plainte: {
                  numero: plainteNumero.trim(),
                  date: plainteDate,
                  autorite: plainteAutorite.trim(),
                },
              }
            : {}),
        },
      });
      setDeclarationCibleId(declaration.id);
      setMessage(
        type === 'VOL' && !plainteNumero.trim()
          ? `Déclaration ${declaration.numero ?? declaration.id.slice(0, 8)} créée (plainte facultative maintenant — obligatoire avant exécution).`
          : `Déclaration ${declaration.numero ?? declaration.id.slice(0, 8)} créée. Étape suivante : Qualifier.`,
      );
      setModalOuvert(false);
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Déclaration impossible.');
    }
  }

  async function qualifier(d: DeclarationPerte) {
    setMessage(null);
    try {
      const apres = await appeler<DeclarationPerte>(`/api/v1/declarations-perte/${d.id}/qualification`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${d.version}"`,
        corps: { imputer: false, commentaire: 'Acceptée sans imputation' },
      });
      setDeclarationCibleId(apres.id);
      setMessage(
        `Déclaration ${apres.numero ?? apres.id.slice(0, 8)} qualifiée. Étape suivante : dossier de sortie / registre.`,
      );
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Qualification impossible.');
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Perte / vol</h1>
            <p>Déclarez une perte ou un vol, qualifiez-la, puis ouvrez le dossier de sortie.</p>
          </div>
          {peutDeclarer && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Nouvelle déclaration" onClick={ouvrirModal} />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Amont / aval :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('campagnes')}
              >
                Campagnes inventaire
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dossiers-sortie')}
              >
                Réforme / sortie
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('sorties')}
              >
                Sorties exécutées
              </button>
            </p>
          )}

          {declarations.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune déclaration</strong>
              <span>Déclarez une perte ou un vol pour un bien EN_SERVICE (suite inventaire manquant).</span>
              {peutDeclarer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Déclarer une perte ou un vol"
                  onClick={ouvrirModal}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Type</th>
                    <th>Statut</th>
                    <th>Prochaine étape</th>
                    <th>Date</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {declarations.map((d) => (
                    <tr
                      key={d.id}
                      id={`declaration-perte-${d.id}`}
                      className={d.id === declarationCibleId ? 'selectionnee' : undefined}
                      onClick={() => setDeclarationCibleId(d.id)}
                    >
                      <td>
                        <code>{d.numero ?? '—'}</code>
                      </td>
                      <td>{d.type}</td>
                      <td>
                        <span className="badge">{d.statut}</span>
                      </td>
                      <td>
                        <span className="etat">{prochaineEtapePerte(d)}</span>
                      </td>
                      <td>{d.dateConstat ?? '—'}</td>
                      <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                        <div className="org-actions" role="group" aria-label={`Actions ${d.numero ?? d.id}`}>
                          {peutQualifier && d.statut === 'DECLAREE' && (
                            <BoutonIcone
                              action="valider"
                              title="Qualifier"
                              avecLibelle
                              libelle="Qualifier"
                              onClick={() => void qualifier(d)}
                            />
                          )}
                          {d.statut === 'QUALIFIEE' && onNaviguer && (
                            <BoutonIcone
                              action="ouvrir"
                              title="Voir dossiers de sortie"
                              onClick={() => onNaviguer('dossiers-sortie')}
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
        </div>
      </div>

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvelle déclaration"
        sousTitre="Perte ou vol d’un bien en service"
      >
        <div className="formulaire">
          <label>
            Bien EN_SERVICE
            <select value={bienId} onChange={(e) => setBienId(e.target.value)}>
              {biens.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codeBien} — {b.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select value={type} onChange={(e) => setType(e.target.value as 'PERTE' | 'VOL')}>
              <option value="PERTE">Perte</option>
              <option value="VOL">Vol</option>
            </select>
          </label>
          <label>
            Lieu
            <input
              value={lieu}
              onChange={(e) => setLieu(e.target.value)}
              maxLength={200}
              placeholder="Ex. Bureau 204, siège"
            />
          </label>
          <label>
            Circonstances
            <textarea
              value={circonstances}
              onChange={(e) => setCirconstances(e.target.value)}
              rows={3}
              placeholder="Ex. Bien non retrouvé lors de l’inventaire physique."
            />
          </label>
          {type === 'VOL' && (
            <>
              <p className="etat">
                Plainte facultative à la déclaration ; obligatoire avant exécution de sortie.
              </p>
              <label>
                N° plainte (optionnel)
                <input
                  value={plainteNumero}
                  onChange={(e) => setPlainteNumero(e.target.value)}
                  maxLength={100}
                />
              </label>
              <label>
                Date plainte
                <input type="date" value={plainteDate} onChange={(e) => setPlainteDate(e.target.value)} />
              </label>
              <label>
                Autorité
                <input
                  value={plainteAutorite}
                  onChange={(e) => setPlainteAutorite(e.target.value)}
                  maxLength={200}
                  placeholder="Police / gendarmerie"
                />
              </label>
            </>
          )}
          <BoutonIcone action="ajouter" avecLibelle libelle="Déclarer" onClick={() => void declarer()} />
        </div>
      </Modal>
    </div>
  );
}
