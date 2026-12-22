import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';

type Nature = 'PANNE' | 'CASSE' | 'VOL' | 'DANGER' | 'AUTRE' | 'SUGGESTION';
type StatutSuggestion = 'RECU' | 'LU' | 'RETENU' | 'CLASSE';
type Etat = StatutSuggestion | 'PRIS_EN_CHARGE' | 'TRAITE' | 'REJETE';

type SignalementAgent = {
  id: string;
  numero: string;
  nature: Nature;
  description: string;
  urgence: 'NORMALE' | 'HAUTE';
  nomDeclarant: string | null;
  contactDeclarant: string | null;
  statut: StatutSuggestion;
  etat: Etat;
  bien: { id: string; code: string; libelle: string } | null;
  demandeIntervention: { id: string; numero: string | null; statut: string } | null;
  photoDocumentId: string | null;
  creeLe: string;
  version: number;
};

type Page = { donnees: SignalementAgent[]; total: number; nonLus: number };
type Reglage = { actif: boolean; lienAffiche: string; organisation: string };

const NATURES: Record<Nature, string> = {
  PANNE: 'Panne',
  CASSE: 'Casse',
  VOL: 'Vol ou disparition',
  DANGER: 'Danger',
  AUTRE: 'Autre problème',
  SUGGESTION: 'Suggestion',
};

const ETATS: Record<Etat, { texte: string; ton: string }> = {
  RECU: { texte: 'Nouveau', ton: 'sig-info' },
  LU: { texte: 'Lue', ton: 'sig-neutre' },
  RETENU: { texte: 'Retenue', ton: 'sig-succes' },
  CLASSE: { texte: 'Classée', ton: 'sig-neutre' },
  PRIS_EN_CHARGE: { texte: 'Pris en charge', ton: 'sig-attention' },
  TRAITE: { texte: 'Réparé', ton: 'sig-succes' },
  REJETE: { texte: 'Rejeté', ton: 'sig-neutre' },
};

type Proprietes = {
  entiteId: string;
  peutTraiter: boolean;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/**
 * Pannes, problèmes et suggestions envoyés par les agents sans compte (QR des étiquettes et affiche du
 * service). Les problèmes sont aussi des demandes d'intervention (Réparations et entretien).
 */
export function SignalementsAgents({ entiteId, peutTraiter, onNaviguer }: Proprietes) {
  const [onglet, setOnglet] = useState<'SUGGESTIONS' | 'PROBLEMES'>('SUGGESTIONS');
  const [page, setPage] = useState<Page | null>(null);
  const [reglage, setReglage] = useState<Reglage | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  const charger = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([
        appeler<Page>(`/api/v1/signalements-agents?type=${onglet}&taille=100`, { entiteId }),
        appeler<Reglage>('/api/v1/signalements-agents/reglage', { entiteId }),
      ]);
      setPage(p);
      setReglage(r);
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, [entiteId, onglet]);

  useEffect(() => {
    void charger();
  }, [charger]);

  const changerStatut = async (s: SignalementAgent, statut: StatutSuggestion) => {
    try {
      await appeler(`/api/v1/signalements-agents/${s.id}/statut`, {
        entiteId,
        method: 'POST',
        corps: { statut },
        ifMatch: String(s.version),
      });
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Modification impossible.');
    }
  };

  const basculer = async () => {
    if (!reglage) return;
    setOccupe(true);
    try {
      setReglage(
        await appeler<Reglage>('/api/v1/signalements-agents/reglage', {
          entiteId,
          method: 'PUT',
          corps: { actif: !reglage.actif },
        }),
      );
      setMessage(
        reglage.actif
          ? '✓ Signalement sans compte désactivé : les QR affichent désormais un message de refus.'
          : '✓ Signalement sans compte activé.',
      );
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Réglage impossible.');
    } finally {
      setOccupe(false);
    }
  };

  const telechargerAffiche = async () => {
    setOccupe(true);
    try {
      const r = await fetch('/api/v1/signalements-agents/affiche', { headers: { 'x-entite-id': entiteId } });
      if (!r.ok) throw new Error('Affiche indisponible.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'affiche-signaler-un-probleme.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Affiche indisponible.');
    } finally {
      setOccupe(false);
    }
  };

  const voirPhoto = async (documentId: string) => {
    try {
      const lien = await appeler<{ url: string }>(`/api/v1/documents/${documentId}/contenu`, { entiteId });
      window.open(lien.url, '_blank', 'noopener');
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Photo indisponible.');
    }
  };

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Signalements des agents</h1>
            <p>
              Pannes et idées envoyées sans compte, en scannant l’étiquette d’un bien ou l’affiche du service.
            </p>
          </div>
          <div className="org-actions">
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => void telechargerAffiche()}
              disabled={occupe}
            >
              Imprimer l’affiche du service
            </button>
          </div>
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {reglage && (
            <div className={`signalement-reglage${reglage.actif ? '' : ' inactif'}`}>
              <div>
                <strong>Signalement sans compte : {reglage.actif ? 'activé' : 'désactivé'}</strong>
                <span>
                  {reglage.actif
                    ? 'Tout agent qui scanne une étiquette peut signaler un problème ou faire une suggestion.'
                    : 'Les QR des étiquettes et de l’affiche n’acceptent plus d’envoi.'}
                </span>
              </div>
              {peutTraiter && (
                <button
                  type="button"
                  className="bouton bouton-secondaire"
                  onClick={() => void basculer()}
                  disabled={occupe}
                >
                  {reglage.actif ? 'Désactiver' : 'Activer'}
                </button>
              )}
            </div>
          )}

          <div className="onglets" role="tablist" style={{ marginBottom: '1rem' }}>
            <button
              type="button"
              role="tab"
              aria-selected={onglet === 'SUGGESTIONS'}
              className={onglet === 'SUGGESTIONS' ? 'actif' : undefined}
              onClick={() => setOnglet('SUGGESTIONS')}
            >
              Boîte à suggestions
              {page && page.nonLus > 0 ? ` (${page.nonLus} nouvelle${page.nonLus > 1 ? 's' : ''})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={onglet === 'PROBLEMES'}
              className={onglet === 'PROBLEMES' ? 'actif' : undefined}
              onClick={() => setOnglet('PROBLEMES')}
            >
              Pannes et problèmes
            </button>
          </div>

          {page && page.donnees.length === 0 ? (
            <div className="empty-state">
              <strong>{onglet === 'SUGGESTIONS' ? 'Aucune suggestion' : 'Aucun problème signalé'}</strong>
              <span>
                Collez l’affiche du service dans les couloirs et imprimez les nouvelles étiquettes : les
                agents pourront signaler en un scan.
              </span>
            </div>
          ) : (
            <ul className="liste-signalements">
              {(page?.donnees ?? []).map((s) => {
                const etat = ETATS[s.etat];
                return (
                  <li key={s.id} className={s.urgence === 'HAUTE' ? 'urgent' : ''}>
                    <div className="liste-signalements-tete">
                      <span className={`badge sig-etat ${etat.ton}`}>{etat.texte}</span>
                      <strong>{NATURES[s.nature]}</strong>
                      {s.urgence === 'HAUTE' && <span className="badge sig-etat sig-danger">Urgent</span>}
                      <span className="liste-signalements-date">
                        {s.numero} ·{' '}
                        {new Date(s.creeLe).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    {s.bien && (
                      <p className="liste-signalements-bien">
                        {s.bien.libelle} <span>({s.bien.code})</span>
                      </p>
                    )}
                    <p className="liste-signalements-texte">{s.description}</p>
                    <div className="liste-signalements-pied">
                      <span>
                        {s.nomDeclarant || s.contactDeclarant
                          ? `Par ${[s.nomDeclarant, s.contactDeclarant].filter(Boolean).join(' — ')}`
                          : 'Agent anonyme'}
                      </span>
                      <span className="org-actions">
                        {s.photoDocumentId && (
                          <button
                            type="button"
                            className="bouton-texte"
                            onClick={() => void voirPhoto(s.photoDocumentId!)}
                          >
                            Voir la photo
                          </button>
                        )}
                        {s.demandeIntervention && onNaviguer && (
                          <button type="button" className="bouton-texte" onClick={() => onNaviguer('gmao')}>
                            Demande {s.demandeIntervention.numero ?? ''} →
                          </button>
                        )}
                        {s.nature === 'SUGGESTION' && peutTraiter && (
                          <>
                            {s.statut === 'RECU' && (
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                onClick={() => void changerStatut(s, 'LU')}
                              >
                                Marquer lue
                              </button>
                            )}
                            {s.statut !== 'RETENU' && (
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                onClick={() => void changerStatut(s, 'RETENU')}
                              >
                                Retenir
                              </button>
                            )}
                            {s.statut !== 'CLASSE' && (
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                onClick={() => void changerStatut(s, 'CLASSE')}
                              >
                                Classer
                              </button>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
