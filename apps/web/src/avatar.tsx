import { useEffect, useState } from 'react';

interface Proprietes {
  url?: string | null;
  nom: string;
  taille?: number;
  className?: string;
}

/** Avatar AdminKit : photo si disponible, sinon initiales. */
export function Avatar({ url, nom, taille = 36, className }: Proprietes) {
  const [src, setSrc] = useState<string | null>(null);
  const [echec, setEchec] = useState(false);

  useEffect(() => {
    setEchec(false);
    setSrc(null);
    if (!url) return;
    let annule = false;
    let objet: string | null = null;
    void fetch(url, { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) throw new Error('no photo');
        return r.blob();
      })
      .then((blob) => {
        if (annule) return;
        objet = URL.createObjectURL(blob);
        setSrc(objet);
      })
      .catch(() => {
        if (!annule) setEchec(true);
      });
    return () => {
      annule = true;
      if (objet) URL.revokeObjectURL(objet);
    };
  }, [url]);

  if (src && !echec) {
    return (
      <img
        src={src}
        alt=""
        className={className ?? 'avatar-circle'}
        style={{ width: taille, height: taille }}
      />
    );
  }

  return (
    <span
      className={className ?? 'avatar-circle'}
      style={{ width: taille, height: taille, fontSize: taille * 0.32 }}
    >
      {initiales(nom)}
    </span>
  );
}

function initiales(nom: string): string {
  const parts = nom.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}
