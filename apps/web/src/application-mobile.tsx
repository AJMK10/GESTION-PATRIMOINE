import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/**
 * Écran « Application mobile » de l'espace client : QR code d'installation de l'application
 * d'inventaire (application web installable) et instructions Android / iPhone.
 * Réservé aux utilisateurs connectés : abonnés et clients en essai.
 */
export function urlApplicationMobile(): string {
  const configuree = import.meta.env['VITE_URL_MOBILE'] as string | undefined;
  if (configuree) return configuree.replace(/\/$/, '');
  // Développement : même hôte, port 5175.
  return `${window.location.protocol}//${window.location.hostname}:5175`;
}

export function ApplicationMobile({
  identifiant,
  lectureSeule,
}: {
  identifiant: string;
  lectureSeule: boolean;
}) {
  const url = urlApplicationMobile();
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: 'M' }).then(setQr);
  }, [url]);

  return (
    <div className="contenu mobile-installation">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Application mobile d’inventaire</h1>
            <p>Scannez les étiquettes QR de vos biens, même sans réseau, et synchronisez vos constats.</p>
          </div>
        </div>
        <div className="ak-card-body mobile-grille">
          <div className="mobile-qr">
            {qr ? (
              <img src={qr} alt={`QR code d’installation : ${url}`} width={240} height={240} />
            ) : (
              <div className="mobile-qr-attente" />
            )}
            <p>Scannez ce code avec l’appareil photo de votre téléphone</p>
            <a href={url} target="_blank" rel="noopener">
              {url}
            </a>
          </div>
          <div className="mobile-etapes">
            <h2>Installation en 1 minute</h2>
            <h3>Android (Chrome)</h3>
            <ol>
              <li>Ouvrez le lien (QR code ci-contre) dans Chrome.</li>
              <li>Touchez « Installer l’application » (ou ⋮ puis « Installer l’application »).</li>
              <li>L’icône « SIGP Inventaire » apparaît sur l’écran d’accueil.</li>
            </ol>
            <h3>iPhone (Safari)</h3>
            <ol>
              <li>Ouvrez le lien dans Safari.</li>
              <li>Touchez le bouton Partager, puis « Sur l’écran d’accueil ».</li>
              <li>Validez avec « Ajouter ».</li>
            </ol>
            <h3>Connexion</h3>
            <p>
              Connectez-vous avec votre identifiant SIGP (<strong>{identifiant}</strong>) — le même que sur le
              web. Les agents d’inventaire utilisent le compte créé par leur administrateur.
            </p>
            <ul className="mobile-atouts">
              <li>Scan par la caméra : QR codes et codes-barres</li>
              <li>Fonctionne hors connexion, synchronisation au retour du réseau</li>
              <li>Constats : présent, déplacé, état, observation</li>
              <li>Mises à jour automatiques, sans passer par un store</li>
            </ul>
            {lectureSeule && (
              <p className="mobile-avertissement">
                Votre espace est en lecture seule : l’application reste consultable, mais les inventaires ne
                pourront être envoyés qu’après régularisation de l’abonnement.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
