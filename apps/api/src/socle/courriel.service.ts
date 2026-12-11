import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

/**
 * Envoi d'e-mails transactionnels (SMTP).
 *  - développement : Mailpit (localhost:1025, boîte visible sur http://localhost:8025) ;
 *  - production : SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS.
 * Un e-mail en échec est journalisé mais ne fait jamais échouer l'action métier qui l'a déclenché.
 */
export interface Courriel {
  a: string;
  sujet: string;
  html: string;
  texte: string;
  /** Pièces jointes intégrées (ex. logo référencé par cid:). */
  piecesJointes?: { nom: string; contenu: Buffer; cid?: string; type?: string }[];
}

export function lireConfigurationSmtp(env: NodeJS.ProcessEnv = process.env) {
  return {
    actif: env['SMTP_DESACTIVE'] !== 'true' && env['VITEST'] !== 'true' && env['NODE_ENV'] !== 'test',
    hote: env['SMTP_HOST'] ?? 'localhost',
    port: Number(env['SMTP_PORT'] ?? 1025),
    securise: env['SMTP_SECURE'] === 'true',
    utilisateur: env['SMTP_USER'] ?? '',
    motDePasse: env['SMTP_PASS'] ?? '',
    expediteur: env['SMTP_EXPEDITEUR'] ?? 'SIGP — Burinfort SA <no-reply@sigp.local>',
  };
}

@Injectable()
export class CourrielService {
  private readonly journal = new Logger('Courriel');
  private readonly configuration = lireConfigurationSmtp();
  private transport: Transporter | null = null;

  private transporteur(): Transporter {
    if (!this.transport) {
      const c = this.configuration;
      this.transport = createTransport({
        host: c.hote,
        port: c.port,
        secure: c.securise,
        ...(c.utilisateur ? { auth: { user: c.utilisateur, pass: c.motDePasse } } : {}),
        connectionTimeout: 10_000,
      });
    }
    return this.transport;
  }

  /** Renvoie true si le message a été accepté par le serveur SMTP. */
  async envoyer(c: Courriel): Promise<boolean> {
    if (!this.configuration.actif) return false;
    try {
      await this.transporteur().sendMail({
        from: this.configuration.expediteur,
        to: c.a,
        subject: c.sujet,
        html: c.html,
        text: c.texte,
        attachments: (c.piecesJointes ?? []).map((p) => ({
          filename: p.nom,
          content: p.contenu,
          ...(p.cid ? { cid: p.cid } : {}),
          ...(p.type ? { contentType: p.type } : {}),
        })),
      });
      this.journal.log(`E-mail « ${c.sujet} » envoyé à ${masquer(c.a)}`);
      return true;
    } catch (erreur) {
      this.journal.error(
        `Échec d'envoi « ${c.sujet} » à ${masquer(c.a)} : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      return false;
    }
  }
}

/** Journaux : adresse partiellement masquée (donnée personnelle). */
export function masquer(email: string): string {
  const [local = '', domaine = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domaine}`;
}
