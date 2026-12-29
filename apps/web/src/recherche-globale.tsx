import { useEffect, useMemo, useRef, useState } from 'react';

import { appeler, type Bien } from './api.js';

/** Une page de l'application proposée par la recherche. */
export interface PageRecherche {
  vue: string;
  titre: string;
  section: string;
}

interface Proprietes {
  entiteId: string;
  /** Pages visibles dans le menu de l'utilisateur (déjà filtrées par droits et par offre). */
  pages: PageRecherche[];
  peutChercherBiens: boolean;
  onPage: (vue: string) => void;
  onBien: (bienId: string) => void;
}

/** Synonymes métier : « amortissement » doit trouver les dotations, « inventaire » les campagnes… */
const MOTS_CLES: Record<string, string> = {
  tableau: 'accueil dashboard indicateurs synthese',
  biens: 'actifs immobilisations patrimoine fiche materiel equipement',
  'pieces-entree': 'reception entree achat livraison',
  commandes: 'achat bon de commande fournisseur',
  etiquetage: 'etiquette qr code code barre rfid impression',
  campagnes: 'inventaire comptage scan zone',
  dotations: 'amortissement dotation calcul',
  iec: 'immobilisation en cours chantier travaux achat',
  circuits: 'circuit validation approbation etapes',
  'ajouter-bien': 'nouveau creer saisir bien materiel',
  'affecter-bien': 'affecter remettre donner attribuer personne detenteur',
  declarer: 'panne incident perte vol casse reparation',
  ecritures: 'comptabilite journal fec sage export comptable',
  rapports: 'etats liasse syscohada bilan export rapport',
  rapprochements: 'rapprochement ecart inventaire comptable',
  exercices: 'cloture exercice annee comptable',
  valorisation: 'reevaluation depreciation valeur',
  'dossiers-sortie': 'reforme cession mise au rebut sortie',
  sorties: 'reforme cession sortie',
  'declarations-perte': 'perte vol sinistre declaration',
  gmao: 'maintenance ordre de travail panne entretien',
  flotte: 'vehicule voiture parc automobile',
  reservations: 'mission vehicule reservation',
  immeubles: 'immobilier batiment local',
  baux: 'bail location loyer',
  assurances: 'police assurance garantie',
  utilisateurs: 'compte acces habilitation profil droits',
  notifications: 'alerte message cloche',
  taches: 'validation a traiter workflow',
  abonnement: 'offre facture paiement facturation paystack jeko',
  mobile: 'application telephone smartphone pwa',
  imports: 'import excel reprise fichier',
  reprises: 'reprise existant migration',
  organisation: 'structure service direction organigramme',
  localisations: 'site batiment bureau emplacement',
  nomenclature: 'categorie famille',
  fournisseurs: 'fournisseur tiers',
  profil: 'mon compte mot de passe photo',
  assistance: 'problème support contact bug question burinfort',
};

const LIBELLES_STATUT: Record<string, string> = {
  RECEPTIONNE: 'Réceptionné',
  EN_STOCK: 'En stock',
  EN_SERVICE: 'En service',
  EN_TRANSIT: 'En transit',
  EN_PRET: 'En prêt',
  EN_MAINTENANCE: 'En maintenance',
  MANQUANT: 'Manquant',
  PROPOSE_REFORME: 'Proposé à la réforme',
  REFORME: 'Réformé',
  SORTI: 'Sorti',
};

function normaliser(texte: string): string {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Score simple : titre qui commence par la requête > mot du titre > section / synonymes. */
function score(page: PageRecherche, termes: string[]): number {
  const titre = normaliser(page.titre);
  const reste = normaliser(`${page.section} ${MOTS_CLES[page.vue] ?? ''}`);
  let total = 0;
  for (const t of termes) {
    if (titre.startsWith(t)) total += 6;
    else if (titre.split(/[\s/&-]+/).some((m) => m.startsWith(t))) total += 4;
    else if (titre.includes(t)) total += 3;
    else if (reste.split(/\s+/).some((m) => m.startsWith(t))) total += 2;
    else return 0;
  }
  return total;
}

type Resultat =
  { type: 'page'; cle: string; page: PageRecherche } | { type: 'bien'; cle: string; bien: Bien };

export function RechercheGlobale({ entiteId, pages, peutChercherBiens, onPage, onBien }: Proprietes) {
  const [requete, setRequete] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(0);
  const [biens, setBiens] = useState<Bien[]>([]);
  const [rechercheBiens, setRechercheBiens] = useState(false);
  const champ = useRef<HTMLInputElement | null>(null);
  const zone = useRef<HTMLDivElement | null>(null);

  const termes = useMemo(() => normaliser(requete).split(/\s+/).filter(Boolean), [requete]);

  const pagesTrouvees = useMemo(() => {
    if (termes.length === 0) return [];
    const vues = new Set<string>();
    return pages
      .filter((p) => (vues.has(p.vue) ? false : (vues.add(p.vue), true)))
      .map((p) => ({ p, s: score(p, termes) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map((x) => x.p);
  }, [pages, termes]);

  // Recherche des biens côté serveur, avec un léger délai pour ne pas interroger à chaque frappe.
  useEffect(() => {
    const q = requete.trim();
    if (!peutChercherBiens || q.length < 2) {
      setBiens([]);
      setRechercheBiens(false);
      return undefined;
    }
    setRechercheBiens(true);
    let annule = false;
    const minuterie = window.setTimeout(() => {
      void appeler<{ donnees?: Bien[] }>(`/api/v1/biens?${new URLSearchParams({ q, taille: '5' })}`, {
        entiteId,
      })
        .then((page) => {
          if (!annule) setBiens((page.donnees as Bien[]) ?? []);
        })
        .catch(() => {
          if (!annule) setBiens([]);
        })
        .finally(() => {
          if (!annule) setRechercheBiens(false);
        });
    }, 250);
    return () => {
      annule = true;
      window.clearTimeout(minuterie);
    };
  }, [requete, peutChercherBiens, entiteId]);

  const resultats: Resultat[] = [
    ...pagesTrouvees.map((page) => ({ type: 'page' as const, cle: `p-${page.vue}`, page })),
    ...biens.map((bien) => ({ type: 'bien' as const, cle: `b-${bien.id}`, bien })),
  ];

  useEffect(() => {
    setActif(0);
  }, [requete, biens.length]);

  // Raccourcis clavier : Ctrl+K (ou Cmd+K) et « / » placent le curseur dans la recherche.
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement | null;
      const enSaisie =
        cible && (cible.tagName === 'INPUT' || cible.tagName === 'TEXTAREA' || cible.isContentEditable);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !enSaisie)) {
        e.preventDefault();
        champ.current?.focus();
        setOuvert(true);
      }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, []);

  // Fermeture au clic en dehors.
  useEffect(() => {
    if (!ouvert) return undefined;
    const surClic = (e: MouseEvent) => {
      if (zone.current && !zone.current.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener('mousedown', surClic);
    return () => document.removeEventListener('mousedown', surClic);
  }, [ouvert]);

  function choisir(r: Resultat | undefined) {
    if (!r) return;
    if (r.type === 'page') onPage(r.page.vue);
    else onBien(r.bien.id);
    setRequete('');
    setOuvert(false);
    champ.current?.blur();
  }

  const afficherPanneau = ouvert && requete.trim().length > 0;
  const idListe = 'recherche-globale-resultats';
  let index = -1;

  return (
    <div className="topbar-search rg" ref={zone} data-visite="recherche">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={champ}
        value={requete}
        onChange={(e) => {
          setRequete(e.target.value);
          setOuvert(true);
        }}
        onFocus={() => setOuvert(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActif((i) => Math.min(i + 1, Math.max(0, resultats.length - 1)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActif((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            choisir(resultats[actif]);
          } else if (e.key === 'Escape') {
            setOuvert(false);
            champ.current?.blur();
          }
        }}
        placeholder={peutChercherBiens ? 'Rechercher une page, un bien…' : 'Rechercher une page…'}
        aria-label="Recherche globale"
        role="combobox"
        aria-expanded={afficherPanneau}
        aria-controls={idListe}
        aria-autocomplete="list"
        aria-activedescendant={afficherPanneau && resultats[actif] ? `rg-${resultats[actif].cle}` : undefined}
        autoComplete="off"
      />
      {!requete && (
        <kbd className="rg-raccourci" aria-hidden>
          Ctrl K
        </kbd>
      )}

      {afficherPanneau && (
        <div className="rg-panneau" id={idListe} role="listbox" aria-label="Résultats de recherche">
          {pagesTrouvees.length > 0 && <p className="rg-groupe">Pages</p>}
          {pagesTrouvees.map((page) => {
            index += 1;
            const i = index;
            return (
              <button
                key={page.vue}
                id={`rg-p-${page.vue}`}
                type="button"
                role="option"
                aria-selected={actif === i}
                className={actif === i ? 'rg-option actif' : 'rg-option'}
                onMouseEnter={() => setActif(i)}
                onClick={() => choisir({ type: 'page', cle: `p-${page.vue}`, page })}
              >
                <span className="rg-picto" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <path d="M4 5h16v14H4zM4 9h16" />
                  </svg>
                </span>
                <span className="rg-texte">
                  <strong>{page.titre}</strong>
                  <small>{page.section}</small>
                </span>
                <span className="rg-entree" aria-hidden>
                  ↵
                </span>
              </button>
            );
          })}

          {peutChercherBiens && requete.trim().length >= 2 && (
            <>
              <p className="rg-groupe">
                Biens
                {rechercheBiens && <span className="rg-chargement" aria-label="Recherche en cours" />}
              </p>
              {biens.map((bien) => {
                index += 1;
                const i = index;
                return (
                  <button
                    key={bien.id}
                    id={`rg-b-${bien.id}`}
                    type="button"
                    role="option"
                    aria-selected={actif === i}
                    className={actif === i ? 'rg-option actif' : 'rg-option'}
                    onMouseEnter={() => setActif(i)}
                    onClick={() => choisir({ type: 'bien', cle: `b-${bien.id}`, bien })}
                  >
                    <span className="rg-picto bien" aria-hidden>
                      <svg viewBox="0 0 24 24">
                        <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9zM3 7.5 12 12l9-4.5M12 12v9" />
                      </svg>
                    </span>
                    <span className="rg-texte">
                      <strong>{bien.libelle}</strong>
                      <small>
                        <code>{bien.codeBien}</code>
                        {bien.categorie?.libelle ? ` · ${bien.categorie.libelle}` : ''}
                      </small>
                    </span>
                    <span className={`rg-statut statut-${String(bien.statut).toLowerCase()}`}>
                      {LIBELLES_STATUT[bien.statut] ?? bien.statut}
                    </span>
                  </button>
                );
              })}
              {!rechercheBiens && biens.length === 0 && (
                <p className="rg-vide-ligne">Aucun bien ne correspond.</p>
              )}
            </>
          )}

          {pagesTrouvees.length === 0 && (!peutChercherBiens || requete.trim().length < 2) && (
            <p className="rg-vide">Aucun résultat pour « {requete.trim()} ».</p>
          )}

          <div className="rg-pied" aria-hidden>
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> naviguer
            </span>
            <span>
              <kbd>↵</kbd> ouvrir
            </span>
            <span>
              <kbd>Échap</kbd> fermer
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
