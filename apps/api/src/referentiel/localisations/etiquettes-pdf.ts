/** PDF minimal listant les QR de locaux (US-011) — modèle d'étiquette paramétrable en US-018. */
export function pdfEtiquettesLocaux(
  locaux: readonly { code: string; libelle: string; identifiantQr: string }[],
): Buffer {
  const lignes = locaux.flatMap((local, index) => {
    const y = 800 - index * 60;
    return [
      `BT /F1 12 Tf 50 ${y} Td (${echapper(`Local ${local.code} — ${local.libelle}`)}) Tj ET`,
      `BT /F1 10 Tf 50 ${y - 16} Td (${echapper(`QR : ${local.identifiantQr}`)}) Tj ET`,
    ];
  });
  const contenu = lignes.join('\n');
  const objets = [
    '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n',
    '2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n',
    '3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n',
    `4 0 obj<< /Length ${Buffer.byteLength(contenu, 'utf8')} >>stream\n${contenu}\nendstream\nendobj\n`,
    '5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n',
  ];
  let corps = '%PDF-1.4\n';
  const offsets = [0];
  for (const objet of objets) {
    offsets.push(Buffer.byteLength(corps, 'utf8'));
    corps += objet;
  }
  const xref = Buffer.byteLength(corps, 'utf8');
  corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objets.length; i++) {
    corps += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  corps += `trailer<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(corps, 'utf8');
}

function echapper(texte: string): string {
  return texte
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)')
    .replaceAll(/[^\x20-\x7E]/g, '?');
}
