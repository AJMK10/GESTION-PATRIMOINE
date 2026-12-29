import { useCallback, useEffect, useState } from 'react';

import { appeler, type Parcours } from './api.js';
import { Picto } from './picto.js';
import { useActualisation } from './use-actualisation.js';
import { Trait } from './trait.js';
import { useVisites } from './visite-guidee.js';

/* ------------------------------------------------------------------ Parcours d'un bien (fiche) */
export interface EtapeBien {
  titre: string;
  fait: boolean;
  aide?: string;
  action?: (() => void) | undefined;
}

/** Barre d'étapes d'un bien : chaque étape n'est accessible qu'une fois la précédente faite. */
export function ParcoursBien({ etapes }: { etapes: EtapeBien[] }) {
  const courante = etapes.findIndex((e) => !e.fait);
  const prochaine = courante >= 0 ? etapes[courante] : undefined;
  return (
    <div className="parcours-bien" aria-label="Étapes de ce bien">
      <ol>
        {etapes.map((e, i) => (
          <li
            key={e.titre}
            className={e.fait ? 'fait' : i === courante ? 'courante' : 'verrouillee'}
            aria-current={i === courante ? 'step' : undefined}
          >
            <span className="parcours-numero" aria-hidden>
              {e.fait ? '✓' : i === courante ? i + 1 : <Trait nom="lock" />}
            </span>
            <span>{e.titre}</span>
          </li>
        ))}
      </ol>
      {prochaine ? (
        <p className="parcours-suite">
          <strong>Prochaine étape : {prochaine.titre}.</strong> {prochaine.aide}{' '}
          {prochaine.action && (
            <button type="button" className="bouton" onClick={prochaine.action}>
              Faire cette étape
            </button>
          )}
        </p>
      ) : (
        <p className="parcours-suite parcours-fini">✓ Toutes les étapes de ce bien sont faites.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Tutoriel de A à Z */
type Nature = 'obligatoire' | 'besoin';

interface Etape {
  titre: string;
  vue: string;
  nature: Nature;
  /** Ce qu'il faut faire, en mots simples. */
  comment: string[];
  /** Fait ou non, calculé à partir de l'espace ; indéfini quand on ne peut pas le savoir. */
  fait?: boolean | undefined;
  /** Où en est l'organisation (ex. « 3 biens sans photo »). */
  etat?: string | undefined;
  /** Étape « si besoin » : ouverte seulement quand cette condition est vraie. */
  ouverteSi?: boolean | undefined;
  raisonFermee?: string | undefined;
}

interface Section {
  lettre: string;
  titre: string;
  etapes: Etape[];
}

function pluriel(n: number, un: string, plusieurs: string): string {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

function construire(p: Parcours | null): Section[] {
  const n = (v: number | undefined) => v ?? 0;
  const biensPrets = p ? p.nbBiens > 0 : undefined;
  const auMoinsUnEnService = p ? p.nbBiensEnService > 0 : undefined;
  return [
    {
      lettre: 'A',
      titre: 'Mettre en place votre espace',
      etapes: [
        {
          titre: 'Choisir comment les actions sont validées',
          vue: 'parametres',
          nature: 'obligatoire',
          fait: p ? true : undefined,
          etat: p ? `Mode actuel : ${p.validationSimple ? 'Simple' : 'Contrôlée'}` : undefined,
          comment: [
            'Ouvrez Réglages, puis « Validation des mouvements ».',
            'Simple : une seule personne suffit. Contrôlée : une personne prépare, une autre valide.',
          ],
        },
        {
          titre: 'Créer vos lieux',
          vue: 'localisations',
          nature: 'obligatoire',
          fait: p ? p.nbLieux > 0 : undefined,
          etat: p ? pluriel(n(p.nbLieux), 'lieu', 'lieux') : undefined,
          comment: [
            'Ajoutez chaque endroit où se trouvent des biens : siège, agences, entrepôts, bureaux.',
            'Un bien est toujours rangé dans un lieu.',
          ],
        },
        {
          titre: 'Créer vos services',
          vue: 'organisation',
          nature: 'obligatoire',
          fait: p ? p.nbServices > 0 : undefined,
          etat: p ? pluriel(n(p.nbServices), 'service', 'services') : undefined,
          comment: ['Ajoutez vos services ou départements : direction, comptabilité, logistique…'],
        },
        {
          titre: 'Enregistrer les personnes',
          vue: 'agents',
          nature: 'obligatoire',
          fait: p ? p.nbAgents > 0 : undefined,
          etat: p ? pluriel(n(p.nbAgents), 'personne', 'personnes') : undefined,
          comment: ['Ajoutez les personnes qui recevront des biens, avec leur service.'],
        },
        {
          titre: 'Inviter votre équipe',
          vue: 'utilisateurs',
          nature: p && !p.validationSimple ? 'obligatoire' : 'besoin',
          fait: p ? p.nbUtilisateurs > 1 : undefined,
          etat: p ? pluriel(n(p.nbUtilisateurs), 'compte actif', 'comptes actifs') : undefined,
          comment: [
            'Créez un compte pour chaque collègue et donnez-lui un rôle : Administrateur, Gestionnaire, Comptable ou Simple utilisateur.',
            'En validation Contrôlée, il faut au moins deux personnes.',
          ],
        },
      ],
    },
    {
      lettre: 'B',
      titre: 'Enregistrer chaque bien',
      etapes: [
        {
          titre: 'Ajouter vos biens',
          vue: 'ajouter-bien',
          nature: 'obligatoire',
          fait: biensPrets,
          etat: p ? pluriel(n(p.nbBiens), 'bien', 'biens') : undefined,
          comment: [
            'Biens → Ajouter : nom, catégorie, lieu, valeur, date d’achat.',
            'Le logiciel donne un code unique à chaque bien.',
          ],
        },
        {
          titre: 'Prendre une photo de chaque bien',
          vue: 'biens',
          nature: 'obligatoire',
          fait: p ? p.nbBiens > 0 && p.nbBiensSansPhoto === 0 : undefined,
          etat: p
            ? p.nbBiensSansPhoto > 0
              ? pluriel(p.nbBiensSansPhoto, 'bien sans photo', 'biens sans photo')
              : 'Tous les biens ont une photo'
            : undefined,
          comment: [
            'Ouvrez la fiche du bien, onglet Photos, puis ajoutez une image.',
            'La photo est obligatoire : sans elle, le bien ne peut pas être étiqueté.',
          ],
        },
        {
          titre: 'Étiqueter chaque bien',
          vue: 'etiquetage',
          nature: 'obligatoire',
          fait: p ? p.nbBiens > 0 && p.nbBiensNonEtiquetes === 0 : undefined,
          etat: p
            ? p.nbBiensNonEtiquetes > 0
              ? pluriel(p.nbBiensNonEtiquetes, 'bien à étiqueter', 'biens à étiqueter')
              : 'Tous les biens sont étiquetés'
            : undefined,
          comment: [
            'Imprimez l’étiquette avec son QR code et collez-la sur le bien.',
            'Confirmez ensuite l’étiquetage en scannant le QR code ou depuis la fiche du bien.',
          ],
        },
        {
          titre: 'Confier chaque bien (affecter)',
          vue: 'affecter-bien',
          nature: 'obligatoire',
          fait: p ? p.nbBiensEnService > 0 && p.nbBiensNonAffectes === 0 : undefined,
          etat: p
            ? p.nbBiensNonAffectes > 0
              ? pluriel(p.nbBiensNonAffectes, 'bien à affecter', 'biens à affecter')
              : pluriel(p.nbBiensEnService, 'bien en service', 'biens en service')
            : undefined,
          comment: [
            'Choisissez la personne, le service ou le lieu qui reçoit le bien, et son état.',
            'Le bien passe « En service ». Il ne peut pas être affecté avant d’être étiqueté.',
          ],
        },
      ],
    },
    {
      lettre: 'C',
      titre: 'Au quotidien (quand c’est nécessaire)',
      etapes: [
        {
          titre: 'Déplacer un bien',
          vue: 'deplacer-bien',
          nature: 'besoin',
          ouverteSi: auMoinsUnEnService,
          raisonFermee: 'Affectez d’abord au moins un bien.',
          comment: ['Changez un bien de lieu. Seul un bien déjà affecté peut être déplacé.'],
        },
        {
          titre: 'Signaler une panne, une perte ou un vol',
          vue: 'declarer',
          nature: 'besoin',
          ouverteSi: auMoinsUnEnService,
          raisonFermee: 'Affectez d’abord au moins un bien.',
          comment: ['Le détenteur prévient tout de suite depuis « Mes biens » ou la fiche du bien.'],
        },
        {
          titre: 'Faire réparer un bien',
          vue: 'gmao',
          nature: 'besoin',
          ouverteSi: auMoinsUnEnService,
          raisonFermee: 'Affectez d’abord au moins un bien.',
          etat: p ? pluriel(n(p.nbReparations), 'intervention', 'interventions') : undefined,
          comment: [
            'Plus de fonctions → Réparations et entretien → Nouvelle intervention.',
            'Ensuite, dans l’ordre : valider (en mode Contrôlée, envoyer au valideur choisi), démarrer, clôturer.',
          ],
        },
      ],
    },
    {
      lettre: 'D',
      titre: 'Contrôler : l’inventaire',
      etapes: [
        {
          titre: 'Faire l’inventaire',
          vue: 'campagnes',
          nature: 'obligatoire',
          fait: p ? p.nbInventairesTermines > 0 : undefined,
          etat: p
            ? p.nbInventairesEnCours > 0
              ? pluriel(p.nbInventairesEnCours, 'inventaire en cours', 'inventaires en cours')
              : pluriel(n(p.nbInventairesTermines), 'inventaire terminé', 'inventaires terminés')
            : undefined,
          comment: [
            'Tous les biens doivent être étiquetés avant d’ouvrir un inventaire.',
            'Dans l’ordre : créer la campagne et ses zones, l’ouvrir, compter chaque zone (scan au téléphone), comparer, décider chaque écart, valider.',
          ],
        },
      ],
    },
    {
      lettre: 'E',
      titre: 'Comptabilité',
      etapes: [
        {
          titre: 'Clôturer l’année comptable',
          vue: 'exercices',
          nature: 'obligatoire',
          fait: p ? p.nbExercicesClotures > 0 : undefined,
          comment: [
            'Le comptable vérifie les amortissements et les écritures, clôture les périodes, puis l’année.',
            'La clôture de l’année n’est possible qu’après l’inventaire de cette année.',
          ],
        },
      ],
    },
    {
      lettre: 'F',
      titre: 'Fin de vie d’un bien (quand c’est nécessaire)',
      etapes: [
        {
          titre: 'Proposer à la réforme puis sortir le bien',
          vue: 'dossiers-sortie',
          nature: 'besoin',
          ouverteSi: auMoinsUnEnService,
          raisonFermee: 'Affectez d’abord au moins un bien.',
          etat: p
            ? `${pluriel(n(p.nbProposesReforme), 'bien proposé', 'biens proposés')}, ${pluriel(n(p.nbSortis), 'sorti', 'sortis')}`
            : undefined,
          comment: [
            'Dans l’ordre : proposer à la réforme, faire approuver, puis vendre, donner ou mettre au rebut.',
            'Une deuxième personne valide toujours la sortie.',
          ],
        },
      ],
    },
  ];
}

interface ProprietesTutoriel {
  entiteId: string;
  peutOuvrir: (vue: string) => boolean;
  onNaviguer: (vue: string) => void;
}

/** Tutoriel guidé : le parcours de A à Z, avec ce qui est fait et la prochaine étape à faire. */
export function Tutoriel({ entiteId, peutOuvrir, onNaviguer }: ProprietesTutoriel) {
  const [parcours, setParcours] = useState<Parcours | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const { disponibles, faites: visitesFaites, lancer } = useVisites();
  const visiteDeLaPage = (vue: string) =>
    disponibles.find((v) => v.id !== 'decouvrir' && v.etapes[0]?.vue === vue);

  const charger = useCallback(() => {
    void appeler<Parcours>('/api/v1/demarrage/parcours', { entiteId })
      .then(setParcours)
      .catch(() => setParcours(null));
  }, [entiteId]);

  useEffect(() => {
    charger();
  }, [charger]);
  useActualisation(charger);

  const sections = construire(parcours);
  // Une étape obligatoire est verrouillée tant qu'une étape obligatoire d'avant n'est pas faite.
  let bloquante: string | null = null;
  const etats = new Map<Etape, { verrou?: string; courante: boolean }>();
  let courantePosee = false;
  for (const section of sections) {
    for (const e of section.etapes) {
      if (e.nature === 'obligatoire') {
        const verrou = bloquante ? `Terminez d’abord : « ${bloquante} ».` : undefined;
        const courante = !courantePosee && parcours !== null && e.fait === false && !verrou;
        if (courante) courantePosee = true;
        etats.set(e, verrou ? { verrou, courante } : { courante });
        if (e.fait === false && !bloquante) bloquante = e.titre;
      } else {
        const verrou = e.ouverteSi === false ? e.raisonFermee : undefined;
        etats.set(e, verrou ? { verrou, courante: false } : { courante: false });
      }
    }
  }
  const obligatoires = sections.flatMap((s) => s.etapes).filter((e) => e.nature === 'obligatoire');
  const faites = obligatoires.filter((e) => e.fait).length;
  let numero = 0;

  return (
    <section className="tutoriel">
      <header className="tutoriel-entete">
        <div>
          <h1>Guide pas à pas</h1>
          <p>
            Suivez les étapes dans l’ordre : une étape obligatoire ne s’ouvre que lorsque la précédente est
            faite.
          </p>
        </div>
        {parcours && (
          <div className="tutoriel-progression" aria-label="Progression">
            <strong>
              {faites} / {obligatoires.length}
            </strong>
            <span>étapes obligatoires faites</span>
            <progress max={obligatoires.length} value={faites} />
          </div>
        )}
      </header>
      {disponibles.length > 0 && (
        <section className="visites" aria-labelledby="visites-titre">
          <div className="visites-tete">
            <h2 id="visites-titre">Visites guidées</h2>
            <p>Des bulles vous guident directement sur les écrans, clic par clic.</p>
          </div>
          <ul>
            {disponibles.map((v) => {
              const faite = visitesFaites.has(v.id);
              return (
                <li key={v.id}>
                  <button type="button" className="visite-carte" onClick={() => lancer(v.id)}>
                    <span className="visite-carte-picto" aria-hidden>
                      <Picto vue={v.id === 'decouvrir' ? 'tableau' : (v.etapes[0]?.vue ?? 'tutoriel')} />
                    </span>
                    <span className="visite-carte-texte">
                      <strong>{v.titre}</strong>
                      <small>{v.resume}</small>
                      <span className="visite-carte-meta">
                        {v.mode === 'visite' ? 'Visite' : 'À faire avec le guide'} · {v.etapes.length} étapes
                        {faite && (
                          <span className="visite-carte-faite">
                            <Trait nom="check" /> Déjà suivie
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="visite-carte-action">
                      {faite ? 'Revoir' : 'Me guider'} <Trait nom="arrow-right" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!parcours && (
        <p className="etat">
          L’avancement de votre espace n’est pas disponible pour votre compte : le guide reste lisible.
        </p>
      )}

      {sections.map((section) => (
        <section key={section.lettre} className="tutoriel-section">
          <h2>
            <span className="tutoriel-lettre">{section.lettre}</span> {section.titre}
          </h2>
          <ol>
            {section.etapes.map((e) => {
              numero += 1;
              const etat = etats.get(e) ?? { courante: false };
              const classe = e.fait
                ? 'fait'
                : etat.verrou
                  ? 'verrouillee'
                  : etat.courante
                    ? 'courante'
                    : undefined;
              const cle = `${section.lettre}-${numero}`;
              const deplie = ouverte === cle || etat.courante;
              const accessible = peutOuvrir(e.vue);
              return (
                <li key={cle} className={classe}>
                  <button
                    type="button"
                    className="tutoriel-etape"
                    aria-expanded={deplie}
                    onClick={() => setOuverte(ouverte === cle ? null : cle)}
                  >
                    <span className="tutoriel-numero" aria-hidden>
                      {e.fait ? '✓' : etat.verrou ? <Trait nom="lock" /> : numero}
                    </span>
                    <span className="tutoriel-titre">
                      <strong>
                        <Picto vue={e.vue} /> {e.titre}
                      </strong>
                      <small>
                        {e.nature === 'obligatoire' ? 'Obligatoire' : 'Quand c’est nécessaire'}
                        {e.etat ? ` · ${e.etat}` : ''}
                      </small>
                    </span>
                    {etat.courante && <span className="badge badge-warn">À faire maintenant</span>}
                  </button>
                  {deplie && (
                    <div className="tutoriel-detail">
                      <ul>
                        {e.comment.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                      {etat.verrou ? (
                        <p className="tutoriel-verrou">
                          <Trait nom="lock" /> {etat.verrou}
                        </p>
                      ) : accessible ? (
                        <div className="tutoriel-actions">
                          {visiteDeLaPage(e.vue) && (
                            <button
                              type="button"
                              className="bouton"
                              onClick={() => lancer(visiteDeLaPage(e.vue)!.id)}
                            >
                              Me guider pas à pas
                            </button>
                          )}
                          <button
                            type="button"
                            className={visiteDeLaPage(e.vue) ? 'bouton bouton-secondaire' : 'bouton'}
                            onClick={() => onNaviguer(e.vue)}
                          >
                            Aller à cette étape
                          </button>
                        </div>
                      ) : (
                        <p className="etat">
                          Votre rôle ne donne pas accès à cette page : demandez à un administrateur.
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </section>
  );
}
