import './pages-3d.css';

import { type ReactNode, useEffect, useState } from 'react';

import { AvatarMisandro, type Geste } from './avatar-misandro.js';
import { reduireAnimations } from './motion.js';
import { Mots, Portable, Telephone, useProgression, useSouris } from './vitrine-3d.js';

/**
 * Le design « 3D blanc » de l'accueil, appliqué à toutes les pages du site : en-tête de page avec
 * un appareil en relief, cartes qui s'inclinent sous la souris, bandeau final avec Misandro.
 */

type Visuel = 'portable' | 'telephone' | 'agent' | null;

/** En-tête de page : fond blanc quadrillé, titre qui monte mot par mot, appareil en 3D à droite. */
export function EnTetePage3D({
  etiquette,
  debut,
  accent,
  texte,
  actions,
  visuel = null,
  children,
}: {
  etiquette: string;
  debut: string;
  accent?: string;
  texte?: ReactNode;
  actions?: ReactNode;
  visuel?: Visuel;
  children?: ReactNode;
}) {
  const ref = useProgression<HTMLElement>('traversee');
  useSouris(ref);
  const nbMots = debut.split(' ').length;
  return (
    <section ref={ref} className={`p3-entete${visuel ? ' avec-visuel' : ' centre'}`}>
      <div className="v3-fond" aria-hidden>
        <span className="v3-grille" />
        <span className="v3-lueur v3-lueur-1" />
        <span className="v3-lueur v3-lueur-2" />
        <span className="v3-diagonale v3-diagonale-1" />
        <span className="v3-diagonale v3-diagonale-2" />
      </div>
      <div className="conteneur p3-entete-grille">
        <div className="p3-entete-texte">
          <p className="v3-etiquette">
            <span className="v3-carre" /> {etiquette}
          </p>
          <h1 aria-label={accent ? `${debut} ${accent}` : debut}>
            <Mots texte={debut} depart={0} />
            {accent && (
              <span className="v3-titre-accent">
                <Mots texte={accent} depart={nbMots} />
              </span>
            )}
          </h1>
          {texte && <p className="p3-chapo">{texte}</p>}
          {actions && <div className="p3-actions">{actions}</div>}
          {children}
        </div>
        {visuel && (
          <div className="p3-visuel">
            {visuel === 'portable' && (
              <div className="p3-portable">
                <Portable />
              </div>
            )}
            {visuel === 'agent' && (
              <div className="p3-portable">
                <Portable ecran={<EcranAgent />} />
              </div>
            )}
            {visuel === 'telephone' && <TelephoneAuto />}
          </div>
        )}
      </div>
    </section>
  );
}

/** Le téléphone qui passe tout seul d'un écran de l'application mobile à l'autre. */
function TelephoneAuto() {
  const [etape, setEtape] = useState(0);
  useEffect(() => {
    if (reduireAnimations()) return;
    const t = setInterval(() => setEtape((e) => (e + 1) % 4), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="p3-telephone">
      <span className="p3-orbite p3-orbite-1" aria-hidden />
      <span className="p3-orbite p3-orbite-2" aria-hidden />
      <Telephone etape={etape} />
    </div>
  );
}

/** Écran Windows avec la fenêtre de l'agent SIGP (illustration, aucune donnée réelle). */
function EcranAgent() {
  return (
    <div className="p3-bureau">
      <div className="p3-fenetre">
        <div className="p3-fenetre-titre">
          <span className="p3-fenetre-logo" />
          Agent SIGP
          <i />
          <i />
          <i />
        </div>
        <div className="p3-fenetre-corps">
          <p className="p3-machine">
            <small>Poste</small>
            <b>PC-COMPTA-03</b>
          </p>
          <ul>
            <li style={{ ['--i' as string]: 0 }}>
              <span className="ok" /> N° de série reconnu
            </li>
            <li style={{ ['--i' as string]: 1 }}>
              <span className="ok" /> Disque SSD — bon état
            </li>
            <li style={{ ['--i' as string]: 2 }}>
              <span className="ok" /> Antivirus à jour
            </li>
            <li style={{ ['--i' as string]: 3 }} className="alerte">
              <span className="ko" /> Batterie usée — 38 %
            </li>
          </ul>
          <p className="p3-bien">Rattaché au bien INF-2026-000142</p>
        </div>
      </div>
      <div className="p3-notification">
        <b>Maintenance prévenue</b>
        <small>Batterie usée sur PC-COMPTA-03</small>
      </div>
      <div className="p3-barre-taches">
        <span />
        <span />
        <span />
        <span className="actif" />
      </div>
    </div>
  );
}

/** Cartes du site qui s'inclinent en 3D sous la souris, avec un reflet de lumière. */
const CARTES = [
  '.carte-module',
  '.carte-atout',
  '.carte-offre',
  '.etapes > li',
  '.carte-formulaire',
  '.securite-carte',
].join(',');

export function useCartes3D(cle: string): void {
  useEffect(() => {
    if (reduireAnimations() || !window.matchMedia('(pointer: fine)').matches) return;
    const cartes = Array.from(document.querySelectorAll<HTMLElement>(CARTES));
    const nettoyages = cartes.map((el) => {
      el.classList.add('p3-incline');
      const formulaire = el.classList.contains('carte-formulaire');
      const force = formulaire ? 2.5 : 7;
      const bouger = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        el.classList.add('p3-actif');
        el.style.setProperty('--rx', `${((0.5 - y) * force).toFixed(2)}deg`);
        el.style.setProperty('--ry', `${((x - 0.5) * force).toFixed(2)}deg`);
        el.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
        el.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
      };
      const sortir = () => {
        el.style.setProperty('--rx', '0deg');
        el.style.setProperty('--ry', '0deg');
      };
      el.addEventListener('pointermove', bouger);
      el.addEventListener('pointerleave', sortir);
      return () => {
        el.removeEventListener('pointermove', bouger);
        el.removeEventListener('pointerleave', sortir);
      };
    });
    return () => nettoyages.forEach((n) => n());
  }, [cle]);
}

/** Bandeau final : panneau bleu quadrillé, Misandro qui salue, deux boutons. */
export function AppelFinal3D() {
  const [geste, setGeste] = useState<Geste>('repos');
  const ref = useProgression<HTMLElement>('traversee');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setGeste('coucou');
          t = setTimeout(() => setGeste('pouce'), 2600);
        } else {
          clearTimeout(t);
          setGeste('repos');
        }
      },
      { threshold: 0.5 },
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      clearTimeout(t);
    };
  }, [ref]);
  return (
    <section ref={ref} className="p3-appel">
      <div className="conteneur">
        <div className="p3-appel-panneau">
          <span className="p3-appel-grille" aria-hidden />
          <span className="p3-appel-lueur" aria-hidden />
          <div className="p3-appel-texte">
            <p className="v3-etiquette p3-etiquette-claire">
              <span className="v3-carre" /> 14 jours gratuits
            </p>
            <h2>Prêt à fiabiliser votre patrimoine ?</h2>
            <p>Créez votre espace en 2 minutes et importez vos premiers biens dès aujourd’hui.</p>
            <div className="p3-actions">
              <a href="#/inscription" className="v3-bouton p3-bouton-blanc">
                Démarrer l’essai gratuit <span aria-hidden>→</span>
              </a>
              <a href="#/demo" className="v3-bouton p3-bouton-contour">
                Parler à un expert
              </a>
            </div>
          </div>
          <div className="p3-appel-misandro" aria-hidden>
            <span className="p3-appel-bulle">Je vous accompagne !</span>
            <AvatarMisandro parle={false} geste={geste} />
          </div>
        </div>
      </div>
    </section>
  );
}
