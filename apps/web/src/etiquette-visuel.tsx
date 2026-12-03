import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';

type Taille = 'compact' | 'grand';

interface Proprietes {
  code: string;
  taille?: Taille;
  /** Affiche QR, code-barres, ou les deux */
  mode?: 'les-deux' | 'qr' | 'code128';
}

/** Aperçu QR Code128 pour un identifiant d’étiquette (généralement = codeBien). */
export function EtiquetteVisuel({ code, taille = 'compact', mode = 'les-deux' }: Proprietes) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const barcodeRef = useRef<SVGSVGElement | null>(null);
  const texte = code.trim();
  const grand = taille === 'grand';

  useEffect(() => {
    if (!texte || mode === 'code128') {
      setQrUrl('');
      return;
    }
    let annule = false;
    void QRCode.toDataURL(texte, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: grand ? 220 : 78,
      color: { dark: '#0f2a24', light: '#ffffff' },
    })
      .then((url) => {
        if (!annule) setQrUrl(url);
      })
      .catch(() => {
        if (!annule) setQrUrl('');
      });
    return () => {
      annule = true;
    };
  }, [texte, grand, mode]);

  useEffect(() => {
    const svg = barcodeRef.current;
    if (!svg || !texte || mode === 'qr') return;
    try {
      JsBarcode(svg, texte, {
        format: 'CODE128',
        displayValue: true,
        fontSize: grand ? 13 : 9,
        height: grand ? 64 : 30,
        width: grand ? 1.8 : 1.1,
        margin: 2,
        background: '#ffffff',
        lineColor: '#0f2a24',
      });
    } catch {
      svg.replaceChildren();
    }
  }, [texte, grand, mode]);

  if (!texte) {
    return <span className="etiquette-vide">—</span>;
  }

  return (
    <div className={`etiquette-visuel ${grand ? 'grand' : 'compact'}`} title={texte}>
      {(mode === 'les-deux' || mode === 'qr') &&
        (qrUrl ? (
          <img className="etiquette-qr" src={qrUrl} alt={`QR ${texte}`} />
        ) : (
          <div className="etiquette-qr placeholder" aria-hidden />
        ))}
      {(mode === 'les-deux' || mode === 'code128') && (
        <svg className="etiquette-barcode" ref={barcodeRef} role="img" aria-label={`Code-barres ${texte}`} />
      )}
    </div>
  );
}
