import { echapperHtml, empreinteContenu, envelopper } from '../socle/documents/gabarits.js';

/** Attestation de résiliation à signer électroniquement (mode SIMPLE_PORTAIL, voir document.signature). */
export interface DonneesResiliation {
  organisation: string;
  codeClient: string;
  offre: string;
  /** Date d'effet (YYYY-MM-DD). */
  effetLe: string;
  immediate: boolean;
  motif: string | null;
}

export interface AttestationResiliation {
  titre: string;
  html: string;
  /** Empreinte SHA-256 du corps (hors enveloppe) : ce que le signataire doit confirmer avoir lu. */
  empreinte: string;
}

function dateFr(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Contenu déterministe à partir des données du client : même entrée, même empreinte (anti-falsification). */
export function rendreAttestationResiliation(
  d: DonneesResiliation,
  genereLe: Date = new Date(),
): AttestationResiliation {
  const titre = `Attestation de résiliation — ${d.organisation}`;
  const corps = `<h1>Attestation de résiliation d'abonnement SIGP</h1>
<p><strong>${echapperHtml(d.organisation)}</strong> (code client ${echapperHtml(d.codeClient)}) résilie son abonnement SIGP, offre <strong>${echapperHtml(d.offre)}</strong>.</p>
<p>${
    d.immediate
      ? `Résiliation à effet immédiat, le ${dateFr(d.effetLe)}.`
      : `Résiliation à effet le <strong>${dateFr(d.effetLe)}</strong>, au terme de la période déjà réglée. Conformément aux conditions générales de vente, aucun remboursement n'est dû sur cette période.`
  }</p>
${d.motif ? `<p>Motif indiqué par le client : <em>${echapperHtml(d.motif)}</em></p>` : ''}
<p>En signant électroniquement cette attestation, le signataire certifie agir pour le compte de ${echapperHtml(d.organisation)} et avoir pris connaissance des conséquences de la résiliation : arrêt des saisies à la date d'effet, données conservées et exportables, absence de remboursement.</p>`;
  const empreinte = empreinteContenu(corps);
  return {
    titre,
    html: envelopper({ titre, corps, empreinte, modele: 'Attestation de résiliation', genereLe }),
    empreinte,
  };
}
