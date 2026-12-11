import { useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Categorie,
  type Commande,
  type Fournisseur,
  type PageCategorie,
  type PageCommande,
  type PageFournisseur,
} from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
}

const LIBELLE_STATUT: Record<Commande['statut'], string> = {
  OUVERTE: 'Ouverte',
  PARTIELLEMENT_RECEPTIONNEE: 'Partiellement réceptionnée',
  RECEPTIONNEE: 'Réceptionnée',
  SOLDEE: 'Soldée',
  ANNULEE: 'Annulée',
};

/** Affiche une quantité en entier (2) et non en décimal (2.000). */
function qte(valeur: string | number | null | undefined): string {
  if (valeur == null || valeur === '') return '0';
  const n = Number(valeur);
  if (!Number.isFinite(n)) return String(valeur);
  return String(Math.trunc(n));
}

/** Commandes et marchés (US-020) — amont de la réception / naissance des biens. */
export function Commandes({ entiteId, peutGerer }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [categories, setCategories] = useState<Categorie[]>([]);
  const [selection, setSelection] = useState<Commande | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [numero, setNumero] = useState('');
  const [designation, setDesignation] = useState('Ordinateur portable');
  const [quantite, setQuantite] = useState('2');
  const [prix, setPrix] = useState('650000');
  const [fournisseurId, setFournisseurId] = useState('');
  const [categorieId, setCategorieId] = useState('');
  const [devise, setDevise] = useState<'XOF' | 'EUR'>('XOF');
  const [projets, setProjets] = useState<Array<{ id: string; code: string; libelle: string }>>([]);
  const [projetId, setProjetId] = useState('');
  const [enCours, setEnCours] = useState(false);

  const categoriesFeuille = useMemo(
    () => categories.filter((c) => c.niveau === 'CATEGORIE' && c.statut === 'ACTIF'),
    [categories],
  );

  function libelleFournisseur(id: string): string {
    const f = fournisseurs.find((x) => x.id === id);
    return f?.raisonSociale ?? 'Fournisseur';
  }

  function libelleCategorie(id: string): string {
    const c = categoriesFeuille.find((x) => x.id === id) ?? categories.find((x) => x.id === id);
    return c?.libelle ?? c?.code ?? '—';
  }

  function charger() {
    setMessage(null);
    return Promise.all([
      appeler<PageCommande>('/api/v1/commandes?taille=100', { entiteId }),
      appeler<PageFournisseur>('/api/v1/referentiels/fournisseurs?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([page, four, cats]) => {
        const liste = (page.donnees ?? []) as Commande[];
        setCommandes(liste);
        const fList = (four.donnees ?? []) as Fournisseur[];
        const cList = (cats.donnees ?? []) as Categorie[];
        setFournisseurs(fList);
        setCategories(cList);
        setFournisseurId((prev) => prev || fList[0]?.id || '');
        const feuilles = cList.filter((c) => c.niveau === 'CATEGORIE');
        setCategorieId((prev) => prev || feuilles[0]?.id || '');
        setSelection((prev) => (prev ? (liste.find((cmd) => cmd.id === prev.id) ?? null) : null));
        // REF-03 : projets actifs proposés à l'affectation (facultatif).
        void appeler<Array<{ id: string; code: string; libelle: string }>>(
          '/api/v1/axes-analytiques/projets?actifs=true',
          { entiteId },
        )
          .then(setProjets)
          .catch(() => setProjets([]));
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les commandes.');
      });
  }

  useEffect(() => {
    void charger();
  }, [entiteId]);

  function annuler(c: Commande) {
    if (c.statut === 'ANNULEE') return;
    demander({
      titre: 'Confirmer l’annulation',
      message: `Annuler la commande « ${c.numero} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Annuler la commande',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler<Commande>(`/api/v1/commandes/${c.id}/annulation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(c.version ?? 1),
            corps: { motif: 'Annulation depuis l’interface' },
          });
          setMessage(`Commande « ${c.numero} » annulée.`);
          await charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Annulation refusée.');
        }
      },
    });
  }

  async function creerCommande() {
    if (!fournisseurId || !categorieId) {
      setMessage('Choisissez un fournisseur et une catégorie.');
      return;
    }
    setEnCours(true);
    setMessage(null);
    try {
      const creee = await appeler<Commande>('/api/v1/commandes', {
        entiteId,
        method: 'POST',
        corps: {
          typeEngagement: 'COMMANDE',
          numero,
          date: new Date().toISOString().slice(0, 10),
          fournisseurId,
          devise,
          ...(projetId ? { projetId } : {}),
          lignes: [
            {
              designation,
              categorieId,
              quantiteCommandee: String(Math.max(1, Math.trunc(Number(quantite) || 1))),
              prixUnitaireHt: prix,
            },
          ],
        },
      });
      setNumero('');
      setDevise('XOF');
      setPrix('650000');
      setModalOuvert(false);
      setMessage(
        `Commande « ${creee.numero} » créée (ouverte). Passez ensuite dans Réceptions pour générer les biens.`,
      );
      await charger();
      setSelection(creee);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Commandes</h1>
            <p>
              Engagements d’achat. Enchaînement : <strong>Commande</strong> → <strong>Réception</strong> →
              validation → biens en statut <code>RECEPTIONNE</code>.
            </p>
          </div>
          {peutGerer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvelle commande"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {commandes.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune commande</strong>
              <span>Créez une commande (ex. auprès d’AITEK) pour pouvoir réceptionner.</span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvelle commande"
                  onClick={() => setModalOuvert(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>N°</th>
                    <th>Fournisseur</th>
                    <th>Date</th>
                    <th>Statut</th>
                    <th>Montant HT</th>
                    <th>Lignes</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {commandes.map((c) => (
                    <tr
                      key={c.id}
                      style={{ cursor: 'pointer' }}
                      className={selection?.id === c.id ? 'selectionnee' : undefined}
                      onClick={() => setSelection(c)}
                    >
                      <td>
                        <code className="org-code">{c.numero}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{libelleFournisseur(c.fournisseurId)}</strong>
                      </td>
                      <td>{c.date}</td>
                      <td>
                        <span className="badge">{LIBELLE_STATUT[c.statut]}</span>
                      </td>
                      <td>
                        {c.montantTotalHt ?? '—'} {c.devise}
                      </td>
                      <td>{c.lignes.length}</td>
                      <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                        <div className="org-actions" role="group" aria-label={`Actions ${c.numero}`}>
                          <BoutonIcone action="voir" title="Détail" onClick={() => setSelection(c)} />
                          {peutGerer && c.statut === 'OUVERTE' ? (
                            <BoutonIcone action="supprimer" title="Annuler" onClick={() => annuler(c)} />
                          ) : (
                            <span className="org-action-spacer" aria-hidden />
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

      {selection && (
        <div className="ak-card" style={{ marginTop: '1rem' }}>
          <div className="ak-card-header">
            <div>
              <h2>
                <code>{selection.numero}</code>{' '}
                <span className="badge">{LIBELLE_STATUT[selection.statut]}</span>
              </h2>
              <p>
                {libelleFournisseur(selection.fournisseurId)} · {selection.date} ·{' '}
                {selection.montantTotalHt ?? '—'} {selection.devise}
              </p>
            </div>
          </div>
          <div className="ak-card-body">
            <h3>Lignes</h3>
            <table className="tableau tableau-hover">
              <thead>
                <tr>
                  <th>Désignation</th>
                  <th>Catégorie</th>
                  <th>Qté commandée</th>
                  <th>Acceptée</th>
                  <th>Reliquat</th>
                  <th>Prix HT</th>
                </tr>
              </thead>
              <tbody>
                {selection.lignes.map((l) => (
                  <tr key={l.id}>
                    <td>{l.designation}</td>
                    <td>{libelleCategorie(l.categorieId)}</td>
                    <td>{qte(l.quantiteCommandee)}</td>
                    <td>{qte(l.quantiteAcceptee)}</td>
                    <td>
                      <strong>{qte(l.reliquat ?? l.quantiteCommandee)}</strong>
                      {l.soldee ? ' (soldée)' : ''}
                    </td>
                    <td>
                      {l.prixUnitaireHt} {selection.devise}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {['OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE'].includes(selection.statut) && (
              <p className="etat" style={{ marginTop: '1rem' }}>
                Reliquat disponible → ouvrez la rubrique <strong>Réceptions</strong> pour créer un PV d’achat
                sur cette commande.
              </p>
            )}
          </div>
        </div>
      )}

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvelle commande"
        sousTitre="Engagement d’achat — une ligne initiale (référentiels système)"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void creerCommande();
          }}
        >
          <label>
            N° commande
            <input
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              maxLength={40}
              placeholder="Ex. CMD-2026-010"
              required
            />
          </label>
          <label>
            Fournisseur
            <select value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)} required>
              {fournisseurs.length === 0 && <option value="">Aucun fournisseur actif</option>}
              {fournisseurs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.raisonSociale}
                </option>
              ))}
            </select>
          </label>
          <label>
            Catégorie
            <select value={categorieId} onChange={(e) => setCategorieId(e.target.value)} required>
              {categoriesFeuille.length === 0 && <option value="">Aucune catégorie feuille</option>}
              {categoriesFeuille.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.libelle || c.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Désignation
            <input
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              maxLength={150}
              required
            />
          </label>
          <label>
            Quantité
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={quantite}
              onChange={(e) => setQuantite(e.target.value.replace(/[^\d]/g, '') || '1')}
              required
            />
          </label>
          <label>
            Devise
            <select
              value={devise}
              onChange={(e) => {
                const d = e.target.value as 'XOF' | 'EUR';
                setDevise(d);
                if (d === 'EUR' && (prix === '650000' || !prix)) setPrix('990');
                if (d === 'XOF' && (prix === '990' || !prix)) setPrix('650000');
              }}
            >
              <option value="XOF">XOF (Franc CFA)</option>
              <option value="EUR">EUR (Euro)</option>
            </select>
          </label>
          {projets.length > 0 && (
            <label>
              Projet (facultatif)
              <select value={projetId} onChange={(e) => setProjetId(e.target.value)}>
                <option value="">Aucun</option>
                {projets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.libelle}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Prix unitaire HT ({devise})
            <input value={prix} onChange={(e) => setPrix(e.target.value)} required />
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle={enCours ? 'Enregistrement…' : 'Enregistrer'}
              type="submit"
              disabled={enCours || !fournisseurId || !categorieId}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
