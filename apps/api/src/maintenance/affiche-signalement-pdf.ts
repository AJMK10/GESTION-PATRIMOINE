import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

const PAGE_W = 595;
const PAGE_H = 842;
const BLEU = rgb(0.043, 0.122, 0.227);
const GRIS = rgb(0.35, 0.4, 0.47);

/**
 * Affiche A4 du service : un QR qui ouvre le signalement sans compte (problème sur un équipement,
 * suggestion). À coller dans un couloir, une salle, un atelier.
 */
export async function pdfAfficheSignalement(organisation: string, lien: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Signaler un problème — ${organisation}`);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);

  const centrer = (txt: string, y: number, taille: number, font = police, couleur = BLEU) => {
    const l = font.widthOfTextAtSize(txt, taille);
    page.drawText(txt, { x: (PAGE_W - l) / 2, y, size: taille, font, color: couleur });
  };

  page.drawRectangle({ x: 0, y: PAGE_H - 120, width: PAGE_W, height: 120, color: BLEU });
  const titre = 'Un problème avec un équipement ?';
  const lt = gras.widthOfTextAtSize(titre, 28);
  page.drawText(titre, { x: (PAGE_W - lt) / 2, y: PAGE_H - 70, size: 28, font: gras, color: rgb(1, 1, 1) });
  const sous = 'Une panne, une casse, une idée ? Dites-le en 1 minute.';
  const ls = police.widthOfTextAtSize(sous, 14);
  page.drawText(sous, { x: (PAGE_W - ls) / 2, y: PAGE_H - 98, size: 14, font: police, color: rgb(1, 1, 1) });

  const qr = await doc.embedPng(
    await QRCode.toBuffer(lien, { type: 'png', width: 900, margin: 1, errorCorrectionLevel: 'M' }),
  );
  const taille = 300;
  const yQr = PAGE_H - 160 - taille;
  page.drawImage(qr, { x: (PAGE_W - taille) / 2, y: yQr, width: taille, height: taille });

  centrer('Scannez ce code avec l’appareil photo de votre téléphone', yQr - 34, 15, gras);
  centrer('Aucun compte n’est nécessaire.', yQr - 54, 12, police, GRIS);

  const etapes = [
    '1.  Scannez le code ci-dessus (ou l’étiquette collée sur l’équipement).',
    '2.  Choisissez : panne, casse, vol, danger ou suggestion.',
    '3.  Ajoutez une photo et quelques mots, puis envoyez.',
    '4.  Gardez votre numéro de suivi : vous verrez quand c’est réglé.',
  ];
  let y = yQr - 100;
  for (const e of etapes) {
    page.drawText(e, { x: 80, y, size: 12.5, font: police, color: BLEU });
    y -= 24;
  }

  centrer(organisation, 70, 13, gras);
  centrer('Signalement géré avec SIGP', 52, 9.5, police, GRIS);
  return Buffer.from(await doc.save());
}
