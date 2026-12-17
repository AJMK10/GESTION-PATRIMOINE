import QRCode from 'qrcode';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import type { Moi } from './api.js';
import { Avatar } from './avatar.js';
import { profilPrincipal } from './profil-badges.js';

interface Proprietes {
  moi: Moi;
  photoUrl: string | null;
  organisation: string;
}

/** Carte professionnelle au format d'une carte bancaire (54 × 86 mm), à imprimer et porter. */
export function BadgeProfessionnel({ moi, photoUrl, organisation }: Proprietes) {
  const carte = useRef<HTMLElement>(null);
  const [qr, setQr] = useState('');
  const nom = moi.nomComplet ?? moi.identifiant;
  const role = profilPrincipal(moi.profils);
  const fonction = role?.libelle ?? 'Utilisateur';
  const contact = ficheContact({ nom, organisation, fonction, email: moi.email });

  useEffect(() => {
    let annule = false;
    void QRCode.toDataURL(contact, { errorCorrectionLevel: 'M', margin: 0, width: 360 })
      .then((url) => {
        if (!annule) setQr(url);
      })
      .catch(() => {
        if (!annule) setQr('');
      });
    return () => {
      annule = true;
    };
  }, [contact]);

  return (
    <div className="badge-pro-zone">
      <div className="badge-pro-cordon" aria-hidden>
        <i />
      </div>
      <article
        ref={carte}
        className="badge-pro"
        style={{ '--badge-couleur': role?.couleur ?? '#334155' } as CSSProperties}
        aria-label={`Badge professionnel de ${nom}`}
      >
        <header>
          <span className="badge-pro-fente" aria-hidden />
          <strong>{organisation}</strong>
        </header>
        <Avatar url={photoUrl} nom={nom} className="badge-pro-photo" />
        <h2>{nom}</h2>
        <p className="badge-pro-fonction">{fonction}</p>
        <footer>
          <dl>
            <dt>Badge n°</dt>
            <dd>{numeroBadge(moi.utilisateurId)}</dd>
            {moi.email && (
              <>
                <dt>Contact</dt>
                <dd>{moi.email}</dd>
              </>
            )}
          </dl>
          {qr && <img src={qr} alt="QR code : coordonnées de la personne" />}
        </footer>
      </article>
      <button type="button" className="bouton" onClick={() => carte.current && imprimer(carte.current)}>
        Imprimer mon badge
      </button>
    </div>
  );
}

/** Numéro stable et lisible, tiré de l'identifiant du compte. */
export function numeroBadge(utilisateurId: string): string {
  const brut = utilisateurId.replaceAll('-', '').slice(-8).toUpperCase();
  return `${brut.slice(0, 4)}-${brut.slice(4)}`;
}

/** Fiche de contact lue par l'appareil photo d'un téléphone (vCard). */
export function ficheContact(p: {
  nom: string;
  organisation: string;
  fonction: string;
  email?: string | undefined;
}): string {
  const v = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\s+/g, ' ');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${v(p.nom)};;;;`,
    `FN:${v(p.nom)}`,
    `ORG:${v(p.organisation)}`,
    `TITLE:${v(p.fonction)}`,
    ...(p.email ? [`EMAIL:${v(p.email)}`] : []),
    'END:VCARD',
  ].join('\r\n');
}

/** Imprime la carte seule, à sa taille réelle. */
function imprimer(carte: HTMLElement) {
  const copie = carte.cloneNode(true) as HTMLElement;
  const format = document.createElement('style');
  format.textContent = '@page { size: 54mm 86mm; margin: 0; }';
  document.head.append(format);
  document.body.append(copie);
  document.body.classList.add('impression-badge');
  window.addEventListener(
    'afterprint',
    () => {
      document.body.classList.remove('impression-badge');
      copie.remove();
      format.remove();
    },
    { once: true },
  );
  window.print();
}
