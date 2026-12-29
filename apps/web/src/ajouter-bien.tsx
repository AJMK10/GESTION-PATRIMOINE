import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  appeler,
  deposerFichier,
  ErreurApi,
  type BienAjoute,
  type Categorie,
  type Document,
  type Localisation,
  type PageCategorie,
  type PageLocalisation,
} from './api.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGererLieux: boolean;
  peutDeposerPhoto: boolean;
  peutImprimer: boolean;
  peutAffecter: boolean;
  peutReceptionner: boolean;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
}

const NOUVEAU_LIEU = 'nouveau';

function aujourdhui(): string {
  return new Date().toLocaleDateString('fr-CA');
}

/** Ajouter un bien en une page : code et amortissement sont déduits de la catégorie. */
export function AjouterBien({
  entiteId,
  peutGererLieux,
  peutDeposerPhoto,
  peutImprimer,
  peutReceptionner,
  onNaviguer,
}: Proprietes) {
  const [categories, setCategories] = useState<Categorie[] | null>(null);
  const [lieux, setLieux] = useState<Localisation[] | null>(null);
  const [libelle, setLibelle] = useState('');
  const [codeClient, setCodeClient] = useState('');
  const [categorieId, setCategorieId] = useState('');
  const [lieuId, setLieuId] = useState('');
  const [nouveauLieu, setNouveauLieu] = useState('');
  const [valeur, setValeur] = useState('');
  const [date, setDate] = useState(aujourdhui);
  const [photo, setPhoto] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [cle, setCle] = useState(() => crypto.randomUUID());
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ajoute, setAjoute] = useState<{ bien: BienAjoute; photoRefusee: boolean } | null>(null);

  const charger = useCallback(async () => {
    try {
      const [cats, locs] = await Promise.all([
        appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
        appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
          entiteId,
        }),
      ]);
      const locaux = (locs.donnees ?? []) as Localisation[];
      setCategories(((cats.donnees ?? []) as Categorie[]).filter((c) => c.niveau === 'CATEGORIE'));
      setLieux(locaux);
      setLieuId((l) => l || locaux[0]?.id || (peutGererLieux ? NOUVEAU_LIEU : ''));
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Impossible de charger le formulaire.');
    }
  }, [entiteId, peutGererLieux]);

  useEffect(() => {
    void charger();
  }, [charger]);

  useEffect(() => {
    if (!photo) {
      setApercu(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setApercu(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setMessage(null);
    try {
      let localisationId = lieuId;
      if (lieuId === NOUVEAU_LIEU) {
        const lieu = await appeler<Localisation>('/api/v1/demarrage/lieux', {
          entiteId,
          method: 'POST',
          corps: { libelle: nouveauLieu.trim() },
        });
        // Le lieu existe désormais : un nouvel essai ne doit pas le créer une seconde fois.
        setLieux((liste) => [...(liste ?? []), lieu]);
        setLieuId(lieu.id);
        setNouveauLieu('');
        localisationId = lieu.id;
      }
      const montant = valeur.replace(/\s/g, '').replace(',', '.');
      const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', {
        entiteId,
        method: 'POST',
        cleIdempotence: cle,
        corps: {
          libelle: libelle.trim(),
          ...(codeClient.trim() ? { codeBien: codeClient.trim() } : {}),
          categorieId,
          localisationId,
          ...(montant ? { valeur: montant } : {}),
          date,
        },
      });
      let photoRefusee = false;
      if (photo) {
        try {
          await deposerFichier<Document>('/api/v1/documents', {
            entiteId,
            method: 'POST',
            fichier: photo,
            champs: { objetType: 'BIEN', objetId: bien.id, typeDocument: 'PHOTO' },
          });
        } catch {
          photoRefusee = true;
        }
      }
      setAjoute({ bien, photoRefusee });
    } catch (err: unknown) {
      // Clé neuve : l'essai suivant peut porter sur des valeurs corrigées.
      setCle(crypto.randomUUID());
      setMessage(err instanceof ErreurApi ? err.message : 'Le bien n’a pas pu être ajouté.');
    } finally {
      setEnCours(false);
    }
  }

  /** Catégorie, lieu et date sont gardés : on saisit souvent plusieurs biens semblables. */
  function ajouterUnAutre() {
    setAjoute(null);
    setLibelle('');
    setCodeClient('');
    setValeur('');
    setPhoto(null);
    setCle(crypto.randomUUID());
  }

  if (ajoute) {
    const { bien, photoRefusee } = ajoute;
    return (
      <section className="simple-page">
        <div className="simple-succes">
          <span className="simple-coche" aria-hidden>
            ✓
          </span>
          <h1>« {bien.libelle} » est enregistré</h1>
          <p>
            Son code est <strong>{bien.codeBien}</strong>.{' '}
            {bien.aValoriser
              ? 'Sa valeur reste à renseigner : l’amortissement commencera ensuite.'
              : 'Son amortissement est calculé d’après sa catégorie.'}
          </p>
          {photoRefusee && (
            <p className="alerte">
              La photo n’a pas pu être enregistrée : ajoutez-la depuis la fiche du bien, onglet Photos, avant
              de l’étiqueter.
            </p>
          )}
          <p>
            <strong>Étape suivante :</strong>{' '}
            {photoRefusee
              ? 'ajouter sa photo, puis imprimer et confirmer son étiquette.'
              : 'imprimer son étiquette, la coller, puis la confirmer. Vous pourrez ensuite l’affecter.'}
          </p>
          <div className="simple-suite">
            <button type="button" className="bouton" onClick={ajouterUnAutre}>
              Ajouter un autre bien
            </button>
            {peutImprimer && (
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('etiquetage')}
              >
                Imprimer son étiquette
              </button>
            )}
            {photoRefusee && (
              <button
                type="button"
                className="bouton"
                onClick={() => onNaviguer('biens', { bienId: bien.id, onglet: 'photos' })}
              >
                Ajouter sa photo
              </button>
            )}
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => onNaviguer('biens', { bienId: bien.id })}
            >
              Voir sa fiche
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="simple-page">
      <header className="simple-entete">
        <h1>Ajouter un bien</h1>
        <p>Pour un bien que vous avez déjà. Son code et son amortissement sont remplis automatiquement.</p>
      </header>
      <AlerteFlash message={message} />
      {categories && categories.length === 0 ? (
        <div className="empty-state">
          <strong>Aucune catégorie</strong>
          <span>Créez d’abord une catégorie de biens dans Paramètres.</span>
        </div>
      ) : (
        <form className="simple-formulaire" onSubmit={(e) => void enregistrer(e)}>
          <label className="simple-champ large" data-visite="bien-nom">
            <span className="simple-libelle">Nom du bien</span>
            <input
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={150}
              placeholder="Ex. Ordinateur portable HP"
              required
              autoFocus
            />
          </label>
          <label className="simple-champ">
            <span className="simple-libelle">Votre code (facultatif)</span>
            <input
              value={codeClient}
              onChange={(e) => setCodeClient(e.target.value)}
              maxLength={60}
              placeholder="Ex. INV-0045 — sinon SIGP le crée"
            />
          </label>
          <label className="simple-champ" data-visite="bien-categorie">
            <span className="simple-libelle">Catégorie</span>
            <select value={categorieId} onChange={(e) => setCategorieId(e.target.value)} required>
              <option value="">Choisir…</option>
              {(categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.libelle}
                </option>
              ))}
            </select>
          </label>
          <label className="simple-champ" data-visite="bien-lieu">
            <span className="simple-libelle">Lieu</span>
            <select value={lieuId} onChange={(e) => setLieuId(e.target.value)} required>
              {!lieuId && <option value="">Choisir…</option>}
              {(lieux ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.libelle}
                </option>
              ))}
              {peutGererLieux && <option value={NOUVEAU_LIEU}>+ Nouveau lieu…</option>}
            </select>
          </label>
          {lieuId === NOUVEAU_LIEU && (
            <label className="simple-champ large">
              <span className="simple-libelle">Nom du nouveau lieu</span>
              <input
                value={nouveauLieu}
                onChange={(e) => setNouveauLieu(e.target.value)}
                maxLength={150}
                placeholder="Ex. Bureau comptabilité"
                required
              />
            </label>
          )}
          <label className="simple-champ" data-visite="bien-achat">
            <span className="simple-libelle">Valeur d’achat (FCFA)</span>
            <input
              value={valeur}
              onChange={(e) => setValeur(e.target.value)}
              inputMode="decimal"
              pattern="[0-9\s]{1,20}([.,][0-9]{1,2})?"
              title="Un montant en chiffres, par exemple 350 000"
              placeholder="Ex. 350 000"
            />
            <small>Laissez vide si vous ne la connaissez pas.</small>
          </label>
          <label className="simple-champ">
            <span className="simple-libelle">Date d’achat</span>
            <input
              type="date"
              value={date}
              max={aujourdhui()}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <small>Une date approximative suffit.</small>
          </label>
          {peutDeposerPhoto && (
            <div className="simple-champ large" data-visite="bien-photo">
              <span className="simple-libelle">Photo (obligatoire)</span>
              <div className="simple-photo">
                {apercu && <img src={apercu} alt="Aperçu de la photo du bien" />}
                <label className="bouton bouton-secondaire">
                  {photo ? 'Changer la photo' : 'Choisir une photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
                  />
                </label>
                {photo && (
                  <button type="button" className="bouton bouton-secondaire" onClick={() => setPhoto(null)}>
                    Retirer
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="simple-valider large" data-visite="bien-enregistrer">
            <button
              type="submit"
              className="bouton"
              disabled={enCours || !categories || !lieux || (peutDeposerPhoto && !photo)}
            >
              {enCours ? 'Enregistrement…' : 'Enregistrer le bien'}
            </button>
            {peutDeposerPhoto && !photo && (
              <small>Ajoutez une photo du bien : elle est obligatoire avant l’étiquetage.</small>
            )}
          </div>
          {peutReceptionner && (
            <p className="simple-note large">
              Vous venez d’acheter ce bien et voulez enregistrer la facture du fournisseur ?{' '}
              <button type="button" className="lien" onClick={() => onNaviguer('pieces-entree')}>
                Passez par Réceptions
              </button>
            </p>
          )}
        </form>
      )}
    </section>
  );
}
