import { type FormEvent, useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { dateHeure, LIBELLES_CATEGORIE, LIBELLES_STATUT_SIGNALEMENT } from './exploitation-donnees.js';
import { useFlash } from './flash.js';

interface MessageEnvoye {
  id: string;
  categorie: string;
  objet: string;
  message: string;
  statut: string;
  creeLe: string;
  echanges: { id: string; auteur: 'CLIENT' | 'EQUIPE'; texte: string; creeLe: string }[];
}

/** « Aide et problèmes » : écrire à l'équipe SIGP et lire ses réponses. */
export function Assistance({ entiteId }: { entiteId: string }) {
  const { signaler } = useFlash();
  const [messages, setMessages] = useState<MessageEnvoye[] | null>(null);
  const [categorie, setCategorie] = useState('BLOCAGE');
  const [objet, setObjet] = useState('');
  const [message, setMessage] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    try {
      setMessages(await appeler<MessageEnvoye[]>('/api/v1/assistance/signalements', { entiteId }));
    } catch (e) {
      setMessages([]);
      signaler(e instanceof ErreurApi ? e.message : 'Vos messages ne peuvent pas être affichés.', 'erreur');
    }
  }, [entiteId, signaler]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    try {
      await appeler('/api/v1/assistance/signalements', {
        entiteId,
        method: 'POST',
        corps: { categorie, objet, message },
      });
      signaler('Message envoyé. Nous vous répondrons par e-mail et ici.', 'succes');
      setObjet('');
      setMessage('');
      await charger();
    } catch (erreur) {
      signaler(
        erreur instanceof ErreurApi ? erreur.message : 'Le message n’est pas parti. Réessayez.',
        'erreur',
      );
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="contenu">
      <form className="formulaire" onSubmit={(e) => void envoyer(e)}>
        <h2>Écrire à l’équipe SIGP</h2>
        <p>L’équipe ne voit pas vos biens : expliquez ce qui se passe, et sur quelle page.</p>
        <label>
          De quoi s’agit-il ?
          <select value={categorie} onChange={(e) => setCategorie(e.target.value)}>
            {Object.entries(LIBELLES_CATEGORIE).map(([cle, libelle]) => (
              <option key={cle} value={cle}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
        <label>
          En quelques mots
          <input
            required
            minLength={3}
            maxLength={150}
            value={objet}
            placeholder="Exemple : je n’arrive pas à imprimer une étiquette"
            onChange={(e) => setObjet(e.target.value)}
          />
        </label>
        <label>
          Votre message
          <textarea
            required
            minLength={5}
            maxLength={2000}
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <button type="submit" className="bouton" disabled={envoi}>
          Envoyer
        </button>
      </form>

      <div className="ak-card">
        <div className="ak-card-header">
          <h2>Mes messages</h2>
        </div>
        <div className="ak-card-body">
          {!messages ? (
            <p className="etat">Chargement…</p>
          ) : messages.length === 0 ? (
            <p className="etat">Vous n’avez encore rien envoyé.</p>
          ) : (
            <ul className="messages-aide">
              {messages.map((m) => (
                <li key={m.id}>
                  <div className="messages-aide-tete">
                    <strong>{m.objet}</strong>
                    <span className={`badge aide-statut-${m.statut.toLowerCase()}`}>
                      {m.statut === 'NOUVEAU' ? 'Envoyé' : LIBELLES_STATUT_SIGNALEMENT[m.statut]}
                    </span>
                  </div>
                  <small>
                    {LIBELLES_CATEGORIE[m.categorie]} · {dateHeure(m.creeLe)}
                  </small>
                  <p>{m.message}</p>
                  {m.echanges.map((e) => (
                    <blockquote key={e.id} className={`echange-${e.auteur.toLowerCase()}`}>
                      <small>
                        {e.auteur === 'EQUIPE' ? 'Équipe SIGP' : 'Vous'} · {dateHeure(e.creeLe)}
                      </small>
                      <p>{e.texte}</p>
                    </blockquote>
                  ))}
                  {m.echanges.length > 0 && <Suite id={m.id} entiteId={entiteId} onEnvoye={charger} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/** Répondre à l'équipe dans la même conversation. */
function Suite({ id, entiteId, onEnvoye }: { id: string; entiteId: string; onEnvoye: () => Promise<void> }) {
  const { signaler } = useFlash();
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    try {
      await appeler(`/api/v1/assistance/signalements/${id}/messages`, {
        entiteId,
        method: 'POST',
        corps: { message: texte },
      });
      setTexte('');
      signaler('Message envoyé.', 'succes');
      await onEnvoye();
    } catch (erreur) {
      signaler(
        erreur instanceof ErreurApi ? erreur.message : 'Le message n’est pas parti. Réessayez.',
        'erreur',
      );
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form onSubmit={(e) => void envoyer(e)}>
      <label>
        Répondre à l’équipe
        <textarea
          required
          minLength={2}
          maxLength={2000}
          rows={2}
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
        />
      </label>
      <button type="submit" className="bouton bouton-secondaire" disabled={envoi || texte.trim().length < 2}>
        Répondre
      </button>
    </form>
  );
}
