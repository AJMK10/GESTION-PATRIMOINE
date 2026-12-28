import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { appeler, ErreurApi } from './api.js';
import { Trait } from './trait.js';

type PageAide = { vue: string; titre: string };

type Message = {
  id: number;
  role: 'utilisateur' | 'assistant';
  texte: string;
  avis?: 'utile' | 'inutile';
  erreur?: boolean;
};

type Quota = { limite: number; utilisees: number; restantes: number; parJour: boolean; actif: boolean };

/** Questions proposées selon la page ouverte (les autres pages reçoivent les questions générales). */
const SUGGESTIONS: Record<string, string[]> = {
  tableau: [
    'Par où commencer avec SIGP ?',
    'Comment enregistrer mes premiers biens ?',
    'Comment inviter un collègue ?',
  ],
  biens: [
    'Comment ajouter une photo à un bien ?',
    'Comment imprimer l’étiquette d’un bien ?',
    'Comment retrouver un bien ?',
  ],
  'ajouter-bien': [
    'Que mettre dans la catégorie ?',
    'Comment importer mes biens depuis Excel ?',
    'Quelles sont les étapes après l’ajout ?',
  ],
  'affecter-bien': [
    'Comment faire signer la remise sur l’écran ?',
    'Pourquoi le bouton est bloqué ?',
    'Quelle différence entre une personne et un service ?',
  ],
  campagnes: [
    'Comment lancer un inventaire ?',
    'Comment compter avec un téléphone ?',
    'Comment clôturer un inventaire ?',
  ],
  etiquetage: [
    'Comment imprimer les étiquettes ?',
    'Comment confirmer qu’une étiquette est collée ?',
    'À quoi sert le QR code des étiquettes ?',
  ],
  'signalements-agents': [
    'Comment les agents signalent une panne ?',
    'Comment imprimer l’affiche du service ?',
    'Que faire d’une suggestion ?',
  ],
  utilisateurs: [
    'Comment inviter un collègue ?',
    'Quel rôle donner à un collègue ?',
    'Comment retirer l’accès à quelqu’un ?',
  ],
};
const SUGGESTIONS_GENERALES = [
  'Que puis-je faire sur cette page ?',
  'Par où commencer avec SIGP ?',
  'Comment imprimer les étiquettes ?',
];

/**
 * Met en forme une réponse : listes numérotées ou à puces, **gras**, et liens [[page]] changés en
 * boutons « Me montrer ». Aucun HTML venant de la réponse n'est interprété.
 */
function MiseEnForme({
  texte,
  pages,
  onOuvrir,
}: {
  texte: string;
  pages: PageAide[];
  onOuvrir: (vue: string) => void;
}) {
  const titres = new Map(pages.map((p) => [p.vue, p.titre]));
  const liens: string[] = [];
  const enLigne = (ligne: string, cle: string): ReactNode[] =>
    ligne
      .replace(/\[\[([a-z0-9-]+)\]\]/g, (_m, vue: string) => {
        if (titres.has(vue) && !liens.includes(vue)) liens.push(vue);
        return titres.has(vue) ? `« ${titres.get(vue)} »` : '';
      })
      .split(/(\*\*[^*]+\*\*)/g)
      .map((morceau, i) =>
        morceau.startsWith('**') && morceau.endsWith('**') ? (
          <strong key={`${cle}-${i}`}>{morceau.slice(2, -2)}</strong>
        ) : (
          morceau
        ),
      );

  const blocs: ReactNode[] = [];
  let liste: { ordonnee: boolean; items: ReactNode[] } | null = null;
  const fermerListe = () => {
    if (!liste) return;
    const Balise = liste.ordonnee ? 'ol' : 'ul';
    blocs.push(<Balise key={`l${blocs.length}`}>{liste.items}</Balise>);
    liste = null;
  };
  texte.split('\n').forEach((brute, i) => {
    const ligne = brute.trim();
    const numero = /^\d+[.)]\s+(.*)$/.exec(ligne);
    const puce = /^[-•*]\s+(.*)$/.exec(ligne);
    if (numero || puce) {
      const ordonnee = Boolean(numero);
      if (liste && liste.ordonnee !== ordonnee) fermerListe();
      liste ??= { ordonnee, items: [] };
      liste.items.push(<li key={i}>{enLigne((numero ?? puce)![1]!, `li${i}`)}</li>);
      return;
    }
    fermerListe();
    // Une ligne faite seulement de liens [[page]] devient juste le bouton « Me montrer ».
    if (/^(\s*\[\[[a-z0-9-]+\]\]\s*)+$/.test(ligne)) {
      for (const [, vue] of ligne.matchAll(/\[\[([a-z0-9-]+)\]\]/g)) {
        if (vue && titres.has(vue) && !liens.includes(vue)) liens.push(vue);
      }
      return;
    }
    if (ligne) blocs.push(<p key={i}>{enLigne(ligne.replace(/^#+\s*/, ''), `p${i}`)}</p>);
  });
  fermerListe();

  return (
    <>
      {blocs}
      {liens.slice(0, 2).map((vue) => (
        <button key={vue} type="button" className="assistant-montrer" onClick={() => onOuvrir(vue)}>
          <Trait nom="arrow-right" /> Me montrer : {titres.get(vue)}
        </button>
      ))}
    </>
  );
}

/**
 * Assistant d'aide : bouton « Besoin d'aide » toujours visible, panneau de questions-réponses.
 * Ne part chez l'IA que la question, la page ouverte et la liste des pages autorisées ; la
 * conversation reste dans ce navigateur (le serveur ne compte que le nombre de questions).
 */
export function Assistant({
  entiteId,
  page,
  pages,
  onNaviguer,
}: {
  entiteId: string;
  page: PageAide;
  pages: PageAide[];
  onNaviguer: (vue: string) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [saisie, setSaisie] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [quota, setQuota] = useState<Quota | null>(null);
  const fil = useRef<HTMLDivElement>(null);
  const prochainId = useRef(1);

  useEffect(() => {
    if (!ouvert) return;
    void appeler<Quota>('/api/v1/assistant/quota', { entiteId })
      .then(setQuota)
      .catch(() => setQuota(null));
  }, [ouvert, entiteId]);

  useEffect(() => {
    fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' });
  }, [messages, enCours]);

  async function poser(question: string) {
    const q = question.trim();
    if (!q || enCours) return;
    const historique = messages
      .filter((m) => !m.erreur)
      .slice(-6)
      .map((m) => ({ role: m.role, texte: m.texte }));
    setMessages((l) => [...l, { id: prochainId.current++, role: 'utilisateur', texte: q }]);
    setSaisie('');
    setEnCours(true);
    try {
      const r = await appeler<{ reponse: string; quota: Omit<Quota, 'actif'> }>(
        '/api/v1/assistant/questions',
        {
          entiteId,
          method: 'POST',
          corps: { question: q, page, pages, historique },
        },
      );
      setMessages((l) => [...l, { id: prochainId.current++, role: 'assistant', texte: r.reponse }]);
      setQuota((avant) => ({ ...r.quota, actif: avant?.actif ?? true }));
    } catch (e: unknown) {
      setMessages((l) => [
        ...l,
        {
          id: prochainId.current++,
          role: 'assistant',
          texte: e instanceof ErreurApi ? e.message : 'L’assistant ne répond pas. Réessayez dans un instant.',
          erreur: true,
        },
      ]);
    } finally {
      setEnCours(false);
    }
  }

  function donnerAvis(id: number, utile: boolean) {
    setMessages((l) => l.map((m) => (m.id === id ? { ...m, avis: utile ? 'utile' : 'inutile' } : m)));
    void appeler('/api/v1/assistant/avis', { entiteId, method: 'POST', corps: { utile } }).catch(
      () => undefined,
    );
  }

  function ouvrirPage(vue: string) {
    onNaviguer(vue);
    if (window.matchMedia('(max-width: 640px)').matches) setOuvert(false);
  }

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void poser(saisie);
  }

  const suggestions = SUGGESTIONS[page.vue] ?? SUGGESTIONS_GENERALES;
  const inactif = quota !== null && !quota.actif;

  return (
    <>
      {!ouvert && (
        <button
          type="button"
          className="assistant-bouton"
          aria-label="Besoin d’aide"
          title="Besoin d’aide"
          onClick={() => setOuvert(true)}
        >
          <span aria-hidden="true">?</span>
          <em className="assistant-bouton-texte">Besoin d’aide</em>
        </button>
      )}
      {ouvert && (
        <aside className="assistant-panneau" aria-label="Assistant SIGP">
          <header className="assistant-entete">
            <div>
              <strong>
                <Trait nom="message-circle" /> Assistant SIGP
              </strong>
              <small>Page : {page.titre}</small>
            </div>
            <button
              type="button"
              className="assistant-fermer"
              aria-label="Fermer"
              onClick={() => setOuvert(false)}
            >
              ✕
            </button>
          </header>

          <div className="assistant-fil" ref={fil} aria-live="polite">
            <div className="assistant-message assistant">
              <p>Bonjour ! Je peux vous expliquer comment utiliser SIGP, étape par étape.</p>
              {inactif ? (
                <p>
                  L’assistant n’est pas encore activé. En attendant, ouvrez le{' '}
                  <button type="button" className="assistant-lien" onClick={() => ouvrirPage('tutoriel')}>
                    Guide pas à pas
                  </button>
                  .
                </p>
              ) : (
                messages.length === 0 && (
                  <div className="assistant-suggestions">
                    <small>Suggestions pour cette page :</small>
                    {suggestions.map((s) => (
                      <button key={s} type="button" onClick={() => void poser(s)} disabled={enCours}>
                        {s}
                      </button>
                    ))}
                  </div>
                )
              )}
            </div>
            {messages.map((m) => (
              <div key={m.id} className={`assistant-message ${m.role}${m.erreur ? ' erreur' : ''}`}>
                {m.role === 'assistant' && !m.erreur ? (
                  <>
                    <MiseEnForme texte={m.texte} pages={pages} onOuvrir={ouvrirPage} />
                    <div className="assistant-avis">
                      {m.avis ? (
                        <small>Merci pour votre avis.</small>
                      ) : (
                        <>
                          <small>Réponse utile ?</small>
                          <button
                            type="button"
                            aria-label="Oui, utile"
                            onClick={() => donnerAvis(m.id, true)}
                          >
                            <Trait nom="thumbs-up" />
                          </button>
                          <button
                            type="button"
                            aria-label="Non, pas utile"
                            onClick={() => donnerAvis(m.id, false)}
                          >
                            <Trait nom="thumbs-down" />
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <p>{m.texte}</p>
                )}
              </div>
            ))}
            {enCours && (
              <div className="assistant-message assistant attente" aria-label="L’assistant écrit">
                <span />
                <span />
                <span />
              </div>
            )}
          </div>

          <form className="assistant-saisie" onSubmit={envoyer}>
            <textarea
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void poser(saisie);
                }
              }}
              placeholder="Posez votre question…"
              maxLength={1000}
              rows={2}
              disabled={inactif}
              aria-label="Votre question"
            />
            <button type="submit" disabled={enCours || !saisie.trim() || inactif} aria-label="Envoyer">
              <Trait nom="send-horizontal" />
            </button>
          </form>
          <footer className="assistant-pied">
            <small>
              Ne saisissez pas d’informations confidentielles.
              {quota && quota.actif && (
                <>
                  {' '}
                  {quota.restantes} question{quota.restantes > 1 ? 's' : ''} restante
                  {quota.restantes > 1 ? 's' : ''} {quota.parJour ? 'aujourd’hui' : 'ce mois-ci'}.
                </>
              )}
            </small>
            <button type="button" className="assistant-lien" onClick={() => ouvrirPage('assistance')}>
              Signaler un problème à Burinfort
            </button>
          </footer>
        </aside>
      )}
    </>
  );
}
