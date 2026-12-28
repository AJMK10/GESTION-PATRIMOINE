import { useEffect, useRef, useState, type PointerEvent as EvenementPointeur } from 'react';

import { appeler, ErreurApi, type PieceMouvement } from './api.js';
import { ApercuDocument, type DocumentGenere } from './document-imprimable.js';
import { AlerteFlash } from './flash.js';
import { Trait } from './trait.js';

const MAX_PHOTOS = 3;

/** Réduit une photo du téléphone (souvent 4 à 8 Mo) à 1 600 px en JPEG avant l'envoi. */
async function reduirePhoto(fichier: File): Promise<Blob> {
  const image = await createImageBitmap(fichier).catch(() => null);
  if (!image) return fichier;
  const echelle = Math.min(1, 1600 / Math.max(image.width, image.height));
  const toile = document.createElement('canvas');
  toile.width = Math.round(image.width * echelle);
  toile.height = Math.round(image.height * echelle);
  toile.getContext('2d')?.drawImage(image, 0, 0, toile.width, toile.height);
  return new Promise((ok) => toile.toBlob((b) => ok(b ?? fichier), 'image/jpeg', 0.8));
}

/** Zone où la personne signe du doigt (ou à la souris). */
function ZoneSignature({ onChange }: { onChange: (vide: boolean) => void }) {
  const toile = useRef<HTMLCanvasElement>(null);
  const trace = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const t = toile.current;
    if (!t) return;
    const ratio = window.devicePixelRatio || 1;
    t.width = t.clientWidth * ratio;
    t.height = t.clientHeight * ratio;
    const c = t.getContext('2d');
    if (!c) return;
    c.scale(ratio, ratio);
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = '#10213a';
  }, []);

  function point(e: EvenementPointeur<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function commencer(e: EvenementPointeur<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    trace.current = point(e);
  }

  function dessiner(e: EvenementPointeur<HTMLCanvasElement>) {
    const avant = trace.current;
    const c = toile.current?.getContext('2d');
    if (!avant || !c) return;
    const apres = point(e);
    c.beginPath();
    c.moveTo(avant.x, avant.y);
    c.lineTo(apres.x, apres.y);
    c.stroke();
    trace.current = apres;
    onChange(false);
  }

  function effacer() {
    const t = toile.current;
    t?.getContext('2d')?.clearRect(0, 0, t.width, t.height);
    onChange(true);
  }

  return (
    <div className="remise-signature">
      <canvas
        ref={toile}
        data-zone-signature
        aria-label="Zone de signature : signez avec le doigt"
        onPointerDown={commencer}
        onPointerMove={dessiner}
        onPointerUp={() => (trace.current = null)}
        onPointerCancel={() => (trace.current = null)}
      />
      <div className="remise-signature-pied">
        <span>Signez ici, avec le doigt</span>
        <button type="button" className="bouton-texte" onClick={effacer}>
          Effacer
        </button>
      </div>
    </div>
  );
}

/**
 * Remise d'un bien en main propre : photos de l'état du bien, relecture du PV, signature à l'écran.
 * Le PV est clos aussitôt et s'ouvre signé, avec la signature et les photos.
 */
export function RemiseSignee({
  entiteId,
  piece,
  libelleBien,
  nomDetenteur,
  onTerminee,
  onPlusTard,
}: {
  entiteId: string;
  piece: PieceMouvement;
  libelleBien: string;
  nomDetenteur: string;
  onTerminee: (piece: PieceMouvement) => void;
  onPlusTard: () => void;
}) {
  const [photos, setPhotos] = useState<{ blob: Blob; apercu: string }[]>([]);
  const [document, setDocument] = useState<DocumentGenere | null>(null);
  const [lu, setLu] = useState(false);
  const [vide, setVide] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [signee, setSignee] = useState<{ piece: PieceMouvement; pv: DocumentGenere } | null>(null);
  const toileParent = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void appeler<DocumentGenere>(`/api/v1/pieces-mouvement/${piece.id}/document`, { entiteId })
      .then(setDocument)
      .catch(() => setMessage('Le procès-verbal n’a pas pu être préparé.'));
  }, [entiteId, piece.id]);

  // Les aperçus sont libérés au départ de l'écran (et à chaque photo retirée), pas à chaque ajout.
  const apercus = useRef<string[]>([]);
  useEffect(() => () => apercus.current.forEach((u) => URL.revokeObjectURL(u)), []);

  async function ajouterPhoto(fichier: File | undefined) {
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) {
      setMessage('Choisissez une photo.');
      return;
    }
    const blob = await reduirePhoto(fichier);
    const apercu = URL.createObjectURL(blob);
    apercus.current.push(apercu);
    setPhotos((p) => [...p, { blob, apercu }].slice(0, MAX_PHOTOS));
  }

  async function valider() {
    const toile = toileParent.current?.querySelector('canvas');
    if (!document || !toile) return;
    setEnCours(true);
    setMessage(null);
    try {
      const signature = await new Promise<Blob | null>((ok) => toile.toBlob(ok, 'image/png'));
      if (!signature) throw new Error('signature');
      const corps = new FormData();
      corps.append('empreinteDocument', document.empreinte);
      corps.append('attestationVerification', String(lu));
      corps.append('signature', signature, 'signature.png');
      photos.forEach((p, i) => corps.append('photos', p.blob, `remise-${i + 1}.jpg`));
      const reponse = await fetch(`/api/v1/pieces-mouvement/${piece.id}/remise-signee`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: corps,
      });
      const donnees = (await reponse.json()) as PieceMouvement & { detail?: string; title?: string };
      if (!reponse.ok) {
        setMessage(donnees.detail ?? donnees.title ?? 'La remise n’a pas pu être enregistrée.');
        return;
      }
      const pv = await appeler<DocumentGenere>(`/api/v1/pieces-mouvement/${piece.id}/document`, { entiteId });
      setSignee({ piece: donnees, pv });
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'La remise n’a pas pu être enregistrée.');
    } finally {
      setEnCours(false);
    }
  }

  if (signee) {
    return (
      <section className="simple-page remise">
        <div className="simple-succes">
          <span className="simple-coche" aria-hidden>
            ✓
          </span>
          <h1>Remise signée</h1>
          <p>
            « {libelleBien} » est confié à <strong>{nomDetenteur}</strong>. Le procès-verbal
            {signee.piece.numero ? ` ${signee.piece.numero}` : ''} est signé, avec la signature et les photos.
          </p>
        </div>
        <ApercuDocument html={signee.pv.html} titre={signee.pv.titre} hauteur={520} />
        <div className="simple-suite">
          <button type="button" className="bouton" onClick={() => onTerminee(signee.piece)}>
            Terminer
          </button>
        </div>
      </section>
    );
  }

  const pret = photos.length > 0 && lu && !vide && document != null;
  return (
    <section className="simple-page remise">
      <header className="simple-entete">
        <h1>Remise du bien</h1>
        <p>
          Remettez « {libelleBien} » à <strong>{nomDetenteur}</strong> : photo, relecture, signature.
        </p>
      </header>
      <AlerteFlash message={message} />
      <ol className="remise-etapes">
        <li className={photos.length > 0 ? 'faite' : undefined}>
          <h2>1. Photographiez le bien</h2>
          <p>Une à trois photos montrent son état au moment de la remise.</p>
          <div className="remise-photos">
            {photos.map((p, i) => (
              <figure key={p.apercu}>
                <img src={p.apercu} alt={`Photo ${i + 1} du bien`} />
                <button
                  type="button"
                  className="bouton-texte"
                  onClick={() => {
                    URL.revokeObjectURL(p.apercu);
                    setPhotos((l) => l.filter((x) => x !== p));
                  }}
                >
                  Retirer
                </button>
              </figure>
            ))}
            {photos.length < MAX_PHOTOS && (
              <label className="remise-ajout-photo">
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    void ajouterPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Trait nom="camera" />
                {photos.length === 0 ? 'Prendre une photo' : 'Une autre photo'}
              </label>
            )}
          </div>
        </li>
        <li className={lu ? 'faite' : undefined}>
          <h2>2. {nomDetenteur} relit le procès-verbal</h2>
          {document ? (
            <ApercuDocument html={document.html} titre={document.titre} hauteur={340} imprimable={false} />
          ) : (
            <p className="etat">Préparation du procès-verbal…</p>
          )}
          <label className="remise-lu">
            <input type="checkbox" checked={lu} onChange={(e) => setLu(e.target.checked)} />
            J’ai relu ce procès-verbal et je reçois ce bien dans l’état photographié.
          </label>
        </li>
        <li className={!vide ? 'faite' : undefined}>
          <h2>3. {nomDetenteur} signe</h2>
          <div ref={toileParent}>
            <ZoneSignature onChange={setVide} />
          </div>
        </li>
      </ol>
      <div className="simple-suite">
        <button type="button" className="bouton" disabled={!pret || enCours} onClick={() => void valider()}>
          {enCours ? 'Enregistrement…' : 'Valider la remise'}
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={onPlusTard}>
          Faire signer plus tard
        </button>
      </div>
      {!pret && (
        <p className="remise-reste">
          {photos.length === 0
            ? 'Il manque la photo du bien.'
            : !lu
              ? 'Il manque la relecture du procès-verbal.'
              : vide
                ? 'Il manque la signature.'
                : ''}
        </p>
      )}
    </section>
  );
}
