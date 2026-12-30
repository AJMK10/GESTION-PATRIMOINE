import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import bwipjs from 'bwip-js';
import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';

import type { LogoOrganisation } from '../../socle/documents/logo-organisation.js';

export type SymbologieEtiquette = 'CODE_128' | 'QR' | 'LES_DEUX';

export type ModelePdfEtiquette = {
  largeurMm: number;
  hauteurMm: number;
  symbologie: SymbologieEtiquette;
  champs: string[];
};

type EtiquetteBien = {
  codeBien: string;
  libelle: string;
  identifiantEtiquette: string;
  /** Contenu du QR quand il diffère du code (lien de signalement sans compte). */
  contenuQr?: string;
};

const MM_TO_PT = 72 / 25.4;
const PAGE_W = 595;
const PAGE_H = 842;
const MARGE = 24;
const GAP = 10;

const MODELE_DEFAUT: ModelePdfEtiquette = {
  largeurMm: 50,
  hauteurMm: 25,
  symbologie: 'LES_DEUX',
  champs: ['codeBien', 'libelle'],
};

/** PDF d’étiquettes biens piloté par le modèle US-018 (US-023). */
export async function pdfEtiquettesBiens(
  biens: readonly EtiquetteBien[],
  modele: ModelePdfEtiquette = MODELE_DEFAUT,
  logoOrganisation: LogoOrganisation | null = null,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const policeGras = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await chargerLogo(doc, logoOrganisation);

  const carteW = Math.min(PAGE_W - MARGE * 2, Math.max(80, modele.largeurMm * MM_TO_PT));
  const carteH = Math.min(PAGE_H - MARGE * 2, Math.max(50, modele.hauteurMm * MM_TO_PT));
  const colonnes = Math.max(1, Math.floor((PAGE_W - MARGE * 2 + GAP) / (carteW + GAP)));
  const lignes = Math.max(1, Math.floor((PAGE_H - MARGE * 2 + GAP) / (carteH + GAP)));
  const parPage = colonnes * lignes;
  const champs = normaliserChamps(modele.champs);
  const symbologie = modele.symbologie;

  for (let i = 0; i < biens.length; i++) {
    const bien = biens[i]!;
    if (i % parPage === 0) {
      doc.addPage([PAGE_W, PAGE_H]);
    }
    const page = doc.getPage(Math.floor(i / parPage));
    const indexSurPage = i % parPage;
    const col = indexSurPage % colonnes;
    const row = Math.floor(indexSurPage / colonnes);
    const x = MARGE + col * (carteW + GAP);
    const yHaut = PAGE_H - MARGE - row * (carteH + GAP);
    const yBas = yHaut - carteH;

    page.drawRectangle({
      x,
      y: yBas,
      width: carteW,
      height: carteH,
      borderColor: rgb(0.12, 0.28, 0.22),
      borderWidth: 1,
      color: rgb(1, 1, 1),
    });

    const code = bien.identifiantEtiquette || bien.codeBien;
    const pad = 6;
    const logoSize = Math.min(22, carteH * 0.28, carteW * 0.22);
    const texteMaxW = carteW - pad * 2 - (logo ? logoSize + pad : 0);

    if (logo) {
      dessinerLogo(page, logo, x + carteW - pad - logoSize, yHaut - pad - logoSize, logoSize);
    }

    let yTexte = yHaut - 12;
    if (champs.includes('codeBien')) {
      page.drawText(tronquer(bien.codeBien, Math.floor(texteMaxW / 5)), {
        x: x + pad,
        y: yTexte,
        size: Math.min(9, carteH / 6),
        font: policeGras,
        color: rgb(0.08, 0.16, 0.14),
        maxWidth: texteMaxW,
      });
      yTexte -= 11;
    }
    if (champs.includes('libelle')) {
      page.drawText(tronquer(bien.libelle, Math.floor(texteMaxW / 4.2)), {
        x: x + pad,
        y: yTexte,
        size: Math.min(7.5, carteH / 7),
        font: police,
        color: rgb(0.25, 0.35, 0.32),
        maxWidth: texteMaxW,
      });
      yTexte -= 10;
    }

    const zoneBas = yBas + 6;
    const zoneHaut = yTexte - 4;
    const zoneH = Math.max(24, zoneHaut - zoneBas);
    const avecQr = symbologie === 'QR' || symbologie === 'LES_DEUX';
    const avecBarre = symbologie === 'CODE_128' || symbologie === 'LES_DEUX';
    // Réserve à droite pour le logo si QR seul (évite de chevaucher).
    const reserveDroite = logo && avecQr && !avecBarre ? logoSize + pad : 0;

    if (avecQr) {
      const qrPng = await QRCode.toBuffer(bien.contenuQr ?? code, {
        type: 'png',
        width: 160,
        margin: 1,
        // Un lien est plus long qu'un code : correction réduite pour garder des modules lisibles.
        errorCorrectionLevel: bien.contenuQr ? 'L' : 'M',
        color: { dark: '#0f2a24', light: '#ffffff' },
      });
      const qr = await doc.embedPng(qrPng);
      const qrSize = Math.min(zoneH, (carteW - reserveDroite) * (avecBarre ? 0.38 : 0.55), 90);
      const qrX = x + pad;
      const qrY = zoneBas + Math.max(0, (zoneH - qrSize) / 2);
      page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });

      if (avecBarre) {
        const barcodePng = await bwipjs.toBuffer({
          bcid: 'code128',
          text: code,
          scale: 2,
          height: 10,
          includetext: true,
          textxalign: 'center',
          backgroundcolor: 'FFFFFF',
          barcolor: '0F2A24',
        });
        const barcode = await doc.embedPng(barcodePng);
        const barMaxW = carteW - qrSize - pad * 3 - (logo ? logoSize * 0.3 : 0);
        const barH = Math.min(zoneH * 0.7, 36);
        const barScale = Math.min(barMaxW / barcode.width, barH / barcode.height);
        page.drawImage(barcode, {
          x: x + pad + qrSize + pad,
          y: zoneBas + Math.max(0, (zoneH - barcode.height * barScale) / 2),
          width: barcode.width * barScale,
          height: barcode.height * barScale,
        });
      } else if (logo) {
        // Logo centré dans la zone libre à droite du QR
        const dispoW = carteW - pad * 2 - qrSize - pad;
        const logoBas = Math.min(logoSize * 1.35, dispoW * 0.85, zoneH * 0.75);
        if (dispoW > 16 && logoBas > 12) {
          dessinerLogo(
            page,
            logo,
            x + pad + qrSize + pad + Math.max(0, (dispoW - logoBas) / 2),
            zoneBas + Math.max(0, (zoneH - logoBas) / 2),
            logoBas,
          );
        }
      }
    } else if (avecBarre) {
      const barcodePng = await bwipjs.toBuffer({
        bcid: 'code128',
        text: code,
        scale: 2,
        height: 12,
        includetext: true,
        textxalign: 'center',
        backgroundcolor: 'FFFFFF',
        barcolor: '0F2A24',
      });
      const barcode = await doc.embedPng(barcodePng);
      const barMaxW = carteW - pad * 2 - (logo ? logoSize + pad : 0);
      const barH = Math.min(zoneH * 0.85, 44);
      const barScale = Math.min(barMaxW / barcode.width, barH / barcode.height);
      const barW = barcode.width * barScale;
      page.drawImage(barcode, {
        x: x + pad + Math.max(0, (barMaxW - barW) / 2),
        y: zoneBas + Math.max(0, (zoneH - barcode.height * barScale) / 2),
        width: barW,
        height: barcode.height * barScale,
      });
    }
  }

  if (doc.getPageCount() === 0) {
    doc.addPage([PAGE_W, PAGE_H]);
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

/** Logo tenu dans un carré, sans déformation (un logo d'organisation est souvent rectangulaire). */
function dessinerLogo(page: PDFPage, logo: PDFImage, x: number, y: number, size: number): void {
  const echelle = Math.min(size / logo.width, size / logo.height);
  const l = logo.width * echelle;
  const h = logo.height * echelle;
  page.drawImage(logo, { x: x + (size - l), y: y + (size - h) / 2, width: l, height: h });
}

/** Logo de l'organisation s'il est réglé, sinon celui de SIGP. */
async function chargerLogo(
  doc: PDFDocument,
  organisation: LogoOrganisation | null,
): Promise<PDFImage | null> {
  if (organisation) {
    try {
      return organisation.typeMime === 'image/png'
        ? await doc.embedPng(organisation.octets)
        : await doc.embedJpg(organisation.octets);
    } catch {
      // logo illisible : on garde celui de SIGP
    }
  }
  const candidats = cheminsLogo();
  for (const chemin of candidats) {
    try {
      if (!existsSync(chemin)) continue;
      const bytes = readFileSync(chemin);
      return await doc.embedPng(bytes);
    } catch {
      // essayer le chemin suivant
    }
  }
  return null;
}

function cheminsLogo(): string[] {
  const ici = dirname(fileURLToPath(import.meta.url));
  const cwd = process.cwd();
  return [
    join(ici, 'assets', 'sigp-logo.png'),
    join(cwd, 'assets', 'sigp-logo.png'),
    join(cwd, 'src', 'patrimoine', 'biens', 'assets', 'sigp-logo.png'),
    join(cwd, 'apps', 'api', 'assets', 'sigp-logo.png'),
    join(cwd, 'apps', 'api', 'src', 'patrimoine', 'biens', 'assets', 'sigp-logo.png'),
  ];
}

function normaliserChamps(champs: string[]): string[] {
  const base = champs.length > 0 ? [...champs] : ['codeBien', 'libelle'];
  if (!base.includes('codeBien')) base.unshift('codeBien');
  return base;
}

function tronquer(texte: string, max: number): string {
  const t = texte.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, Math.max(1, max - 1))}…`;
}
