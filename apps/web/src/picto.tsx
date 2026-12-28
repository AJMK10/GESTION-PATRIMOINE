import type { CSSProperties } from 'react';

/**
 * Icône d'une page : un dessin au trait par page, au nom de la page, dans public/pictos (Lucide).
 * Le dessin sert de masque : l'icône prend la couleur du texte autour (blanche dans le menu,
 * bleue dans les cartes), sans fichier par couleur.
 */
export function Picto({ vue }: { vue: string }) {
  const image = `url(/pictos/${vue}.svg)`;
  const style: CSSProperties = { WebkitMaskImage: image, maskImage: image };
  return (
    <span className="picto" aria-hidden="true">
      <span className="picto-trait" style={style} />
    </span>
  );
}
