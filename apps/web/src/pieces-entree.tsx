import { useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Categorie,
  type Commande,
  type Fournisseur,
  type Localisation,
  type PageCategorie,
  type PageCommande,
  type PageFournisseur,
  type PageLocalisation,
  type PagePieceEntree,
  type PageTauxChange,
  type PieceEntree,
} from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  /** Utilisateur connecté — pour griser les pièces soumises côté envoyeur (SoD). */
  utilisateurId: string;
  peutCreer: boolean;
  peutValider: boolean;
  peutValiderValeur: boolean;
  /** Deep-link depuis une notification (ex. pieceId). */
  filtresInitiaux?: Record<string, string>;
}

type ModeFormulaire = 'ACHAT' | 'DON' | 'MISE_A_DISPOSITION' | 'TRANSFERT_ENTRANT';

/** Bordereau inter-entités reçu, à reprendre en transfert entrant (ENT-01, Q-36). */
type BordereauRecu = {
  id: string;
  numero: string | null;
  entiteCedanteId: string;
  statut: string;
  dateEffet: string;
  dateReception: string | null;
  nombreBiens: number;
};

/** Affiche une quantité en entier (2) et non en décimal (2.000). */
function qte(valeur: string | number | null | undefined): string {
  if (valeur == null || valeur === '') return '0';
  const n = Number(valeur);
  if (!Number.isFinite(n)) return String(valeur);
  return String(Math.trunc(n));
}

function quantiteEntiereSaisie(valeur: string): string {
  return String(Math.max(1, Math.trunc(Number(valeur) || 1)));
}

const LIBELLE_STATUT: Record<string, string> = {
  BROUILLON: 'Brouillon',
  SOUMISE: 'Soumise',
  EN_VALIDATION: 'En validation (valeur)',
  VALIDEE: 'Validée — biens créés',
  REJETEE: 'Rejetée',
  ANNULEE: 'Annulée',
};

const LIBELLE_MODE: Record<string, string> = {
  ACHAT: 'Achat',
  DON: 'Don',
  LEGS: 'Legs',
  MISE_A_DISPOSITION: 'Mise à disposition',
  PRODUCTION: 'Production',
  APPORT: 'Apport',
  REGULARISATION: 'Régularisation',
  TRANSFERT: 'Transfert',
  TRANSFERT_ENTRANT: 'Transfert entrant',
  REPRISE: 'Reprise',
};

/** Réceptions achat (US-021) et entrées hors achat (US-022) — font naître les biens. */
export function PiecesEntree({
  entiteId,
  utilisateurId,
  peutCreer,
  peutValider,
  peutValiderValeur,
  filtresInitiaux,
}: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [pieces, setPieces] = useState<PieceEntree[]>([]);
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [categories, setCategories] = useState<Categorie[]>([]);
  const [locaux, setLocaux] = useState<Localisation[]>([]);
  const [selection, setSelection] = useState<PieceEntree | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [mode, setMode] = useState<ModeFormulaire>('ACHAT');
  const [commandeId, setCommandeId] = useState('');
  const [ligneCommandeId, setLigneCommandeId] = useState('');
  const [localisationId, setLocalisationId] = useState('');
  const [fournisseurId, setFournisseurId] = useState('');
  const [categorieId, setCategorieId] = useState('');
  const [quantite, setQuantite] = useState('1');
  const [libelle, setLibelle] = useState('Bien reçu');
  const [valeur, setValeur] = useState('650000');
  const [referenceActe, setReferenceActe] = useState('');
  const [methodeEstimationId, setMethodeEstimationId] = useState('');
  const [methodes, setMethodes] = useState<{ id: string; code: string; libelle: string }[]>([]);
  const [tauxChange, setTauxChange] = useState('');
  const [tauxSuggere, setTauxSuggere] = useState<string | null>(null);
  const [bordereaux, setBordereaux] = useState<BordereauRecu[]>([]);
  const [bordereauId, setBordereauId] = useState('');
  const [enCours, setEnCours] = useState(false);

  const categoriesFeuille = useMemo(
    () => categories.filter((c) => c.niveau === 'CATEGORIE' && c.statut === 'ACTIF'),
    [categories],
  );

  const commandeChoisie = commandes.find((c) => c.id === commandeId);
  const lignesCommande =
    commandeChoisie?.lignes.filter((l) => !l.soldee && Number(l.reliquat ?? l.quantiteCommandee) > 0) ?? [];

  function libelleFournisseur(id?: string | null): string {
    if (!id) return '—';
    return fournisseurs.find((f) => f.id === id)?.raisonSociale ?? '—';
  }

  function libelleLocal(id?: string | null): string {
    if (!id) return '—';
    const l = locaux.find((x) => x.id === id);
    return l?.libelle || l?.code || '—';
  }

  function libelleCategorie(id?: string | null): string {
    if (!id) return '—';
    const c = categoriesFeuille.find((x) => x.id === id) ?? categories.find((x) => x.id === id);
    return c?.libelle ?? c?.code ?? '—';
  }

  function libelleCommande(id?: string | null): string {
    if (!id) return '—';
    return (
      commandes.find((c) => c.id === id)?.numero ??
      (pieces.find((p) => p.commandeId === id) ? id.slice(0, 8) : '—')
    );
  }

  function charger() {
    setMessage(null);
    void Promise.all([
      appeler<PagePieceEntree>('/api/v1/pieces-entree?taille=100', { entiteId }),
      appeler<PageCommande>('/api/v1/commandes?taille=100', { entiteId }),
      appeler<PageFournisseur>('/api/v1/referentiels/fournisseurs?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
        entiteId,
      }),
      appeler<{ donnees?: { id: string; code: string; libelle: string }[] }>(
        '/api/v1/referentiels/listes/METHODE_ESTIMATION?taille=50',
        { entiteId },
      ).catch(() => ({ donnees: [] as { id: string; code: string; libelle: string }[] })),
      appeler<BordereauRecu[]>('/api/v1/pieces-entree/bordereaux-transfert-recus', { entiteId }).catch(
        () => [] as BordereauRecu[],
      ),
    ])
      .then(([page, cmds, four, cats, locs, meth, recus]) => {
        setBordereaux(recus);
        setBordereauId((prev) => (recus.some((b) => b.id === prev) ? prev : (recus[0]?.id ?? '')));
        const listePieces = (page.donnees ?? []) as PieceEntree[];
        setPieces(listePieces);
        const toutesCmd = (cmds.donnees ?? []) as Commande[];
        const ouvertes = toutesCmd.filter((c) =>
          ['OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE'].includes(c.statut),
        );
        setCommandes(toutesCmd);
        setFournisseurs(four.donnees ?? []);
        setCategories(cats.donnees ?? []);
        const locauxListe = locs.donnees ?? [];
        setLocaux(locauxListe);
        const methodesListe = meth.donnees ?? [];
        setMethodes(methodesListe);

        setCommandeId((prev) => prev || ouvertes[0]?.id || '');
        setLigneCommandeId((prev) => {
          const cmd = ouvertes.find((c) => c.id === (prev ? commandeId || ouvertes[0]?.id : ouvertes[0]?.id));
          return prev || cmd?.lignes[0]?.id || '';
        });
        setLocalisationId((prev) => prev || locauxListe[0]?.id || '');
        setFournisseurId((prev) => prev || (four.donnees ?? [])[0]?.id || '');
        const feuilles = ((cats.donnees ?? []) as { id: string; niveau?: string }[]).filter(
          (c) => c.niveau === 'CATEGORIE',
        );
        setCategorieId((prev) => prev || feuilles[0]?.id || '');
        setMethodeEstimationId(
          (prev) =>
            prev ||
            methodesListe.find((m) => m.code === 'VALEUR_VENALE')?.id ||
            methodesListe[0]?.id ||
            'b1000000-0000-0000-0000-000000000001',
        );
        setSelection((prev) => (prev ? (listePieces.find((p) => p.id === prev.id) ?? null) : null));
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les pièces.');
      });
  }

  useEffect(() => {
    const pieceId = filtresInitiaux?.pieceId;
    if (!pieceId) return;
    void appeler<PieceEntree>(`/api/v1/pieces-entree/${pieceId}`, { entiteId })
      .then((piece) => {
        setSelection(piece);
        setPieces((prev) => (prev.some((p) => p.id === piece.id) ? prev : [piece, ...prev]));
      })
      .catch(() => undefined);
  }, [entiteId, filtresInitiaux?.pieceId]);

  useEffect(() => {
    charger();
  }, [entiteId]);

  useEffect(() => {
    if (!commandeChoisie) return;
    const premiere = lignesCommande[0] ?? commandeChoisie.lignes[0];
    if (premiere && !lignesCommande.some((l) => l.id === ligneCommandeId)) {
      setLigneCommandeId(premiere.id);
      const max = Math.max(1, Math.trunc(Number(premiere.reliquat ?? premiere.quantiteCommandee) || 1));
      setQuantite(String(Math.min(1, max)));
    }
  }, [commandeId, commandes]);

  const deviseCommande = mode === 'ACHAT' ? commandeChoisie?.devise || 'XOF' : 'XOF';
  const deviseEtrangere = Boolean(deviseCommande && deviseCommande !== 'XOF');

  useEffect(() => {
    if (!modalOuvert || !deviseEtrangere || !deviseCommande) {
      setTauxSuggere(null);
      if (!deviseEtrangere) setTauxChange('');
      return;
    }
    const aLaDate = new Date().toISOString().slice(0, 10);
    let annule = false;
    void appeler<PageTauxChange>(
      `/api/v1/referentiels/devises/${encodeURIComponent(deviseCommande)}/taux?aLaDate=${aLaDate}&taille=1`,
      { entiteId },
    )
      .then((page) => {
        if (annule) return;
        const taux = page.donnees?.[0]?.taux;
        if (taux != null) {
          const texte = String(taux);
          setTauxSuggere(texte);
          setTauxChange((prev) => prev || texte);
        } else {
          setTauxSuggere(null);
        }
      })
      .catch(() => {
        if (!annule) setTauxSuggere(null);
      });
    return () => {
      annule = true;
    };
  }, [modalOuvert, deviseEtrangere, deviseCommande, entiteId, commandeId]);

  async function transition(id: string, version: number, action: 'soumission' | 'validation' | 'rejet') {
    setMessage(null);
    setEnCours(true);
    try {
      const piece = await appeler<PieceEntree>(`/api/v1/pieces-entree/${id}/${action}`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${version}"`,
        ...(action === 'rejet' ? { corps: { motif: 'Non conforme au contrôle' } } : {}),
      });
      if (action === 'validation' && piece.statut === 'VALIDEE') {
        const ids = piece.lignes.flatMap((l) => l.biensCreesIds ?? []);
        setMessage(
          ids.length > 0
            ? `Pièce validée (${piece.numero ?? ''}). ${ids.length} bien(s) créés en RECEPTIONNE — ouvrez Biens / Étiquetage.`
            : `Pièce validée (${piece.numero ?? piece.ordreEntreeNumero ?? ''}).`,
        );
      } else if (action === 'soumission') {
        setMessage('Pièce soumise — un autre profil doit valider (SoD : pas le même utilisateur).');
      } else {
        setMessage(`Action « ${action} » effectuée.`);
      }
      charger();
      setSelection(piece);
    } catch (erreur: unknown) {
      const texte = erreur instanceof ErreurApi ? erreur.message : 'Action refusée.';
      setMessage(
        /sod|séparation|initiateur|lui-même|valider/i.test(texte)
          ? `${texte} Astuce : connectez-vous avec un autre compte (ex. k.traore) pour valider.`
          : texte,
      );
    } finally {
      setEnCours(false);
    }
  }

  function confirmerRejet(p: PieceEntree) {
    const ref = p.numero ?? p.identifiantProvisoire ?? p.id;
    demander({
      titre: 'Confirmer le rejet',
      message: `Rejeter la pièce « ${ref} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Rejeter',
      onConfirmer: async () => {
        await transition(p.id, p.version, 'rejet');
      },
    });
  }

  function estInitiateur(piece: PieceEntree): boolean {
    return Boolean(piece.initiateurId && piece.initiateurId === utilisateurId);
  }

  function enAttenteValidation(piece: PieceEntree): boolean {
    return piece.statut === 'SOUMISE' || piece.statut === 'EN_VALIDATION';
  }

  /** Valideur ≠ initiateur (SoD) : l’envoyeur ne peut plus agir, la ligne est grisée. */
  function peutAgirSur(piece: PieceEntree): boolean {
    if (estInitiateur(piece)) return false;
    if (piece.statut === 'SOUMISE') return peutValider;
    if (piece.statut === 'EN_VALIDATION') return peutValiderValeur;
    return false;
  }

  async function creerPiece() {
    setMessage(null);
    setEnCours(true);
    const dateReception = new Date().toISOString().slice(0, 10);
    if (!localisationId) {
      setMessage('Choisissez un local de réception.');
      setEnCours(false);
      return;
    }
    let corps: Record<string, unknown>;
    if (mode === 'ACHAT') {
      const commande = commandes.find((c) => c.id === commandeId);
      const ligne = commande?.lignes.find((l) => l.id === ligneCommandeId) ?? commande?.lignes[0];
      if (!commande || !ligne) {
        setMessage('Choisissez une commande ouverte et une ligne.');
        setEnCours(false);
        return;
      }
      const devise = commande.devise || 'XOF';
      if (devise !== 'XOF' && !tauxChange.trim()) {
        setMessage(
          `Le taux de change ${devise}→XOF est obligatoire (saisissez-le ou créez un taux à la date).`,
        );
        setEnCours(false);
        return;
      }
      corps = {
        typePiece: 'PV_RECEPTION',
        commandeId: commande.id,
        dateReception,
        localisationReceptionId: localisationId,
        devise,
        ...(devise !== 'XOF' ? { tauxChange: tauxChange.trim() } : {}),
        lignes: [
          {
            ligneCommandeId: ligne.id,
            categorieId: ligne.categorieId,
            libelle: ligne.designation,
            quantiteRecue: quantiteEntiereSaisie(quantite),
            quantiteConforme: quantiteEntiereSaisie(quantite),
            prixUnitaireHt: ligne.prixUnitaireHt,
          },
        ],
      };
    } else if (mode === 'TRANSFERT_ENTRANT') {
      const bordereau = bordereaux.find((b) => b.id === bordereauId);
      if (!bordereau || !categorieId || !methodeEstimationId) {
        setMessage(
          'Bordereau reçu, catégorie et méthode d’estimation sont obligatoires pour un transfert entrant.',
        );
        setEnCours(false);
        return;
      }
      corps = {
        typePiece: 'BORDEREAU_TRANSFERT_ENTRANT',
        pieceMouvementOrigineId: bordereau.id,
        dateReception: bordereau.dateReception ?? dateReception,
        localisationReceptionId: localisationId,
        devise: 'XOF',
        ...(referenceActe ? { referenceActe } : {}),
        methodeEstimationId,
        dateActe: bordereau.dateEffet,
        lignes: [
          {
            categorieId,
            libelle,
            quantiteRecue: quantiteEntiereSaisie(quantite),
            quantiteConforme: quantiteEntiereSaisie(quantite),
            prixUnitaireHt: valeur,
          },
        ],
      };
    } else if (mode === 'DON') {
      if (!fournisseurId || !categorieId || !methodeEstimationId) {
        setMessage('Fournisseur, catégorie et méthode d’estimation sont obligatoires pour un don.');
        setEnCours(false);
        return;
      }
      corps = {
        typePiece: 'PV_ACCEPTATION_DON',
        modeEntree: 'DON',
        fournisseurId,
        dateReception,
        localisationReceptionId: localisationId,
        devise: 'XOF',
        referenceActe: referenceActe || `RAPPORT-${Date.now()}`,
        methodeEstimationId,
        dateActe: dateReception,
        lignes: [
          {
            categorieId,
            libelle,
            quantiteRecue: quantiteEntiereSaisie(quantite),
            quantiteConforme: quantiteEntiereSaisie(quantite),
            prixUnitaireHt: valeur,
          },
        ],
      };
    } else {
      if (!fournisseurId || !categorieId) {
        setMessage('Fournisseur et catégorie sont obligatoires.');
        setEnCours(false);
        return;
      }
      corps = {
        typePiece: 'CONVENTION_MISE_A_DISPOSITION',
        fournisseurId,
        dateReception,
        localisationReceptionId: localisationId,
        devise: 'XOF',
        referenceActe: referenceActe || `CONV-${Date.now()}`,
        lignes: [
          {
            categorieId,
            libelle,
            quantiteRecue: quantiteEntiereSaisie(quantite),
            quantiteConforme: quantiteEntiereSaisie(quantite),
            prixUnitaireHt: valeur,
          },
        ],
      };
    }

    try {
      const piece = await appeler<PieceEntree>('/api/v1/pieces-entree', {
        entiteId,
        method: 'POST',
        corps,
      });
      setQuantite('1');
      setReferenceActe('');
      setTauxChange('');
      setTauxSuggere(null);
      setModalOuvert(false);
      setMessage('Brouillon créé. Soumettez puis faites valider par un autre profil (SoD).');
      charger();
      setSelection(piece);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    } finally {
      setEnCours(false);
    }
  }

  const ouvertes = commandes.filter((c) => ['OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE'].includes(c.statut));

  const modeValideur = peutValider && !peutCreer;
  const aValider = pieces.filter((p) => p.statut === 'SOUMISE' || p.statut === 'EN_VALIDATION');
  const autresPieces = pieces.filter((p) => p.statut !== 'SOUMISE' && p.statut !== 'EN_VALIDATION');
  const piecesAffichees = modeValideur ? [...aValider, ...autresPieces] : pieces;

  function rendreLigne(p: PieceEntree) {
    const enAttente = enAttenteValidation(p);
    const coteEnvoyeur = enAttente && estInitiateur(p);
    const aTraiter = enAttente && peutAgirSur(p);
    return (
      <tr
        key={p.id}
        style={{ cursor: 'pointer' }}
        className={
          [
            selection?.id === p.id ? 'selectionnee' : undefined,
            aTraiter ? 'ligne-a-valider' : undefined,
            coteEnvoyeur ? 'ligne-en-attente' : undefined,
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
        onClick={() => setSelection(p)}
      >
        <td>
          <code>{p.numero ?? p.identifiantProvisoire ?? p.id.slice(0, 8)}</code>
          {p.ordreEntreeNumero ? <span className="etat"> · {p.ordreEntreeNumero}</span> : null}
        </td>
        <td>{LIBELLE_MODE[p.modeEntree ?? ''] ?? p.modeEntree ?? p.typePiece}</td>
        <td>{p.commandeId ? libelleCommande(p.commandeId) : '—'}</td>
        <td>{libelleLocal(p.localisationReceptionId)}</td>
        <td>
          <span
            className={`badge${
              coteEnvoyeur ? ' badge-attente' : aTraiter ? ' badge-a-traiter' : enAttente ? ' badge-warn' : ''
            }`}
          >
            {coteEnvoyeur ? 'En attente' : aTraiter ? 'À valider' : (LIBELLE_STATUT[p.statut] ?? p.statut)}
          </span>
        </td>
        <td>{p.dateReception}</td>
        <td>{p.lignes?.length ?? 0}</td>
        <td className="col-actions" onClick={(e) => e.stopPropagation()}>
          <div className="org-actions" role="group" aria-label={`Actions ${p.numero ?? p.id}`}>
            <BoutonIcone action="voir" title="Détail" onClick={() => setSelection(p)} />
            {peutCreer && p.statut === 'BROUILLON' && (
              <BoutonIcone
                action="ouvrir"
                title="Soumettre"
                disabled={enCours}
                onClick={() => void transition(p.id, p.version, 'soumission')}
              />
            )}
            {peutAgirSur(p) && (
              <BoutonIcone
                action="valider"
                title={p.statut === 'EN_VALIDATION' ? 'Valider la valeur' : 'Valider'}
                disabled={enCours}
                onClick={() => void transition(p.id, p.version, 'validation')}
              />
            )}
            {p.statut === 'SOUMISE' && peutAgirSur(p) && (
              <BoutonIcone
                action="supprimer"
                title="Rejeter"
                disabled={enCours}
                onClick={() => confirmerRejet(p)}
              />
            )}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>{modeValideur ? 'Validation des réceptions' : 'Réceptions / entrées'}</h1>
            <p>
              {modeValideur ? (
                <>Contrôle et décision sur les PV soumis — séparation des tâches.</>
              ) : (
                <>
                  Naissance du bien : brouillon → soumission → validation → fiches en <code>RECEPTIONNE</code>
                  .
                </>
              )}
            </p>
            <span className={`role-pill ${modeValideur ? 'role-pill-valideur' : 'role-pill-gestionnaire'}`}>
              {modeValideur ? 'Profil valideur' : 'Profil gestionnaire'}
            </span>
          </div>
          {peutCreer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvelle pièce"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {modeValideur && aValider.length > 0 && (
            <div className="bandeau-statut bandeau-statut-action" style={{ marginBottom: '0.85rem' }}>
              <div>
                <strong>File d’attente</strong>
                {aValider.length} pièce(s) à contrôler — Valider ou Rejeter.
              </div>
            </div>
          )}
          {!modeValideur && pieces.some((p) => enAttenteValidation(p) && estInitiateur(p)) && (
            <div className="bandeau-statut bandeau-statut-attente" style={{ marginBottom: '0.85rem' }}>
              <div>
                <strong>Soumissions en cours</strong>
                Vos PV soumis sont en lecture seule jusqu’à la décision du valideur.
              </div>
            </div>
          )}

          {pieces.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune pièce</strong>
              <span>
                {modeValideur
                  ? 'Aucune réception à valider pour le moment.'
                  : 'Créez d’abord une commande (achat), puis un PV de réception — ou une entrée hors achat (don / mise à disposition).'}
              </span>
              {peutCreer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvelle pièce"
                  onClick={() => setModalOuvert(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Mode</th>
                    <th>Commande</th>
                    <th>Local</th>
                    <th>Statut</th>
                    <th>Réception</th>
                    <th>Lignes</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>{piecesAffichees.map((p) => rendreLigne(p))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {selection && (
        <div
          className={[
            'ak-card',
            enAttenteValidation(selection) && estInitiateur(selection) ? 'fiche-en-attente' : undefined,
            enAttenteValidation(selection) && peutAgirSur(selection) ? 'fiche-a-traiter' : undefined,
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ marginTop: '1rem' }}
        >
          <div className="ak-card-header">
            <div>
              <h2>
                <code>{selection.numero ?? selection.identifiantProvisoire ?? selection.id.slice(0, 8)}</code>{' '}
                <span
                  className={`badge${
                    enAttenteValidation(selection) && estInitiateur(selection)
                      ? ' badge-attente'
                      : enAttenteValidation(selection) && peutAgirSur(selection)
                        ? ' badge-a-traiter'
                        : enAttenteValidation(selection)
                          ? ' badge-warn'
                          : ''
                  }`}
                >
                  {enAttenteValidation(selection) && estInitiateur(selection)
                    ? 'En attente'
                    : enAttenteValidation(selection) && peutAgirSur(selection)
                      ? 'À valider'
                      : (LIBELLE_STATUT[selection.statut] ?? selection.statut)}
                </span>
              </h2>
              <p>
                {LIBELLE_MODE[selection.modeEntree ?? ''] ?? selection.typePiece}
                {selection.commandeId ? ` · commande ${libelleCommande(selection.commandeId)}` : ''}
                {` · ${libelleLocal(selection.localisationReceptionId)}`}
                {selection.ordreEntreeNumero ? ` · ordre ${selection.ordreEntreeNumero}` : ''}
              </p>
              {enAttenteValidation(selection) && estInitiateur(selection) && (
                <div className="bandeau-statut bandeau-statut-attente">
                  <div>
                    <strong>Lecture seule</strong>
                    Soumise au valideur — aucune modification possible de votre côté.
                  </div>
                </div>
              )}
              {enAttenteValidation(selection) && peutAgirSur(selection) && (
                <div className="bandeau-statut bandeau-statut-action">
                  <div>
                    <strong>Décision requise</strong>
                    Contrôlez les lignes puis validez ou rejetez cette réception.
                  </div>
                </div>
              )}
            </div>
            {peutAgirSur(selection) && (
              <div className="org-actions">
                <BoutonIcone
                  action="valider"
                  avecLibelle
                  libelle={selection.statut === 'EN_VALIDATION' ? 'Valider la valeur' : 'Valider'}
                  disabled={enCours}
                  onClick={() => void transition(selection.id, selection.version, 'validation')}
                />
                {selection.statut === 'SOUMISE' && (
                  <BoutonIcone
                    action="supprimer"
                    avecLibelle
                    libelle="Rejeter"
                    disabled={enCours}
                    onClick={() => confirmerRejet(selection)}
                  />
                )}
              </div>
            )}
          </div>
          <div className="ak-card-body">
            <dl className="fiche-dl">
              <div>
                <dt>Fournisseur / tiers</dt>
                <dd>{libelleFournisseur(selection.fournisseurId)}</dd>
              </div>
              <div>
                <dt>Date réception</dt>
                <dd>{selection.dateReception}</dd>
              </div>
              <div>
                <dt>Devise</dt>
                <dd>{selection.devise ?? 'XOF'}</dd>
              </div>
              {selection.devise && selection.devise !== 'XOF' && (
                <div>
                  <dt>Taux de change</dt>
                  <dd>
                    {selection.tauxChange ?? '—'} ({selection.devise}→XOF)
                  </dd>
                </div>
              )}
            </dl>

            <h3 style={{ marginTop: '1rem' }}>Lignes → biens</h3>
            <table className="tableau tableau-hover">
              <thead>
                <tr>
                  <th>Libellé</th>
                  <th>Catégorie</th>
                  <th>Qté conforme</th>
                  <th>Prix HT</th>
                  <th>Biens créés</th>
                </tr>
              </thead>
              <tbody>
                {(selection.lignes ?? []).map((l, i) => (
                  <tr key={l.id ?? i}>
                    <td>{l.libelle}</td>
                    <td>{libelleCategorie(l.categorieId)}</td>
                    <td>{qte(l.quantiteConforme)}</td>
                    <td>
                      {l.prixUnitaireHt} {selection.devise}
                    </td>
                    <td>
                      {(l.biensCreesIds ?? []).length > 0 ? (
                        <span className="badge badge-ok">{(l.biensCreesIds ?? []).length} bien(s)</span>
                      ) : selection.statut === 'VALIDEE' ? (
                        '—'
                      ) : (
                        <span className="etat">Après validation</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {selection.statut === 'BROUILLON' && (
              <p className="etat" style={{ marginTop: '1rem' }}>
                Étape suivante : <strong>Soumettre</strong>, puis valider avec un <em>autre</em> compte
                (séparation des tâches).
              </p>
            )}
            {selection.statut === 'VALIDEE' && (
              <p className="etat" style={{ marginTop: '1rem' }}>
                Les biens sont dans la rubrique <strong>Biens</strong> (filtre statut <code>RECEPTIONNE</code>
                ), prêts pour l’étiquetage puis l’affectation.
              </p>
            )}
          </div>
        </div>
      )}

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvelle pièce d’entrée"
        sousTitre="Réception achat, don ou mise à disposition"
        largeur="lg"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void creerPiece();
          }}
        >
          <label>
            Mode
            <select value={mode} onChange={(e) => setMode(e.target.value as ModeFormulaire)}>
              <option value="ACHAT">Achat (PV de réception sur commande)</option>
              <option value="DON">Don</option>
              <option value="MISE_A_DISPOSITION">Mise à disposition</option>
              <option value="TRANSFERT_ENTRANT">Transfert entrant (inter-entités du groupe)</option>
            </select>
          </label>

          <label>
            Local de réception
            <select value={localisationId} onChange={(e) => setLocalisationId(e.target.value)} required>
              {locaux.length === 0 && <option value="">Aucun local</option>}
              {locaux.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.libelle || l.code}
                </option>
              ))}
            </select>
          </label>

          {mode === 'ACHAT' ? (
            <>
              <label>
                Commande ouverte
                <select
                  value={commandeId}
                  onChange={(e) => {
                    setCommandeId(e.target.value);
                    const c = ouvertes.find((x) => x.id === e.target.value);
                    setLigneCommandeId(c?.lignes[0]?.id ?? '');
                  }}
                  required
                >
                  {ouvertes.length === 0 && <option value="">Aucune commande ouverte</option>}
                  {ouvertes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numero} · {c.devise || 'XOF'} · {libelleFournisseur(c.fournisseurId)} · reliquat{' '}
                      {qte(c.lignes[0]?.reliquat ?? c.lignes[0]?.quantiteCommandee)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Ligne à réceptionner
                <select value={ligneCommandeId} onChange={(e) => setLigneCommandeId(e.target.value)} required>
                  {lignesCommande.length === 0 && <option value="">Aucune ligne</option>}
                  {(lignesCommande.length > 0 ? lignesCommande : (commandeChoisie?.lignes ?? [])).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.designation} · reliquat {qte(l.reliquat ?? l.quantiteCommandee)} ·{' '}
                      {libelleCategorie(l.categorieId)}
                    </option>
                  ))}
                </select>
              </label>
              {deviseEtrangere && (
                <label>
                  Taux {deviseCommande}→XOF
                  <input
                    value={tauxChange}
                    onChange={(e) => setTauxChange(e.target.value)}
                    placeholder={tauxSuggere ?? 'Ex. 655.957'}
                    required
                  />
                  <span className="etat" style={{ display: 'block', marginTop: '0.35rem' }}>
                    {tauxSuggere
                      ? `Taux référentiel à la date de réception : ${tauxSuggere} (modifiable).`
                      : 'Aucun taux à la date — saisissez le taux ou créez-le dans Listes & taux.'}
                  </span>
                </label>
              )}
            </>
          ) : (
            <>
              {mode === 'TRANSFERT_ENTRANT' ? (
                <label>
                  Bordereau de transfert reçu
                  <select value={bordereauId} onChange={(e) => setBordereauId(e.target.value)} required>
                    {bordereaux.length === 0 && (
                      <option value="">Aucun bordereau inter-entités à reprendre</option>
                    )}
                    {bordereaux.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.numero ?? b.id.slice(0, 8)} · {b.nombreBiens} bien(s) · expédié le{' '}
                        {new Date(`${b.dateEffet}T00:00:00`).toLocaleDateString('fr-FR')}
                      </option>
                    ))}
                  </select>
                  <span className="etat" style={{ display: 'block', marginTop: '0.35rem' }}>
                    La valeur d’entrée saisie sert à éliminer la marge interne en consolidation de groupe.
                  </span>
                </label>
              ) : (
                <label>
                  Fournisseur / donateur
                  <select value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)} required>
                    {fournisseurs.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.raisonSociale}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Catégorie
                <select value={categorieId} onChange={(e) => setCategorieId(e.target.value)} required>
                  {categoriesFeuille.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.libelle || c.code}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Libellé
                <input
                  value={libelle}
                  onChange={(e) => setLibelle(e.target.value)}
                  maxLength={150}
                  required
                />
              </label>
              <label>
                Valeur unitaire HT
                <input value={valeur} onChange={(e) => setValeur(e.target.value)} required />
              </label>
              <label>
                Référence d’acte / justificatif
                <input
                  value={referenceActe}
                  onChange={(e) => setReferenceActe(e.target.value)}
                  maxLength={100}
                />
              </label>
              {(mode === 'DON' || mode === 'TRANSFERT_ENTRANT') && (
                <label>
                  Méthode d’estimation
                  <select
                    value={methodeEstimationId}
                    onChange={(e) => setMethodeEstimationId(e.target.value)}
                    required
                  >
                    {methodes.length === 0 && (
                      <option value="b1000000-0000-0000-0000-000000000001">Valeur vénale</option>
                    )}
                    {methodes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.libelle}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}

          <label>
            Quantité conforme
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

          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle={enCours ? 'Enregistrement…' : 'Enregistrer le brouillon'}
              type="submit"
              disabled={
                enCours ||
                (mode === 'ACHAT' && ouvertes.length === 0) ||
                (mode === 'TRANSFERT_ENTRANT' && bordereaux.length === 0)
              }
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
