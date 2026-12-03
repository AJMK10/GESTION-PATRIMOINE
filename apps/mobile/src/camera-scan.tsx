import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { useEffect, useRef, useState } from 'react';

type Props = {
  actif: boolean;
  onCode: (code: string) => void;
  /** Erreur fatale caméra (bascule souvent vers saisie). */
  onErreur: (message: string) => void;
  /** Message informatif (ex. photo sans QR) — reste en mode caméra. */
  onInfo?: (message: string) => void;
};

function creerLecteur(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.ITF,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.CHARACTER_SET, 'UTF-8');
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 100,
    delayBetweenScanSuccess: 1500,
  });
}

export function CameraScan({ actif, onCode, onErreur, onInfo }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const dernierRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onCodeRef = useRef(onCode);
  const onErreurRef = useRef(onErreur);
  const onInfoRef = useRef(onInfo);
  const [prete, setPrete] = useState(false);
  const [demarrage, setDemarrage] = useState(false);
  const [lecturePhoto, setLecturePhoto] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [peutTorch, setPeutTorch] = useState(false);

  onCodeRef.current = onCode;
  onErreurRef.current = onErreur;
  onInfoRef.current = onInfo;

  function emettreCode(codeBrut: string) {
    const code = codeBrut.trim();
    if (!code) return;
    const maintenant = Date.now();
    if (code === dernierRef.current.code && maintenant - dernierRef.current.at < 1800) {
      return;
    }
    dernierRef.current = { code, at: maintenant };
    onCodeRef.current(code);
  }

  useEffect(() => {
    if (!actif) {
      controlsRef.current?.stop();
      controlsRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setPrete(false);
      setDemarrage(false);
      setTorchOn(false);
      setPeutTorch(false);
      return undefined;
    }

    let annule = false;
    setDemarrage(true);

    async function demarrer() {
      if (!navigator.mediaDevices?.getUserMedia) {
        onErreurRef.current('Caméra indisponible sur cet appareil / navigateur.');
        setDemarrage(false);
        return;
      }
      if (!window.isSecureContext) {
        onErreurRef.current('La caméra exige HTTPS ou localhost.');
        setDemarrage(false);
        return;
      }

      const reader = creerLecteur();

      try {
        await new Promise((r) => requestAnimationFrame(() => r(undefined)));
        if (annule || !videoRef.current) return;

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          },
          videoRef.current,
          (result, _err, ctrl) => {
            controlsRef.current = ctrl;
            const stream = videoRef.current?.srcObject;
            if (stream instanceof MediaStream) {
              streamRef.current = stream;
              const piste = stream.getVideoTracks()[0];
              const caps = piste?.getCapabilities?.() as { torch?: boolean } | undefined;
              if (caps?.torch) setPeutTorch(true);
            }
            if (!result) return;
            emettreCode(result.getText());
          },
        );
        if (annule) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setPrete(true);
      } catch (e: unknown) {
        const nom = e instanceof DOMException ? e.name : '';
        if (nom === 'NotAllowedError' || nom === 'PermissionDeniedError') {
          onErreurRef.current('Permission caméra refusée. Autorisez-la dans le navigateur.');
        } else if (nom === 'NotFoundError' || nom === 'DevicesNotFoundError') {
          onErreurRef.current('Aucune caméra détectée sur cet appareil.');
        } else {
          onErreurRef.current('Impossible de démarrer la caméra. Utilisez « Photo » ou la saisie.');
        }
      } finally {
        if (!annule) setDemarrage(false);
      }
    }

    void demarrer();

    return () => {
      annule = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setPrete(false);
    };
  }, [actif]);

  async function basculerTorch() {
    const piste = streamRef.current?.getVideoTracks()[0];
    if (!piste) return;
    try {
      const suivant = !torchOn;
      await piste.applyConstraints({
        advanced: [{ torch: suivant } as MediaTrackConstraintSet],
      });
      setTorchOn(suivant);
    } catch {
      setPeutTorch(false);
    }
  }

  async function lireDepuisFichier(fichier: File) {
    setLecturePhoto(true);
    const url = URL.createObjectURL(fichier);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image illisible.'));
        img.src = url;
      });

      const maxCote = 1800;
      const scale = Math.min(1, maxCote / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas indisponible.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const reader = creerLecteur();
      try {
        const result = reader.decodeFromCanvas(canvas);
        emettreCode(result.getText());
        onInfoRef.current?.(`QR lu depuis la photo : ${result.getText().trim()}`);
      } catch {
        // 2e tentative : image URL native ZXing
        try {
          const result = await reader.decodeFromImageUrl(url);
          emettreCode(result.getText());
          onInfoRef.current?.(`QR lu depuis la photo : ${result.getText().trim()}`);
        } catch {
          onInfoRef.current?.(
            'Aucun QR détecté sur la photo. Recadrez le code (plein cadre, net, bien éclairé) ou utilisez la saisie.',
          );
        }
      }
    } catch (e: unknown) {
      onInfoRef.current?.(e instanceof Error ? e.message : 'Photo illisible.');
    } finally {
      URL.revokeObjectURL(url);
      setLecturePhoto(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="camera-bloc">
      <p className="aide">
        Pointez la caméra vers le <strong>QR imprimé</strong> sur l’étiquette (pas l’écran du même téléphone).
        Pour une capture déjà prise : bouton <strong>Photo</strong>.
      </p>
      <div className={`visee ${prete ? 'on' : ''}`}>
        <video ref={videoRef} muted playsInline autoPlay />
        <div className="cadre-scan" aria-hidden />
      </div>
      {demarrage && !prete && (
        <p className="aide">Activation de la caméra… Acceptez l’autorisation si demandé.</p>
      )}
      {prete && (
        <p className="aide ok-inline">Caméra active — tenez stable, QR net et bien éclairé dans le cadre.</p>
      )}

      <div className="camera-actions">
        <button
          type="button"
          className="plein secondaire"
          disabled={lecturePhoto}
          onClick={() => fileRef.current?.click()}
        >
          {lecturePhoto ? 'Lecture de la photo…' : 'Lire depuis une photo'}
        </button>
        {peutTorch && (
          <button type="button" className="plein secondaire" onClick={() => void basculerTorch()}>
            {torchOn ? 'Éteindre la lampe' : 'Lampe torche'}
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void lireDepuisFichier(f);
        }}
      />
      <p className="aide">
        Démo : imprimez l’étiquette ou affichez le PDF sur un <em>autre</em> appareil, puis scannez. Un QR
        affiché sur le même téléphone que la caméra est rarement lisible.
      </p>
    </div>
  );
}
