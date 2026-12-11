import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { useActualisation } from './use-actualisation.js';

type Ligne = {
  sens: 'DEBIT' | 'CREDIT';
  variableCompte: string | null;
  compteFixe: string | null;
  montantSource: string;
  codeTiers: 'FOURNISSEUR' | 'ACQUEREUR' | 'AUCUN';
  gabaritLibelle: string;
};

type Regle = {
  id: string;
  evenement: string;
  categorieId: string | null;
  categorieLibelle: string | null;
  sansEcriture: boolean;
  lignes: Ligne[];
  equilibree: boolean;
};

type Detail = {
  id: string;
  code: string;
  libelle: string;
  dateEffet: string;
  statut: string;
  version: number;
  enVigueur: boolean;
  regles: Regle[];
  evenementsManquants: string[];
};

type VersionSchema = {
  id: string;
  code: string;
  dateEffet: string;
  statut: string;
  enVigueur: boolean;
  nbRegles: number;
};

export const EVENEMENTS: Record<string, string> = {
  ACQUISITION: 'Acquisition (achat, crédit-bail)',
  ENTREE_DON: 'Entrée par don ou legs',
  ENTREE_APPORT: 'Apport en nature',
  PRODUCTION_IMMOBILISEE: 'Production immobilisée',
  ENTREE_TRANSFERT: 'Transfert reçu d’une autre entité',
  ENTREE_REGULARISATION: 'Régularisation d’inventaire (bien omis)',
  COUT_IMMOBILISATION_EN_COURS: 'Coût d’une immobilisation en cours',
  MISE_EN_SERVICE_IEC: 'Mise en service d’une immobilisation en cours',
  CORRECTION_ACQUISITION: 'Correction de valeur d’acquisition',
  DOTATION: 'Dotation aux amortissements',
  DEPRECIATION: 'Dépréciation',
  REPRISE_DEPRECIATION: 'Reprise de dépréciation',
  REEVALUATION: 'Réévaluation',
  DEPENSE_ULTERIEURE: 'Dépense ultérieure immobilisée',
  VALORISATION_BIEN_ANCIEN: 'Valorisation d’un bien ancien (bilan d’ouverture)',
  DOTATION_DEROGATOIRE: 'Dotation aux amortissements dérogatoires',
  REPRISE_DEROGATOIRE: 'Reprise d’amortissements dérogatoires',
  REPRISE_SUBVENTION: 'Reprise de subvention d’investissement',
  CONSTATATION_DETTE_LOCATIVE: 'Constatation de la dette locative (IFRS 16)',
  ECHEANCE_LOCATIVE: 'Échéance de loyer (dette locative, IFRS 16)',
  SORTIE: 'Sortie de l’actif',
  PRODUIT_CESSION: 'Produit de cession',
  INDEMNITE_ASSURANCE: 'Indemnité d’assurance',
  TRANSFERT_SORTANT: 'Transfert vers une autre entité',
};

const VARIABLES: Record<string, string> = {
  COMPTE_IMMOBILISATION: 'Compte d’immobilisation de la catégorie',
  COMPTE_AMORTISSEMENT: 'Compte d’amortissement de la catégorie',
  COMPTE_DOTATION: 'Compte de dotation de la catégorie',
  COMPTE_DEPRECIATION: 'Compte de dépréciation de la catégorie',
  COMPTE_SUBVENTION: 'Compte de la subvention (14x)',
  COMPTE_TVA_DEDUCTIBLE: 'Compte de TVA déductible de l’entité (4451)',
  COMPTE_TVA_COLLECTEE: 'Compte de TVA collectée de l’entité (4431)',
  COMPTE_DETTE_LOCATIVE: 'Compte de dette locative de l’entité (17x, IFRS 16)',
};

const MONTANTS: Record<string, string> = {
  VALEUR_ORIGINE: 'Valeur d’origine',
  MONTANT_OPERATION: 'Montant de l’opération',
  DOTATION: 'Dotation',
  CUMUL_AMORTISSEMENTS: 'Amortissements cumulés',
  VNC: 'Valeur nette comptable',
  PRIX_CESSION: 'Prix de cession',
  INDEMNITE: 'Indemnité',
  ECART_CORRECTION: 'Écart de correction',
  ECART_REEVALUATION: 'Écart de réévaluation',
  MOUVEMENT_DEROGATOIRE: 'Mouvement dérogatoire',
  VALEUR_RETENUE: 'Valeur retenue',
  CUMUL_REPRIS: 'Cumul repris',
  DEPRECIATIONS_CUMULEES: 'Dépréciations cumulées',
  TVA_DEDUCTIBLE: 'TVA déductible',
  MONTANT_TTC: 'Montant toutes taxes comprises',
  TVA_COLLECTEE: 'TVA collectée',
  PRIX_CESSION_TTC: 'Prix de cession TTC',
  INTERET_LOCATIF: 'Intérêts sur dette locative',
  PRINCIPAL_LOCATIF: 'Remboursement du principal (dette locative)',
};

const STATUTS: Record<string, { libelle: string; ton: string }> = {
  BROUILLON: { libelle: 'Brouillon', ton: 'attente' },
  SOUMIS: { libelle: 'Soumis au DAF', ton: 'attente' },
  VALIDE: { libelle: 'Validé', ton: 'succes' },
  REJETE: { libelle: 'Rejeté', ton: 'erreur' },
  REMPLACE: { libelle: 'Remplacé', ton: 'neutre' },
};

function compte(l: Ligne): string {
  return l.compteFixe ?? (l.variableCompte ? (VARIABLES[l.variableCompte] ?? l.variableCompte) : '?');
}

function Statut({ statut }: { statut: string }) {
  const s = STATUTS[statut] ?? { libelle: statut, ton: 'neutre' };
  return <span className={`badge-attribution badge-attribution-${s.ton}`}>{s.libelle}</span>;
}

type Proprietes = { entiteId: string; peutModifier: boolean; peutValider: boolean };

/** Schéma comptable (F-CPT-05, US-056) : le comptable prépare une version, le DAF la valide. */
export function SchemaComptable({ entiteId, peutModifier, peutValider }: Proprietes) {
  const [versions, setVersions] = useState<VersionSchema[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [edition, setEdition] = useState<{
    evenement: string;
    sansEcriture: boolean;
    lignes: Ligne[];
  } | null>(null);
  const [dateEffet, setDateEffet] = useState(new Date().toISOString().slice(0, 10));
  const [nouvelleOuverte, setNouvelleOuverte] = useState(false);

  const ouvrir = useCallback(
    async (id: string) => {
      setDetail(await appeler<Detail>(`/api/v1/schemas-comptables/${id}/detail`, { entiteId }));
    },
    [entiteId],
  );

  const charger = useCallback(async () => {
    const liste = await appeler<VersionSchema[]>('/api/v1/schemas-comptables/versions', { entiteId });
    setVersions(liste);
    const cible =
      (detail && liste.find((v) => v.id === detail.id)) ??
      liste.find((v) => ['BROUILLON', 'SOUMIS', 'REJETE'].includes(v.statut)) ??
      liste.find((v) => v.enVigueur) ??
      liste[0];
    if (cible) await ouvrir(cible.id);
  }, [entiteId, ouvrir, detail?.id]);

  useEffect(() => {
    void charger().catch((e: unknown) =>
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.'),
    );
  }, [entiteId]);
  useActualisation(charger);

  async function executer(action: () => Promise<Detail>, succes: string) {
    setMessage(null);
    try {
      const d = await action();
      setDetail(d);
      setMessage(succes);
      const liste = await appeler<VersionSchema[]>('/api/v1/schemas-comptables/versions', { entiteId });
      setVersions(liste);
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action refusée.');
    }
  }

  const modifiable = detail && (detail.statut === 'BROUILLON' || detail.statut === 'REJETE') && peutModifier;

  function editer(evenement: string) {
    const r = detail?.regles.find((x) => x.evenement === evenement && x.categorieId == null);
    setEdition({
      evenement,
      sansEcriture: r?.sansEcriture ?? false,
      lignes: r?.lignes.length
        ? r.lignes.map((l) => ({ ...l }))
        : [
            {
              sens: 'DEBIT',
              variableCompte: 'COMPTE_IMMOBILISATION',
              compteFixe: null,
              montantSource: 'VALEUR_ORIGINE',
              codeTiers: 'AUCUN',
              gabaritLibelle: '{{libelle}}',
            },
            {
              sens: 'CREDIT',
              variableCompte: null,
              compteFixe: '',
              montantSource: 'VALEUR_ORIGINE',
              codeTiers: 'AUCUN',
              gabaritLibelle: '{{libelle}}',
            },
          ],
    });
  }

  function majLigne(i: number, patch: Partial<Ligne>) {
    if (!edition) return;
    setEdition({ ...edition, lignes: edition.lignes.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  }

  async function enregistrerRegle() {
    if (!detail || !edition) return;
    await executer(
      () =>
        appeler<Detail>(`/api/v1/schemas-comptables/${detail.id}/regles`, {
          entiteId,
          method: 'PUT',
          ifMatch: `"${detail.version}"`,
          corps: {
            evenement: edition.evenement,
            sansEcriture: edition.sansEcriture,
            lignes: edition.lignes.map((l) => ({
              ...l,
              compteFixe: l.variableCompte ? null : (l.compteFixe ?? '').trim() || null,
            })),
          },
        }),
      `Règle « ${EVENEMENTS[edition.evenement] ?? edition.evenement} » enregistrée.`,
    );
    setEdition(null);
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Schéma comptable</h1>
            <p>
              Comptes mouvementés par chaque événement patrimonial (SYSCOHADA révisé). Le comptable prépare
              une version, le directeur financier la valide ; elle s’applique à partir de sa date d’effet.
            </p>
          </div>
          {peutModifier && detail && detail.statut === 'VALIDE' && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvelle version"
              onClick={() => setNouvelleOuverte(true)}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <div className="table-wrap">
            <table className="tableau tableau-hover org-table" aria-label="Versions du schéma comptable">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Date d’effet</th>
                  <th>Statut</th>
                  <th>Règles</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} className={detail?.id === v.id ? 'ligne-active' : undefined}>
                    <td>
                      <code>{v.code}</code> {v.enVigueur && <span className="badge">En vigueur</span>}
                    </td>
                    <td>{v.dateEffet}</td>
                    <td>
                      <Statut statut={v.statut} />
                    </td>
                    <td>{v.nbRegles}</td>
                    <td className="col-actions">
                      <BoutonIcone action="voir" title="Voir les règles" onClick={() => void ouvrir(v.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {detail && (
            <>
              <div
                className="attribution-actions"
                style={{ margin: '1.5rem 0 0.75rem', alignItems: 'center' }}
              >
                <h3 style={{ margin: 0 }}>
                  {detail.code} — effet au {detail.dateEffet}
                </h3>
                <Statut statut={detail.statut} />
                {modifiable && (
                  <button
                    type="button"
                    className="bouton"
                    onClick={() =>
                      void executer(
                        () =>
                          appeler<Detail>(`/api/v1/schemas-comptables/${detail.id}/soumission`, {
                            entiteId,
                            method: 'POST',
                            ifMatch: `"${detail.version}"`,
                          }),
                        'Version soumise au directeur financier.',
                      )
                    }
                  >
                    Soumettre au DAF
                  </button>
                )}
                {peutValider && detail.statut === 'SOUMIS' && (
                  <>
                    <button
                      type="button"
                      className="bouton"
                      onClick={() =>
                        void executer(
                          () =>
                            appeler<Detail>(`/api/v1/schemas-comptables/${detail.id}/validation`, {
                              entiteId,
                              method: 'POST',
                              ifMatch: `"${detail.version}"`,
                            }),
                          'Schéma validé : il s’applique à partir de sa date d’effet.',
                        )
                      }
                    >
                      Valider (DAF)
                    </button>
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      onClick={() => {
                        const motif = window.prompt('Motif du rejet');
                        if (!motif) return;
                        void executer(
                          () =>
                            appeler<Detail>(`/api/v1/schemas-comptables/${detail.id}/rejet`, {
                              entiteId,
                              method: 'POST',
                              ifMatch: `"${detail.version}"`,
                              corps: { motif },
                            }),
                          'Version rejetée : le comptable peut la corriger.',
                        );
                      }}
                    >
                      Rejeter
                    </button>
                  </>
                )}
              </div>
              {detail.evenementsManquants.length > 0 && (
                <p className="etat" role="alert">
                  Événements sans règle :{' '}
                  {detail.evenementsManquants.map((e) => EVENEMENTS[e] ?? e).join(', ')}. Les opérations
                  correspondantes seront refusées tant que la règle manque.
                </p>
              )}
              <div className="table-wrap">
                <table className="tableau org-table" aria-label="Règles du schéma comptable">
                  <thead>
                    <tr>
                      <th>Événement</th>
                      <th>Catégorie</th>
                      <th>Débit</th>
                      <th>Crédit</th>
                      <th>Contrôle</th>
                      {modifiable && <th className="col-actions">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(EVENEMENTS).flatMap((evt) => {
                      const regles = detail.regles.filter((r) => r.evenement === evt);
                      const lignes = regles.length > 0 ? regles : [null];
                      return lignes.map((r) => (
                        <tr key={`${evt}-${r?.id ?? 'vide'}`}>
                          <td>{EVENEMENTS[evt]}</td>
                          <td>{r?.categorieLibelle ?? 'Toutes'}</td>
                          {r == null ? (
                            <td colSpan={2}>
                              <em>Aucune règle</em>
                            </td>
                          ) : r.sansEcriture ? (
                            <td colSpan={2}>
                              <em>Sans écriture</em>
                            </td>
                          ) : (
                            <>
                              <td>
                                {r.lignes
                                  .filter((l) => l.sens === 'DEBIT')
                                  .map((l, i) => (
                                    <div key={i}>
                                      <strong>{compte(l)}</strong> ·{' '}
                                      {MONTANTS[l.montantSource] ?? l.montantSource}
                                    </div>
                                  ))}
                              </td>
                              <td>
                                {r.lignes
                                  .filter((l) => l.sens === 'CREDIT')
                                  .map((l, i) => (
                                    <div key={i}>
                                      <strong>{compte(l)}</strong> ·{' '}
                                      {MONTANTS[l.montantSource] ?? l.montantSource}
                                    </div>
                                  ))}
                              </td>
                            </>
                          )}
                          <td>{r == null ? '—' : r.equilibree ? 'Équilibrée' : 'Déséquilibrée'}</td>
                          {modifiable && (
                            <td className="col-actions">
                              {(r == null || r.categorieId == null) && (
                                <BoutonIcone
                                  action="modifier"
                                  title={`Modifier la règle ${EVENEMENTS[evt]}`}
                                  onClick={() => editer(evt)}
                                />
                              )}
                            </td>
                          )}
                        </tr>
                      ));
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <Modal
        ouvert={nouvelleOuverte}
        onFermer={() => setNouvelleOuverte(false)}
        titre="Nouvelle version du schéma"
        sousTitre="Copie de la version affichée, à modifier puis à faire valider"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!detail) return;
            setNouvelleOuverte(false);
            void executer(
              () =>
                appeler<Detail>(`/api/v1/schemas-comptables/${detail.id}/versions`, {
                  entiteId,
                  method: 'POST',
                  corps: { dateEffet },
                }),
              'Nouvelle version créée en brouillon.',
            );
          }}
        >
          <label>
            Date d’effet
            <input type="date" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} required />
          </label>
          <BoutonIcone action="ajouter" avecLibelle libelle="Créer la version" type="submit" />
        </form>
      </Modal>

      <Modal
        ouvert={edition != null}
        onFermer={() => setEdition(null)}
        titre={edition ? (EVENEMENTS[edition.evenement] ?? edition.evenement) : ''}
        sousTitre="Lignes d’écriture générées pour cet événement (toutes catégories)"
        largeur="lg"
      >
        {edition && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void enregistrerRegle();
            }}
          >
            <label className="case">
              <input
                type="checkbox"
                checked={edition.sansEcriture}
                onChange={(e) => setEdition({ ...edition, sansEcriture: e.target.checked })}
              />{' '}
              Cet événement ne produit pas d’écriture
            </label>
            {!edition.sansEcriture && (
              <>
                {edition.lignes.map((l, i) => (
                  <fieldset key={i} className="ligne-regle">
                    <legend>Ligne {i + 1}</legend>
                    <label>
                      Sens
                      <select
                        value={l.sens}
                        onChange={(e) => majLigne(i, { sens: e.target.value as Ligne['sens'] })}
                      >
                        <option value="DEBIT">Débit</option>
                        <option value="CREDIT">Crédit</option>
                      </select>
                    </label>
                    <label>
                      Compte
                      <select
                        value={l.variableCompte ?? 'FIXE'}
                        onChange={(e) =>
                          majLigne(
                            i,
                            e.target.value === 'FIXE'
                              ? { variableCompte: null, compteFixe: l.compteFixe ?? '' }
                              : { variableCompte: e.target.value, compteFixe: null },
                          )
                        }
                      >
                        <option value="FIXE">Compte saisi</option>
                        {Object.entries(VARIABLES).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!l.variableCompte && (
                      <label>
                        Numéro de compte
                        <input
                          value={l.compteFixe ?? ''}
                          onChange={(e) => majLigne(i, { compteFixe: e.target.value.toUpperCase() })}
                          pattern="[0-9A-Z]{1,20}"
                          required
                        />
                      </label>
                    )}
                    <label>
                      Montant
                      <select
                        value={l.montantSource}
                        onChange={(e) => majLigne(i, { montantSource: e.target.value })}
                      >
                        {Object.entries(MONTANTS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Tiers
                      <select
                        value={l.codeTiers}
                        onChange={(e) => majLigne(i, { codeTiers: e.target.value as Ligne['codeTiers'] })}
                      >
                        <option value="AUCUN">Aucun</option>
                        <option value="FOURNISSEUR">Fournisseur</option>
                        <option value="ACQUEREUR">Acquéreur</option>
                      </select>
                    </label>
                    <label>
                      Libellé
                      <input
                        value={l.gabaritLibelle}
                        onChange={(e) => majLigne(i, { gabaritLibelle: e.target.value })}
                        maxLength={200}
                      />
                    </label>
                    {edition.lignes.length > 2 && (
                      <BoutonIcone
                        action="supprimer"
                        title={`Retirer la ligne ${i + 1}`}
                        onClick={() =>
                          setEdition({ ...edition, lignes: edition.lignes.filter((_, j) => j !== i) })
                        }
                      />
                    )}
                  </fieldset>
                ))}
                <button
                  type="button"
                  className="bouton bouton-secondaire"
                  onClick={() =>
                    setEdition({
                      ...edition,
                      lignes: [
                        ...edition.lignes,
                        {
                          sens: 'CREDIT',
                          variableCompte: null,
                          compteFixe: '',
                          montantSource: 'VALEUR_ORIGINE',
                          codeTiers: 'AUCUN',
                          gabaritLibelle: '{{libelle}}',
                        },
                      ],
                    })
                  }
                >
                  Ajouter une ligne
                </button>
                <p className="etat">
                  « {'{{libelle}}'} » est remplacé par le code et le libellé du bien. Pour tout montant, le
                  total des débits doit égaler celui des crédits.
                </p>
              </>
            )}
            <BoutonIcone action="enregistrer" avecLibelle libelle="Enregistrer la règle" type="submit" />
          </form>
        )}
      </Modal>
    </div>
  );
}
