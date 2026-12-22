import { Body, Controller, Get, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { estObjet, texte } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import { EntiteDeTravail, type ContexteEntite } from '../socle/identite/entite-de-travail.js';
import {
  AssistantService,
  type EchangeAssistant,
  LONGUEUR_MAX_QUESTION,
  type QuestionAssistant,
  type QuotaAssistant,
  type ReponseAssistant,
} from './assistant.service.js';

const VUE = /^[a-z0-9-]{1,60}$/;

function page(v: unknown, champ: string): { vue: string; titre: string } {
  if (!estObjet(v)) throw new ErreurMetier('REQUETE_INVALIDE', `${champ} invalide.`);
  const vue = texte(v['vue'], 60, true);
  if (!VUE.test(vue)) throw new ErreurMetier('REQUETE_INVALIDE', `${champ}.vue invalide.`);
  return { vue, titre: texte(v['titre'], 120, true) };
}

function lireQuestion(corps: unknown): QuestionAssistant {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const question = texte(corps['question'], LONGUEUR_MAX_QUESTION, true);
  if (question.length < 2) throw new ErreurMetier('REQUETE_INVALIDE', 'Écrivez votre question.');
  const pages = Array.isArray(corps['pages']) ? corps['pages'].slice(0, 150) : [];
  const historique = Array.isArray(corps['historique']) ? corps['historique'].slice(-6) : [];
  return {
    question,
    page: page(corps['page'], 'page'),
    pages: pages.map((p, i) => page(p, `pages[${i}]`)),
    historique: historique.map((e): EchangeAssistant => {
      if (!estObjet(e)) throw new ErreurMetier('REQUETE_INVALIDE', 'historique invalide.');
      return {
        role: e['role'] === 'assistant' ? 'assistant' : 'utilisateur',
        texte: texte(e['texte'], 4000, true),
      };
    }),
  };
}

/**
 * Assistant d'aide (IA). Seuls partent chez le fournisseur : la question, la page ouverte, le rôle,
 * l'offre et la liste des pages autorisées. Aucune donnée de l'espace (biens, noms, montants).
 */
@Controller('api/v1/assistant')
@UseGuards(GardeAuthentification)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly assistant: AssistantService) {}

  @Get('quota')
  quota(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<QuotaAssistant & { actif: boolean }> {
    return this.assistant.quota(contexte.entiteIds[0]!);
  }

  @Post('questions')
  @HttpCode(200)
  questions(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<ReponseAssistant> {
    return this.assistant.repondre(contexte.entiteIds[0]!, requete.acteur!.profils, lireQuestion(corps));
  }

  @Post('avis')
  @HttpCode(204)
  async avis(@EntiteDeTravail(false) contexte: ContexteEntite, @Body() corps: unknown): Promise<void> {
    if (!estObjet(corps) || typeof corps['utile'] !== 'boolean') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'utile (vrai ou faux) attendu.');
    }
    await this.assistant.avis(contexte.entiteIds[0]!, corps['utile']);
  }
}
