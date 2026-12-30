import { useEffect, useRef, useState } from 'react';
import type { ActiviteInventaire } from '@sigp/contracts';

import { appeler } from './api.js';
import { Trait } from './trait.js';

type Evenement = ActiviteInventaire['evenements'][number];
type Jauge = ActiviteInventaire['campagnes'][number];

/** Intervalle d'interrogation : assez court pour voir arriver les ordinateurs « en direct ». */
const INTERVALLE_MS = 10_000;
const DUREE_CARTE_MS = 8_000;
/** Au-delà, une seule carte résume les arrivées (un parc entier qui remonte d'un coup). */
const CARTES_MAX = 3;

/** Prévenu à chaque remontée : la fenêtre « Où en est le comptage ? » se met à jour aussitôt. */
export const EVENEMENT_REMONTEE = 'sigp:remontee';

interface Carte {
  id: string;
  titre: string;
  texte: string;
  moyen: Evenement['moyen'];
  jauge: Jauge | null;
  avant: number | null;
}

export function nomEvenement(e: Evenement): string {
  const bien = [e.libelle, e.codeBien ? `(${e.codeBien})` : null].filter(Boolean).join(' ');
  if (e.moyen === 'AGENT_SIGP') return [e.nomMachine, bien].filter(Boolean).join(' · ') || 'Ordinateur';
  return bien || 'Code inconnu';
}

/**
 * Remontées en direct : pendant un inventaire en cours, chaque ordinateur signalé par l'Agent SIGP
 * (et chaque bien scanné au téléphone) s'annonce par une carte en bas de l'écran, avec la jauge de
 * l'inventaire qui avance. Rien n'est affiché quand aucun inventaire n'est ouvert.
 */
export function RemonteesDirect({
  entiteId,
  actif,
  onOuvrir,
}: {
  entiteId: string;
  actif: boolean;
  onOuvrir: () => void;
}) {
  const [cartes, setCartes] = useState<Carte[]>([]);
  const depuis = useRef<string | null>(null);
  const vus = useRef(new Set<string>());
  const pourcentages = useRef(new Map<string, number>());

  useEffect(() => {
    if (!actif) return;
    depuis.current = null;
    vus.current = new Set();
    pourcentages.current = new Map();
    let arrete = false;
    let minuterie: number | undefined;

    async function interroger() {
      if (document.visibilityState === 'visible') {
        try {
          const premier = depuis.current === null;
          const a = await appeler<ActiviteInventaire>(
            `/api/v1/campagnes-inventaire/activite${premier ? '' : `?depuis=${encodeURIComponent(depuis.current!)}`}`,
            { entiteId },
          );
          if (arrete) return;
          depuis.current = a.maintenant;
          const nouveaux = a.evenements.filter((e) => !vus.current.has(e.id));
          nouveaux.forEach((e) => vus.current.add(e.id));
          const jauges = new Map(a.campagnes.map((c) => [c.campagneId, c]));
          // Au premier appel, ce qui est déjà arrivé n'est pas annoncé : seulement la suite.
          if (!premier && nouveaux.length > 0) {
            annoncer(nouveaux, jauges);
            window.dispatchEvent(new CustomEvent(EVENEMENT_REMONTEE));
          }
          for (const c of a.campagnes) pourcentages.current.set(c.campagneId, c.pourcentage);
        } catch {
          /* réseau coupé ou droits changés : on réessaie au tour suivant */
        }
      }
      if (!arrete) minuterie = window.setTimeout(() => void interroger(), INTERVALLE_MS);
    }

    function annoncer(nouveaux: Evenement[], jauges: Map<string, Jauge>) {
      const ajout: Carte[] = [];
      if (nouveaux.length > CARTES_MAX) {
        const premier = nouveaux[0]!;
        const agents = nouveaux.filter((e) => e.moyen === 'AGENT_SIGP').length;
        ajout.push({
          id: `groupe-${premier.id}`,
          titre: `${nouveaux.length} équipements viennent de remonter`,
          texte:
            agents === nouveaux.length
              ? 'Signalés par l’Agent SIGP.'
              : agents > 0
                ? `${agents} par l’Agent SIGP, ${nouveaux.length - agents} scannés au téléphone.`
                : 'Scannés au téléphone.',
          moyen: premier.moyen,
          jauge: jauges.get(premier.campagneId) ?? null,
          avant: pourcentages.current.get(premier.campagneId) ?? null,
        });
      } else {
        for (const e of [...nouveaux].reverse()) {
          ajout.push({
            id: e.id,
            titre:
              e.moyen === 'AGENT_SIGP'
                ? 'Équipement remonté par l’Agent SIGP'
                : e.lie
                  ? 'Bien scanné au téléphone'
                  : 'Code scanné hors fichier',
            texte: nomEvenement(e),
            moyen: e.moyen,
            jauge: jauges.get(e.campagneId) ?? null,
            avant: pourcentages.current.get(e.campagneId) ?? null,
          });
        }
      }
      setCartes((c) => [...c, ...ajout].slice(-CARTES_MAX));
    }

    void interroger();
    return () => {
      arrete = true;
      window.clearTimeout(minuterie);
    };
  }, [actif, entiteId]);

  if (cartes.length === 0) return null;
  return (
    <div className="remontees-pile" aria-live="polite" aria-relevant="additions">
      {cartes.map((c) => (
        <CarteRemontee
          key={c.id}
          carte={c}
          onFin={() => setCartes((l) => l.filter((x) => x.id !== c.id))}
          onOuvrir={onOuvrir}
        />
      ))}
    </div>
  );
}

function CarteRemontee({
  carte,
  onFin,
  onOuvrir,
}: {
  carte: Carte;
  onFin: () => void;
  onOuvrir: () => void;
}) {
  const [sortant, setSortant] = useState(false);
  const pct = carte.jauge ? Math.min(100, Math.max(0, carte.jauge.pourcentage)) : null;
  // La barre part de l'ancien pourcentage puis glisse jusqu'au nouveau.
  const [largeur, setLargeur] = useState(carte.avant ?? 0);
  const affiche = useCompteur(pct ?? 0, carte.avant ?? 0);
  // La pile se redessine à chaque nouvelle carte : la minuterie ne doit pas repartir pour autant.
  const fin = useRef(onFin);
  fin.current = onFin;

  useEffect(() => {
    const t0 = window.setTimeout(() => setLargeur(pct ?? 0), 60);
    const t1 = window.setTimeout(() => setSortant(true), DUREE_CARTE_MS - 320);
    const t2 = window.setTimeout(() => fin.current(), DUREE_CARTE_MS);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [pct]);

  return (
    <div className={`remontee-carte${sortant ? ' remontee-sortante' : ''}`} role="status">
      <button
        type="button"
        className="remontee-corps"
        onClick={() => {
          onOuvrir();
          onFin();
        }}
        title="Voir l’inventaire"
      >
        <span className={`remontee-icone remontee-${carte.moyen === 'AGENT_SIGP' ? 'agent' : 'telephone'}`}>
          <Trait nom={carte.moyen === 'AGENT_SIGP' ? 'monitor' : 'smartphone'} />
        </span>
        <span className="remontee-texte">
          <strong>{carte.titre}</strong>
          <span>{carte.texte}</span>
          {carte.jauge && (
            <span className="remontee-jauge">
              <span className="remontee-jauge-titre">
                <span>{carte.jauge.code}</span>
                <span>
                  {carte.jauge.constates}/{carte.jauge.attendus} · <b>{Math.round(affiche)} %</b>
                </span>
              </span>
              <span className="avancement-barre avancement-barre-sm avancement-direct" aria-hidden>
                <span style={{ width: `${largeur}%` }} />
              </span>
            </span>
          )}
        </span>
      </button>
      <button type="button" className="remontee-fermer" onClick={onFin} aria-label="Fermer">
        ×
      </button>
    </div>
  );
}

/** Nombre qui défile de « depuis » jusqu'à « cible » (environ 0,8 s), pour voir la jauge avancer. */
export function useCompteur(cible: number, depuis?: number): number {
  const [valeur, setValeur] = useState(depuis ?? cible);
  const courant = useRef(depuis ?? cible);
  useEffect(() => {
    const debut = courant.current;
    if (debut === cible) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      courant.current = cible;
      setValeur(cible);
      return;
    }
    const t0 = performance.now();
    let image = 0;
    const pas = (t: number) => {
      const p = Math.min(1, (t - t0) / 800);
      const v = debut + (cible - debut) * (1 - Math.pow(1 - p, 3));
      courant.current = v;
      setValeur(v);
      if (p < 1) image = requestAnimationFrame(pas);
    };
    image = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(image);
  }, [cible]);
  return valeur;
}
