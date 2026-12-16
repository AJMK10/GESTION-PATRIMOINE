import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  Res,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { uuid } from '../referentiel/http.js';
import { signerCorps } from './facturation.js';
import { FacturationService } from './facturation.service.js';
import { JekoClient } from './jeko.client.js';

/**
 * Routes publiques de paiement :
 *  - webhooks Jèko et Paystack (signature HMAC vérifiée sur le corps brut) ;
 *  - retour du navigateur depuis la page Paystack ;
 *  - page de paiement simulée (mode SIMULATION uniquement, 404 sinon).
 */
@Controller('api/v1/public')
export class PaiementsPublicsController {
  constructor(
    @Inject(FacturationService) private readonly facturation: FacturationService,
    @Inject(JekoClient) private readonly jeko: JekoClient,
  ) {}

  @Post('webhooks/jeko')
  async webhook(
    @Req() requete: RawBodyRequest<FastifyRequest>,
    @Headers('jeko-signature') signature: string | undefined,
    @Headers('jeko-event') evenement: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<{ traitement: string }> {
    if (!requete.rawBody) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps brut indisponible.');
    const r = await this.facturation.traiterWebhook(requete.rawBody, signature, evenement);
    void reponse.status(r.statut);
    return { traitement: r.traitement };
  }

  @Post('webhooks/paystack')
  async webhookPaystack(
    @Req() requete: RawBodyRequest<FastifyRequest>,
    @Headers('x-paystack-signature') signature: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<{ traitement: string }> {
    if (!requete.rawBody) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps brut indisponible.');
    const r = await this.facturation.traiterWebhookPaystack(requete.rawBody, signature);
    void reponse.status(r.statut);
    return { traitement: r.traitement };
  }

  /** Simple redirection vers l'écran Abonnement, qui relit le paiement : ce retour ne confirme rien. */
  @Get('paiements/:id/retour')
  retour(@Param('id') id: string, @Query('annule') annule: unknown, @Res() reponse: FastifyReply): void {
    const cible = `${this.jeko.configuration.urlApplication}/#abonnement?paiement=${uuid(id, 'id')}`;
    void reponse.redirect(annule === '1' ? `${cible}&retour=echec` : cible, 302);
  }

  @Get('paiements/simulation/:id')
  pageSimulation(@Param('id') id: string, @Res({ passthrough: true }) reponse: FastifyReply): string {
    const s = this.simulationOuIntrouvable(id);
    void reponse.header('content-type', 'text/html; charset=utf-8');
    return pageSimulation(s.id, s.montant, s.moyen);
  }

  @Post('paiements/simulation/:id')
  @HttpCode(200)
  async clotureSimulation(@Param('id') id: string, @Body() corps: unknown): Promise<{ redirection: string }> {
    const s = this.simulationOuIntrouvable(id);
    const succes = (corps as { issue?: unknown } | null)?.issue === 'succes';
    this.jeko.cloturerSimulation(id, succes ? 'success' : 'error');
    if (succes) {
      // Même chemin que la production : webhook signé → relecture de la demande → confirmation.
      const brut = Buffer.from(
        JSON.stringify({
          id: `txn_${id}`,
          status: 'success',
          fees: 0,
          paymentMethod: s.moyen,
          transactionType: 'payment',
          transactionDetails: { id, reference: s.reference },
        }),
        'utf8',
      );
      await this.facturation.traiterWebhook(
        brut,
        signerCorps(brut, this.jeko.configuration.secretWebhook),
        'TRANSACTION_COMPLETED',
      );
    }
    return { redirection: succes ? s.urlSucces : s.urlEchec };
  }

  private simulationOuIntrouvable(id: string) {
    const s = this.jeko.configuration.mode === 'SIMULATION' ? this.jeko.simulation(id) : undefined;
    if (!s) throw new NotFoundException();
    return s;
  }
}

const LIBELLES_MOYENS: Record<string, string> = {
  wave: 'Wave',
  orange: 'Orange Money',
  mtn: 'MTN Mobile Money',
  moov: 'Moov Money',
  djamo: 'Djamo',
};

function pageSimulation(id: string, montant: number, moyen: string): string {
  const montantTexte = new Intl.NumberFormat('fr-FR').format(montant);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Paiement simulé — Jèko</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f5f9;font-family:Inter,system-ui,sans-serif;color:#0b1f3a}
.carte{background:#fff;border-radius:18px;box-shadow:0 20px 50px rgba(11,31,58,.15);padding:32px;width:min(400px,92vw);text-align:center}
.bandeau{background:#fef3c7;color:#92400e;border-radius:10px;padding:8px 12px;font-size:13px;font-weight:600;margin-bottom:20px}
.montant{font-size:34px;font-weight:800;margin:6px 0}.moyen{color:#64748b;margin-bottom:24px}
button{width:100%;padding:14px;border-radius:10px;border:0;font:inherit;font-weight:700;cursor:pointer;margin-top:10px}
#payer{background:#16a34a;color:#fff}#refuser{background:#fff;color:#b91c1c;border:1px solid #fecaca}
</style></head><body><div class="carte">
<div class="bandeau">MODE SIMULATION — aucun argent réel</div>
<div>Montant à payer</div><div class="montant">${montantTexte} FCFA</div>
<div class="moyen">via ${LIBELLES_MOYENS[moyen] ?? moyen}</div>
<button id="payer" type="button">Confirmer le paiement</button>
<button id="refuser" type="button">Refuser / annuler</button>
</div><script>
async function clore(issue){
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  const r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({issue})});
  const d=await r.json();location.href=d.redirection;
}
document.getElementById('payer').onclick=()=>clore('succes');
document.getElementById('refuser').onclick=()=>clore('echec');
</script><!-- ${id} --></body></html>`;
}
