import { type CSSProperties, useEffect, useRef, useState } from 'react';

/**
 * Motion design du site vitrine : apparitions au défilement, compteurs, illustrations animées.
 * Tout est désactivé si l'utilisateur a demandé à réduire les animations (prefers-reduced-motion).
 * Les illustrations sont stylisées : aucune donnée réelle, aucune statistique inventée.
 */

export const reduireAnimations = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Révèle les éléments [data-apparition] quand ils entrent dans l'écran (à rappeler à chaque page). */
export function useApparitions(cle: string): void {
  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-apparition]:not(.apparu)'));
    if (reduireAnimations() || !('IntersectionObserver' in window)) {
      elements.forEach((e) => e.classList.add('apparu'));
      return;
    }
    const observateur = new IntersectionObserver(
      (entrees) => {
        for (const entree of entrees) {
          if (entree.isIntersecting) {
            entree.target.classList.add('apparu');
            observateur.unobserve(entree.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    elements.forEach((e) => observateur.observe(e));
    return () => observateur.disconnect();
  }, [cle]);
}

/** Délai d'apparition en cascade (style à poser sur un élément [data-apparition]). */
export const delai = (rang: number): CSSProperties => ({ ['--delai' as string]: `${rang * 90}ms` });

/** Vrai dès que l'élément devient visible (une seule fois). */
function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduireAnimations() || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const o = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setVisible(true);
        o.disconnect();
      }
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, visible];
}

/** Nombre qui « défile » jusqu'à sa valeur quand il devient visible. */
export function Compteur({
  valeur,
  suffixe = '',
  duree = 1400,
}: {
  valeur: number;
  suffixe?: string;
  duree?: number;
}) {
  const [ref, visible] = useVisible<HTMLSpanElement>();
  const [affiche, setAffiche] = useState(0);
  useEffect(() => {
    if (!visible) return;
    if (reduireAnimations()) {
      setAffiche(valeur);
      return;
    }
    const debut = performance.now();
    let image = 0;
    const pas = (t: number) => {
      const p = Math.min(1, (t - debut) / duree);
      setAffiche(Math.round(valeur * (1 - Math.pow(1 - p, 3))));
      if (p < 1) image = requestAnimationFrame(pas);
    };
    image = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(image);
  }, [visible, valeur, duree]);
  return (
    <span ref={ref}>
      {new Intl.NumberFormat('fr-FR').format(affiche)}
      {suffixe}
    </span>
  );
}

/* ================================================================== Héros : produit animé */

const EVENEMENTS = [
  { icone: '✓', ton: 'vert', texte: 'Bien conforme — Bureau 204' },
  { icone: '⇄', ton: 'ambre', texte: 'Écart : bien déplacé au 2ᵉ étage' },
  { icone: '₣', ton: 'bleu', texte: 'Dotation calculée — 681 100' },
  { icone: '✓', ton: 'vert', texte: 'Inventaire synchronisé (42 biens)' },
] as const;

export function ApercuAnime() {
  const [rang, setRang] = useState(0);
  useEffect(() => {
    if (reduireAnimations()) return;
    const t = setInterval(() => setRang((r) => (r + 1) % EVENEMENTS.length), 2600);
    return () => clearInterval(t);
  }, []);
  const evenement = EVENEMENTS[rang]!;
  const barres = [48, 66, 54, 82, 61, 90, 72];
  return (
    <div className="apercu anime" aria-hidden>
      <div className="apercu-barre">
        <span />
        <span />
        <span />
        <em>sigp · tableau de bord</em>
      </div>
      <div className="apercu-corps">
        <div className="apercu-kpis">
          <div className="apercu-kpi">
            <small>Biens actifs</small>
            <b>
              <Compteur valeur={12480} />
            </b>
          </div>
          <div className="apercu-kpi">
            <small>Valeur nette (M FCFA)</small>
            <b>
              <Compteur valeur={4215} />
            </b>
          </div>
          <div className="apercu-kpi">
            <small>Inventaire</small>
            <b>
              <Compteur valeur={96} suffixe=" %" />
            </b>
          </div>
        </div>
        <div className="apercu-graphe">
          {barres.map((h, i) => (
            <span key={i} style={{ height: `${h}%`, animationDelay: `${300 + i * 90}ms` }} />
          ))}
        </div>
        <div className="apercu-lignes">
          {[
            ['Ordinateur portable — Direction financière', 'p0'],
            ['Véhicule Toyota Hilux — Parc auto', 'p1'],
            ['Climatiseur 24 000 BTU — Siège', 'p2'],
          ].map(([l, c], i) => (
            <div key={l} className="apercu-ligne" style={{ animationDelay: `${900 + i * 160}ms` }}>
              <span className={`pastille ${c}`} />
              {l}
            </div>
          ))}
        </div>
      </div>
      <div className="apercu-mobile">
        <div className="apercu-mobile-ecran">
          <div className="apercu-qr" />
          <span className="apercu-balayage" />
        </div>
        <small>Scan · hors ligne</small>
      </div>
      <div key={rang} className={`apercu-evenement ton-${evenement.ton}`}>
        <span>{evenement.icone}</span>
        {evenement.texte}
      </div>
    </div>
  );
}

/* ================================================================== Comment ça marche */

const ETAPES_FLUX = [
  {
    titre: 'Importez votre parc',
    texte:
      'Reprenez vos fichiers Excel : contrôle ligne par ligne, rejets expliqués, biens créés avec leur valeur et leur historique.',
  },
  {
    titre: 'Étiquetez vos biens',
    texte:
      'Chaque bien reçoit un code unique et une étiquette QR imprimable, rattachée à sa localisation et à son détenteur.',
  },
  {
    titre: 'Inventoriez au smartphone',
    texte:
      'Vos agents scannent les étiquettes, même sans réseau. Présent, déplacé, abîmé : chaque constat est daté et localisé.',
  },
  {
    titre: 'Rapprochez et comptabilisez',
    texte:
      'SIGP compare le théorique et le physique, fait valider les écarts, calcule les amortissements et génère les écritures.',
  },
] as const;

function IllustrationImport() {
  return (
    <div className="illu illu-import">
      <div className="illu-fichier">
        <b>patrimoine.xlsx</b>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} style={{ animationDelay: `${i * 220}ms` }} />
        ))}
      </div>
      <div className="illu-fleche">→</div>
      <div className="illu-base">
        <b>SIGP</b>
        {['✓ 1 248 biens créés', '✓ Valeurs reprises', '⚠ 3 lignes à corriger'].map((t, i) => (
          <small key={t} style={{ animationDelay: `${900 + i * 300}ms` }}>
            {t}
          </small>
        ))}
      </div>
    </div>
  );
}

function IllustrationEtiquette() {
  return (
    <div className="illu illu-etiquette">
      <div className="illu-imprimante">
        <span />
      </div>
      <div className="illu-etiquette-carte">
        <div className="illu-qr" />
        <div>
          <b>PILOTE-INFO-2026-000128</b>
          <small>Ordinateur portable</small>
          <small>Bureau 204 · Direction financière</small>
        </div>
      </div>
    </div>
  );
}

function IllustrationScan() {
  return (
    <div className="illu illu-scan">
      <div className="illu-telephone">
        <div className="illu-viseur">
          <div className="illu-qr petit" />
          <span className="illu-balayage" />
        </div>
        <div className="illu-constats">
          {['Présent', 'Présent', 'Déplacé'].map((t, i) => (
            <small
              key={i}
              className={t === 'Déplacé' ? 'ecart' : ''}
              style={{ animationDelay: `${700 + i * 450}ms` }}
            >
              {t === 'Déplacé' ? '⇄' : '✓'} {t}
            </small>
          ))}
        </div>
      </div>
      <div className="illu-nuage" style={{ animationDelay: '2.1s' }}>
        ⇡ Synchronisé
      </div>
    </div>
  );
}

function IllustrationCompta() {
  return (
    <div className="illu illu-compta">
      <div className="illu-colonnes">
        <div>
          <b>Théorique</b>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} />
          ))}
        </div>
        <div className="illu-liens">
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={i === 2 ? 'ecart' : ''} style={{ animationDelay: `${300 + i * 200}ms` }} />
          ))}
        </div>
        <div>
          <b>Physique</b>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={i === 2 ? 'ecart' : ''} />
          ))}
        </div>
      </div>
      <div className="illu-ecriture">
        <small>Écriture générée</small>
        <code>681 · Dotations aux amortissements</code>
        <code>284 · Amortissements du matériel</code>
      </div>
    </div>
  );
}

const ILLUSTRATIONS = [IllustrationImport, IllustrationEtiquette, IllustrationScan, IllustrationCompta];
const DUREE_ETAPE = 5200;

export function CommentCaMarche() {
  const [actif, setActif] = useState(0);
  const [pause, setPause] = useState(false);
  useEffect(() => {
    if (pause || reduireAnimations()) return;
    const t = setTimeout(() => setActif((a) => (a + 1) % ETAPES_FLUX.length), DUREE_ETAPE);
    return () => clearTimeout(t);
  }, [actif, pause]);
  const Illustration = ILLUSTRATIONS[actif]!;
  return (
    <section className="section section-claire" id="comment-ca-marche">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Comment ça marche</p>
          <h2>De votre fichier Excel à la liasse fiscale, en quatre étapes</h2>
          <p>SIGP accompagne tout le cycle : vous n’avez qu’à suivre le fil.</p>
        </div>
        <div
          className="flux"
          data-apparition
          onMouseEnter={() => setPause(true)}
          onMouseLeave={() => setPause(false)}
        >
          <ol className="flux-onglets" role="tablist" aria-label="Étapes">
            {ETAPES_FLUX.map((e, i) => (
              <li key={e.titre}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={actif === i}
                  className={actif === i ? 'actif' : undefined}
                  onClick={() => setActif(i)}
                >
                  <span className="flux-numero">{i + 1}</span>
                  <span className="flux-textes">
                    <strong>{e.titre}</strong>
                    <small>{e.texte}</small>
                  </span>
                  {actif === i && (
                    <span
                      className={`flux-progression${pause ? ' en-pause' : ''}`}
                      style={{ animationDuration: `${DUREE_ETAPE}ms` }}
                    />
                  )}
                </button>
              </li>
            ))}
          </ol>
          <div className="flux-scene" role="tabpanel" aria-label={ETAPES_FLUX[actif]!.titre}>
            <Illustration key={actif} />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== Circuit de la donnée */

const NOEUDS = [
  ['Bien', 'Registre unique'],
  ['Étiquette QR', 'Code immuable'],
  ['Scan mobile', 'Hors connexion'],
  ['Rapprochement', 'Écarts validés'],
  ['Écritures', 'SYSCOHADA révisé'],
  ['Liasse', 'Notes 3A · 3C · 3D'],
] as const;

export function CircuitDonnee() {
  return (
    <section className="section circuit">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Traçabilité de bout en bout</p>
          <h2>Du terrain jusqu’aux états financiers, sans ressaisie</h2>
          <p>
            Chaque information suit le même fil : ce qui est scanné sur le terrain alimente directement la
            comptabilité.
          </p>
        </div>
        <ol className="circuit-noeuds" data-apparition>
          {NOEUDS.map(([titre, sous], i) => (
            <li key={titre} style={{ animationDelay: `${i * 0.35}s` }}>
              <span className="circuit-pastille">{i + 1}</span>
              <strong>{titre}</strong>
              <small>{sous}</small>
            </li>
          ))}
          <span className="circuit-impulsion" aria-hidden />
        </ol>
      </div>
    </section>
  );
}

/* ================================================================== Chiffres clés (faits produit) */

export function ChiffresCles() {
  const chiffres: Array<[number, string, string]> = [
    [21, '', 'états standards, dont la liasse SYSCOHADA'],
    [14, ' j', 'd’essai gratuit, sans carte bancaire'],
    [5, '', 'moyens de paiement Mobile Money'],
    [2, '', 'plans d’amortissement : comptable et fiscal'],
  ];
  return (
    <section className="chiffres">
      <div className="conteneur chiffres-grille">
        {chiffres.map(([valeur, suffixe, texte], i) => (
          <div key={texte} data-apparition style={delai(i)}>
            <strong>
              <Compteur valeur={valeur} suffixe={suffixe} />
            </strong>
            <span>{texte}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
