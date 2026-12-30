import { useEffect, useRef, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

/** Plus grand côté du logo enregistré : net à l'impression, léger dans chaque document. */
const COTE_MAX = 600;
const POIDS_MAX = 600 * 1024;

/**
 * Remet l'image choisie au bon format : redimensionnée, en PNG (fond transparent gardé), ou en
 * JPEG si le PNG reste trop lourd (photo). Le serveur revérifie le type et le poids.
 */
async function preparerLogo(fichier: File): Promise<string> {
  const url = URL.createObjectURL(fichier);
  try {
    const image = await new Promise<HTMLImageElement>((resoudre, rejeter) => {
      const img = new Image();
      img.onload = () => resoudre(img);
      img.onerror = () => rejeter(new Error('illisible'));
      img.src = url;
    });
    const echelle = Math.min(1, COTE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * echelle));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * echelle));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('illisible');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (png.length * 0.75 <= POIDS_MAX) return png;
    // Photo lourde : fond blanc puis JPEG.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Logo de l'organisation (Paramètres), imprimé en tête des documents. */
export function ReglageLogo({ entiteId }: { entiteId: string }) {
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLogo(undefined);
    void appeler<{ image: string | null }>('/api/v1/organisation/logo', { entiteId })
      .then((r) => setLogo(r.image))
      .catch(() => setLogo(null));
  }, [entiteId]);

  async function choisir(fichier: File | undefined) {
    if (!fichier) return;
    setMessage(null);
    if (!/^image\/(png|jpeg|webp|gif|bmp|svg\+xml)$/.test(fichier.type)) {
      setMessage('Choisissez une image (PNG ou JPEG de préférence).');
      return;
    }
    setEnCours(true);
    try {
      const image = await preparerLogo(fichier);
      const r = await appeler<{ image: string | null }>('/api/v1/organisation/logo', {
        entiteId,
        method: 'PUT',
        corps: { image },
      });
      setLogo(r.image);
      setMessage('Logo enregistré : il apparaît désormais sur vos documents imprimés.');
    } catch (e: unknown) {
      setMessage(
        e instanceof ErreurApi
          ? e.message
          : 'Cette image n’a pas pu être lue. Essayez un fichier PNG ou JPEG.',
      );
    } finally {
      setEnCours(false);
      if (champ.current) champ.current.value = '';
    }
  }

  async function retirer() {
    setEnCours(true);
    setMessage(null);
    try {
      await appeler<void>('/api/v1/organisation/logo', { entiteId, method: 'DELETE' });
      setLogo(null);
      setMessage('Logo retiré.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Le logo n’a pas pu être retiré.');
    } finally {
      setEnCours(false);
    }
  }

  if (logo === undefined) return null;
  return (
    <section className="rubrique-groupe reglage-logo">
      <h2>Logo de l’organisation</h2>
      <AlerteFlash message={message} />
      <div className="reglage-logo-corps">
        <div className={`reglage-logo-apercu${logo ? '' : ' vide'}`}>
          {logo ? <img src={logo} alt="Logo actuel de l’organisation" /> : <span>Aucun logo</span>}
        </div>
        <div className="reglage-logo-texte">
          <p>
            Il s’imprime en tête de vos documents : liste des biens, procès-verbaux, bons, états PDF et
            étiquettes.
          </p>
          <div className="reglage-logo-actions">
            <label className={`bouton bouton-primaire${enCours ? ' desactive' : ''}`}>
              {logo ? 'Changer le logo' : 'Ajouter un logo'}
              <input
                ref={champ}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={enCours}
                onChange={(e) => void choisir(e.target.files?.[0])}
              />
            </label>
            {logo && (
              <button
                type="button"
                className="bouton bouton-secondaire"
                disabled={enCours}
                onClick={() => void retirer()}
              >
                Retirer
              </button>
            )}
          </div>
          <small>PNG ou JPEG. Un fond transparent rend mieux. L’image est réduite automatiquement.</small>
        </div>
      </div>
    </section>
  );
}
