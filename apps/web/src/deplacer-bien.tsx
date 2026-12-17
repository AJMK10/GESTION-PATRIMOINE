import { useEffect, useState, type FormEvent } from 'react';

import {
  appeler,
  ErreurApi,
  type Bien,
  type BienResume,
  type EtatDemarrage,
  type Localisation,
  type PageLocalisation,
  type PageStructure,
  type PieceMouvement,
  type Structure,
} from './api.js';
import { ChoixBien } from './choix-bien.js';
import { AlerteFlash } from './flash.js';
import { structureRacine, SuccesMouvement } from './mouvement-simple.js';

interface Proprietes {
  entiteId: string;
  /** Déplacer : seul le lieu change. Reprendre : le bien n'a plus de responsable et revient en stock. */
  action: 'deplacer' | 'reprendre';
  bienIdInitial?: string | undefined;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
}

const TEXTES = {
  deplacer: {
    titre: 'Déplacer un bien',
    sous: 'Le responsable du bien ne change pas.',
    ou: 'Où va-t-il ?',
    bouton: 'Déplacer le bien',
    statuts: ['EN_SERVICE', 'EN_STOCK'],
  },
  reprendre: {
    titre: 'Reprendre un bien',
    sous: 'Le bien est rendu : il n’a plus de responsable et revient en stock.',
    ou: 'Où le rangez-vous ?',
    bouton: 'Reprendre le bien',
    statuts: ['EN_SERVICE'],
  },
} as const;

/** Déplacer un bien, ou le reprendre à celui qui l'avait, en une page. */
export function DeplacerBien({ entiteId, action, bienIdInitial, onNaviguer }: Proprietes) {
  const t = TEXTES[action];
  const [bien, setBien] = useState<BienResume | null>(null);
  const [structureId, setStructureId] = useState<string | null>(null);
  const [lieux, setLieux] = useState<Localisation[]>([]);
  const [demarrage, setDemarrage] = useState<EtatDemarrage | null>(null);
  const [lieuId, setLieuId] = useState('');
  const [date, setDate] = useState(() => new Date().toLocaleDateString('fr-CA'));
  const [abime, setAbime] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [piece, setPiece] = useState<PieceMouvement | null>(null);

  useEffect(() => {
    void Promise.all([
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
        entiteId,
      }),
      appeler<PageStructure>('/api/v1/referentiels/structures?taille=200&statut=ACTIF', { entiteId }),
      appeler<EtatDemarrage>('/api/v1/demarrage', { entiteId }),
    ])
      .then(([l, s, d]) => {
        setLieux((l.donnees ?? []) as Localisation[]);
        setStructureId(structureRacine((s.donnees ?? []) as Structure[])?.id ?? null);
        setDemarrage(d);
      })
      .catch((e: unknown) =>
        setMessage(e instanceof ErreurApi ? e.message : 'Impossible de charger le formulaire.'),
      );
  }, [entiteId]);

  useEffect(() => {
    if (!bienIdInitial) return;
    void appeler<Bien>(`/api/v1/biens/${bienIdInitial}`, { entiteId })
      .then((b) => setBien(b as unknown as BienResume))
      .catch(() => setMessage('Ce bien est introuvable.'));
  }, [bienIdInitial, entiteId]);

  const lieuActuelId = bien?.localisation?.id;
  const bienId = bien?.id;
  useEffect(() => {
    // Le bien peut finir de charger après le choix du lieu : ce choix est gardé.
    setLieuId((choisi) => {
      if (action === 'reprendre') return choisi || (lieuActuelId ?? '');
      return choisi === lieuActuelId ? '' : choisi;
    });
  }, [action, bienId, lieuActuelId]);

  const simple = demarrage?.validationSimple === true;
  const choixLieux = action === 'deplacer' ? lieux.filter((l) => l.id !== lieuActuelId) : lieux;

  function changerBien(b: BienResume | null) {
    setBien(b);
    setLieuId('');
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!bien) return;
    setEnCours(true);
    setMessage(null);
    try {
      if (action === 'reprendre') {
        setPiece(
          await appeler<PieceMouvement>(`/api/v1/biens/${bien.id}/restitutions`, {
            entiteId,
            method: 'POST',
            corps: {
              dateEffet: date,
              localisationRetourId: lieuId,
              etatConstate: abime ? 'MAUVAIS' : 'BON',
              constat: abime ? 'ENDOMMAGE' : 'RESTITUE',
              modeSignature: 'PAPIER_SCANNE',
              soumettreDirectement: true,
            },
          }),
        );
        return;
      }
      // Un bien ajouté simplement n'a pas encore de service : il relève alors de l'organisation.
      const fiche = await appeler<Bien>(`/api/v1/biens/${bien.id}`, { entiteId });
      const destinationStructure = fiche.structureId ?? structureId;
      setPiece(
        await appeler<PieceMouvement>(`/api/v1/biens/${bien.id}/transferts`, {
          entiteId,
          method: 'POST',
          corps: {
            destination: {
              localisationId: lieuId,
              ...(destinationStructure ? { structureId: destinationStructure } : {}),
            },
            dateEffet: date,
            motif: 'Changement de lieu',
            etatConstate: 'BON',
            soumettreDirectement: true,
          },
        }),
      );
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'Le mouvement n’a pas pu être enregistré.');
    } finally {
      setEnCours(false);
    }
  }

  if (piece && bien) {
    const lieu = lieux.find((l) => l.id === lieuId)?.libelle ?? 'ce lieu';
    return (
      <SuccesMouvement
        bienId={bien.id}
        libelleAutre={action === 'deplacer' ? 'Déplacer un autre bien' : 'Reprendre un autre bien'}
        onAutre={() => {
          setPiece(null);
          setBien(null);
        }}
        onNaviguer={onNaviguer}
        enregistre={piece.statut === 'CLOTUREE'}
      >
        {piece.statut === 'CLOTUREE' ? (
          <>
            « {bien.libelle} » est maintenant ici : <strong>{lieu}</strong>.
          </>
        ) : (
          <>
            « {bien.libelle} » ira à <strong>{lieu}</strong> dès qu’un responsable aura validé.
          </>
        )}
      </SuccesMouvement>
    );
  }

  return (
    <section className="simple-page">
      <header className="simple-entete">
        <h1>{t.titre}</h1>
        <p>{t.sous}</p>
      </header>
      <AlerteFlash message={message} />
      <form className="simple-formulaire" onSubmit={(e) => void envoyer(e)}>
        <div className="large">
          <ChoixBien entiteId={entiteId} statuts={t.statuts} bien={bien} onChoisir={changerBien} />
        </div>
        <label className="simple-champ">
          <span className="simple-libelle">{t.ou}</span>
          <select value={lieuId} onChange={(e) => setLieuId(e.target.value)} required>
            <option value="">Choisir…</option>
            {choixLieux.map((l) => (
              <option key={l.id} value={l.id}>
                {l.libelle}
              </option>
            ))}
          </select>
          {demarrage && choixLieux.length === 0 && (
            <small>Vous n’avez pas d’autre lieu. Ajoutez-en un dans Réglages, puis Lieux.</small>
          )}
        </label>
        <label className="simple-champ">
          <span className="simple-libelle">À partir du</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {action === 'reprendre' && (
          <label className="simple-case large">
            <input type="checkbox" checked={abime} onChange={(e) => setAbime(e.target.checked)} />
            Le bien est abîmé
          </label>
        )}
        <div className="simple-valider large">
          <button type="submit" className="bouton" disabled={enCours || !bien || !demarrage}>
            {enCours ? 'Enregistrement…' : simple ? t.bouton : 'Envoyer pour validation'}
          </button>
        </div>
      </form>
    </section>
  );
}
