import { useCallback, useEffect, useState } from 'react';

import { appeler, deposerFichier, ErreurApi, type Document, type PageDocument } from './api.js';
import { BoutonIcone } from './icones.js';
import { Trait } from './trait.js';

const MIMES_IMAGE = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Vignette d'une photo : récupère le fichier (en-tête d'entité requis, donc pas de <img src> direct). */
function Vignette({
  entiteId,
  document: d,
  onSupprimer,
}: {
  entiteId: string;
  document: Document;
  onSupprimer?: (() => void) | undefined;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [perdue, setPerdue] = useState(false);

  useEffect(() => {
    let objetUrl: string | null = null;
    let annule = false;
    void fetch(`/api/v1/documents/${d.id}/fichier`, {
      headers: { 'x-entite-id': entiteId, accept: d.typeMime },
    })
      .then(async (r) => {
        if (annule) return;
        if (!r.ok) {
          setPerdue(true);
          return;
        }
        objetUrl = URL.createObjectURL(await r.blob());
        setUrl(objetUrl);
      })
      .catch(() => {
        if (!annule) setPerdue(true);
      });
    return () => {
      annule = true;
      if (objetUrl) URL.revokeObjectURL(objetUrl);
    };
  }, [entiteId, d.id, d.typeMime]);

  return (
    <figure className="vignette-photo">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={d.titre ?? d.nomFichier} loading="lazy" />
        </a>
      ) : perdue ? (
        <div className="vignette-photo-perdue" role="img" aria-label="Photo indisponible">
          Photo indisponible : déposez-la à nouveau.
        </div>
      ) : (
        <div className="vignette-photo-chargement" aria-hidden="true" />
      )}
      <figcaption>
        <span>{d.titre ?? d.nomFichier}</span>
        {onSupprimer && (
          <BoutonIcone
            action="supprimer"
            libelle={`Supprimer la photo ${d.titre ?? d.nomFichier}`}
            title="Supprimer cette photo"
            className="vignette-supprimer"
            onClick={onSupprimer}
          />
        )}
      </figcaption>
    </figure>
  );
}

/** Galerie photos d'un bien : dépôt et consultation (stockées comme document de type PHOTO). */
/** Petite photo d'un bien dans un tableau (rien si le bien n'a pas de photo ou si elle est perdue). */
export function MiniaturePhoto({
  entiteId,
  documentId,
  alt,
  className = 'miniature-bien',
}: {
  entiteId: string;
  documentId?: string | null;
  alt: string;
  /** Autre présentation (ex. photo agrandie) ; par défaut, la miniature des tableaux. */
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [echec, setEchec] = useState(false);

  useEffect(() => {
    setUrl(null);
    setEchec(false);
    if (!documentId) return;
    let objetUrl: string | null = null;
    let annule = false;
    void fetch(`/api/v1/documents/${documentId}/fichier`, { headers: { 'x-entite-id': entiteId } })
      .then(async (r) => {
        if (annule) return;
        if (!r.ok) {
          setEchec(true);
          return;
        }
        objetUrl = URL.createObjectURL(await r.blob());
        if (annule) URL.revokeObjectURL(objetUrl);
        else setUrl(objetUrl);
      })
      .catch(() => {
        if (!annule) setEchec(true);
      });
    return () => {
      annule = true;
      if (objetUrl) URL.revokeObjectURL(objetUrl);
    };
  }, [entiteId, documentId]);

  if (url) return <img className={className} src={url} alt={alt} />;
  return (
    <span
      className={`${className} miniature-bien-vide${documentId && !echec ? ' miniature-bien-chargement' : ''}`}
      aria-hidden="true"
    >
      {!documentId || echec ? <Trait nom="camera" /> : ''}
    </span>
  );
}

export function PhotosBien({
  entiteId,
  bienId,
  peutGerer,
  onModifie,
}: {
  entiteId: string;
  bienId: string;
  peutGerer: boolean;
  /** Appelé après l'ajout d'une photo (la fiche recalcule son parcours). */
  onModifie?: () => void;
}) {
  const [photos, setPhotos] = useState<Document[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const page = await appeler<PageDocument>(`/api/v1/biens/${bienId}/documents?taille=100`, { entiteId });
    setPhotos(((page.donnees ?? []) as Document[]).filter((d) => d.typeMime.startsWith('image/')));
  }, [entiteId, bienId]);

  useEffect(() => {
    void charger().catch(() => setPhotos([]));
  }, [charger]);

  async function ajouter(fichier: File | null) {
    if (!fichier) return;
    if (!MIMES_IMAGE.has(fichier.type)) {
      setMessage('Formats acceptés : JPEG, PNG, WEBP.');
      return;
    }
    setMessage(null);
    setEnCours(true);
    try {
      await deposerFichier<Document>('/api/v1/documents', {
        entiteId,
        method: 'POST',
        fichier,
        champs: { objetType: 'BIEN', objetId: bienId, typeDocument: 'PHOTO', titre: fichier.name },
      });
      await charger();
      onModifie?.();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Dépôt refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function supprimer(photo: Document) {
    if (!window.confirm(`Supprimer la photo « ${photo.titre ?? photo.nomFichier} » ?`)) return;
    setMessage(null);
    try {
      await appeler(`/api/v1/documents/${photo.id}`, { entiteId, method: 'DELETE' });
      await charger();
      onModifie?.();
      setMessage('Photo supprimée.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Suppression impossible.');
    }
  }

  return (
    <section className="fiche-section" aria-label="Photos du bien">
      <h3>Photos</h3>
      {message && <p className="etat">{message}</p>}
      {photos.length === 0 ? (
        <p className="etat">Aucune photo. Ajoutez une image pour illustrer la fiche du bien.</p>
      ) : (
        <div className="galerie-photos">
          {photos.map((p) => (
            <Vignette
              key={p.id}
              entiteId={entiteId}
              document={p}
              onSupprimer={peutGerer ? () => void supprimer(p) : undefined}
            />
          ))}
        </div>
      )}
      {peutGerer && (
        <form
          className="formulaire"
          style={{ marginTop: '1rem', maxWidth: 'none' }}
          onSubmit={(ev) => {
            ev.preventDefault();
            const input = (ev.target as HTMLFormElement).elements.namedItem('photo') as HTMLInputElement;
            void ajouter(input.files?.[0] ?? null);
            input.value = '';
          }}
        >
          <label>
            Ajouter une photo (JPEG, PNG, WEBP)
            <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required />
          </label>
          <BoutonIcone
            action="photo"
            avecLibelle
            libelle="Ajouter la photo"
            type="submit"
            disabled={enCours}
          />
        </form>
      )}
    </section>
  );
}
