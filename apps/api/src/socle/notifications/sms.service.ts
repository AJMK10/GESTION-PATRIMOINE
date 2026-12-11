import { Inject, Injectable, Logger } from '@nestjs/common';

import { CourrielService } from '../courriel.service.js';

/**
 * Passerelle SMS (PIL-04). Production : API HTTP du fournisseur (SMS_URL, SMS_JETON, SMS_EXPEDITEUR),
 * appelée en POST JSON { to, from, text }. Développement (aucune passerelle) : le SMS est simulé et
 * déposé dans la boîte de test Mailpit à l'adresse sms+<numéro>@sigp.local, pour être vu en direct.
 */
@Injectable()
export class SmsService {
  private readonly journal = new Logger('Sms');

  constructor(@Inject(CourrielService) private readonly courriels: CourrielService) {}

  async envoyer(numero: string, texte: string): Promise<boolean> {
    const destinataire = normaliser(numero);
    if (!destinataire) return false;
    const contenu = texte.length > 459 ? `${texte.slice(0, 456)}…` : texte;
    const url = process.env['SMS_URL'];
    if (!url) {
      if (process.env['NODE_ENV'] === 'production') {
        this.journal.warn('Passerelle SMS non configurée (SMS_URL) : SMS non envoyé.');
        return false;
      }
      return this.courriels.envoyer({
        a: `sms+${destinataire.replace('+', '')}@sigp.local`,
        sujet: `SMS simulé vers ${destinataire}`,
        texte: contenu,
        html: `<pre style="font-family:monospace;white-space:pre-wrap">${contenu.replace(/[<&>]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c]!)}</pre>`,
      });
    }
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(process.env['SMS_JETON'] ? { authorization: `Bearer ${process.env['SMS_JETON']}` } : {}),
        },
        body: JSON.stringify({
          to: destinataire,
          from: process.env['SMS_EXPEDITEUR'] ?? 'SIGP',
          text: contenu,
        }),
      });
      if (!r.ok) this.journal.warn(`Passerelle SMS : réponse ${r.status}.`);
      return r.ok;
    } catch (erreur) {
      this.journal.warn(`Passerelle SMS injoignable : ${String(erreur)}`);
      return false;
    }
  }
}

/** Numéro international : +225 par défaut pour les numéros ivoiriens à 10 chiffres. */
export function normaliser(numero: string): string | null {
  const chiffres = numero.replace(/[^\d+]/g, '');
  if (/^\+\d{8,15}$/.test(chiffres)) return chiffres;
  if (/^00\d{8,15}$/.test(chiffres)) return `+${chiffres.slice(2)}`;
  if (/^\d{10}$/.test(chiffres)) return `+225${chiffres}`;
  return null;
}
