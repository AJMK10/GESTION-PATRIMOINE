/** Redimensionne une image en JPEG (plus grand côté : `cote` px). Rend le fichier tel quel si impossible. */
export async function reduireImage(fichier: Blob, cote = 1600, qualite = 0.82): Promise<Blob> {
  try {
    const image = await createImageBitmap(fichier);
    const echelle = Math.min(1, cote / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * echelle);
    canvas.height = Math.round(image.height * echelle);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', qualite));
    return blob ?? fichier;
  } catch {
    return fichier;
  }
}

/** Réduit la photo (1600 px, JPEG) : envoi rapide même avec un réseau faible. */
export function reduirePhoto(fichier: Blob): Promise<Blob> {
  return reduireImage(fichier, 1600, 0.82);
}

export function blobEnDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(String(lecteur.result));
    lecteur.onerror = () => reject(lecteur.error ?? new Error('Lecture de la photo impossible.'));
    lecteur.readAsDataURL(blob);
  });
}

export async function dataUrlEnBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}

/**
 * Photo prise pendant le comptage : la photo à envoyer (1600 px) et une miniature (240 px) qui
 * reste sur le téléphone une fois la photo envoyée.
 */
export async function preparerPhotoComptage(fichier: Blob): Promise<{ photo: string; miniature: string }> {
  const [photo, miniature] = await Promise.all([reduirePhoto(fichier), reduireImage(fichier, 240, 0.7)]);
  return { photo: await blobEnDataUrl(photo), miniature: await blobEnDataUrl(miniature) };
}
