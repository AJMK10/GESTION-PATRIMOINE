import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

/**
 * Envoi d'e-mails transactionnels.
 *  - développement : SMTP (Mailpit localhost:1025, boîte visible sur http://localhost:8025, ou un
 *    vrai compte SMTP de test) ;
 *  - production : API HTTP Brevo (BREVO_API_KEY), car Render bloque les ports SMTP sortants
 *    (25/465/587) sur les services web gratuits. Le SMTP reste utilisable en production si
 *    BREVO_API_KEY n'est pas renseignée (ex. hébergement sans ce blocage).
 * Un e-mail en échec est journalisé mais ne fait jamais échouer l'action métier qui l'a déclenché.
 */
export interface Courriel {
  a: string;
  sujet: string;
  html: string;
  texte: string;
  /** Adresse qui reçoit les réponses (sinon : celle de l'expéditeur technique). */
  repondreA?: string;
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
    // Quand elle est renseignée, l'API HTTP Brevo remplace le SMTP ci-dessus pour l'envoi.
    brevoApiKey: env['BREVO_API_KEY'] ?? '',
  };
}

/** Sépare « Nom <email> » en ses deux parties (l'API Brevo exige l'adresse et le nom séparément). */
export function analyserExpediteur(expediteur: string): { email: string; name?: string } {
  const valeur = expediteur.trim();
  const correspondance = /^(.*)<(.+)>$/.exec(valeur);
  if (!correspondance) return { email: valeur };
  const nom = correspondance[1]!.trim();
  return { email: correspondance[2]!.trim(), ...(nom ? { name: nom } : {}) };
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

  private async envoyerViaSmtp(c: Courriel): Promise<void> {
    await this.transporteur().sendMail({
      from: this.configuration.expediteur,
      to: c.a,
      ...(c.repondreA ? { replyTo: c.repondreA } : {}),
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
  }

  /**
   * L'API Brevo ne supporte pas les pièces jointes inline (cid:) : celles qui en portent un sont
   * intégrées directement dans le HTML en data URI, et exclues du tableau "attachment" (qui ne
   * sert plus qu'aux vraies pièces jointes, sans cid).
   */
  private async envoyerViaBrevo(c: Courriel): Promise<void> {
    let html = c.html;
    const piecesInline = (c.piecesJointes ?? []).filter((p) => p.cid);
    const piecesSeparees = (c.piecesJointes ?? []).filter((p) => !p.cid);
    for (const p of piecesInline) {
      const type = p.type ?? 'application/octet-stream';
      const dataUri = `data:${type};base64,${p.contenu.toString('base64')}`;
      html = html.replaceAll(`cid:${p.cid}`, dataUri);
    }
    const expediteur = analyserExpediteur(this.configuration.expediteur);
    const reponse = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'api-key': this.configuration.brevoApiKey,
      },
      body: JSON.stringify({
        sender: expediteur,
        to: [{ email: c.a }],
        ...(c.repondreA ? { replyTo: { email: c.repondreA } } : {}),
        subject: c.sujet,
        htmlContent: html,
        textContent: c.texte,
        ...(piecesSeparees.length > 0
          ? {
              attachment: piecesSeparees.map((p) => ({
                name: p.nom,
                content: p.contenu.toString('base64'),
              })),
            }
          : {}),
      }),
    });
    if (!reponse.ok) {
      throw new Error(`Brevo a répondu ${reponse.status} : ${await reponse.text()}`);
    }
  }

  /** Renvoie true si le message a été accepté par le transport (SMTP ou API Brevo). */
  async envoyer(c: Courriel): Promise<boolean> {
    if (!this.configuration.actif) return false;
    try {
      if (this.configuration.brevoApiKey) {
        await this.envoyerViaBrevo(c);
      } else {
        await this.envoyerViaSmtp(c);
      }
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
