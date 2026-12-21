import { useCallback, useEffect, useState } from 'react';

import { appeler, deposerFichier, ErreurApi, type Document, type PageDocument } from './api.js';
import { BoutonIcone } from './icones.js';

const MIMES_IMAGE = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Vignette d'une photo : récupère le fichier (en-tête d'entité requis, donc pas de <img src> direct). */
function Vignette({ entiteId, document: d }: { entiteId: string; document: Document }) {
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
      <figcaption>{d.titre ?? d.nomFichier}</figcaption>
    </figure>
  );
}

/** Galerie photos d'un bien : dépôt et consultation (stockées comme document de type PHOTO). */
export function PhotosBien({
  entiteId,
  bienId,
  peutGerer,
}: {
  entiteId: string;
  bienId: string;
  peutGerer: boolean;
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
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Dépôt refusé.');
    } finally {
      setEnCours(false);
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
            <Vignette key={p.id} entiteId={entiteId} document={p} />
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
