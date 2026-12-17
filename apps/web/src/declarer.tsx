import { useEffect, useState, type FormEvent } from 'react';

import { appeler, ErreurApi, type Bien, type BienResume } from './api.js';
import { ChoixBien } from './choix-bien.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';

type TypeDeclaration = 'PANNE' | 'PERTE' | 'VOL';

interface Proprietes {
  entiteId: string;
  bienIdInitial?: string | undefined;
  peutPanne: boolean;
  peutPerte: boolean;
  onAccueil: () => void;
}

const CHOIX: { type: TypeDeclaration; titre: string; sous: string; picto: string }[] = [
  { type: 'PANNE', titre: 'Une panne', sous: 'Le bien ne marche plus', picto: 'gmao' },
  { type: 'PERTE', titre: 'Une perte', sous: 'Le bien est introuvable', picto: 'declarations-perte' },
  { type: 'VOL', titre: 'Un vol', sous: 'Le bien a été volé', picto: 'infractions' },
];

/** Déclarer une panne (demande d'intervention), une perte ou un vol. */
export function Declarer({ entiteId, bienIdInitial, peutPanne, peutPerte, onAccueil }: Proprietes) {
  const choix = CHOIX.filter((c) => (c.type === 'PANNE' ? peutPanne : peutPerte));
  const [type, setType] = useState<TypeDeclaration>(choix[0]?.type ?? 'PANNE');
  const [bien, setBien] = useState<BienResume | null>(null);
  const [explication, setExplication] = useState('');
  const [lieu, setLieu] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [envoyee, setEnvoyee] = useState(false);

  useEffect(() => {
    if (!bienIdInitial) return;
    void appeler<Bien>(`/api/v1/biens/${bienIdInitial}`, { entiteId })
      .then((b) => setBien(b as unknown as BienResume))
      .catch(() => setMessage('Ce bien est introuvable.'));
  }, [bienIdInitial, entiteId]);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!bien) {
      setMessage('Choisissez d’abord un bien.');
      return;
    }
    setEnCours(true);
    setMessage(null);
    try {
      if (type === 'PANNE') {
        await appeler('/api/v1/demandes-intervention', {
          entiteId,
          method: 'POST',
          corps: {
            bienId: bien.id,
            libelle: `Panne — ${bien.codeBien}`,
            description: explication.trim(),
            urgence: 'NORMALE',
          },
        });
      } else {
        await appeler('/api/v1/declarations-perte', {
          entiteId,
          method: 'POST',
          corps: {
            bienId: bien.id,
            type,
            dateConstat: new Date().toLocaleDateString('fr-CA'),
            lieuConstat: lieu.trim(),
            circonstances: explication.trim(),
          },
        });
      }
      setEnvoyee(true);
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'La déclaration n’a pas pu être envoyée.');
    } finally {
      setEnCours(false);
    }
  }

  if (envoyee && bien) {
    return (
      <section className="simple-page">
        <div className="simple-succes">
          <span className="simple-coche" aria-hidden>
            ✓
          </span>
          <h1>Déclaration envoyée</h1>
          <p>
            {type === 'PANNE'
              ? `Une demande de réparation a été créée pour « ${bien.libelle} ».`
              : `La déclaration pour « ${bien.libelle} » est enregistrée. Un responsable va l’examiner.`}
            {type === 'VOL' && ' Pensez à porter plainte : le numéro de la plainte sera demandé.'}
          </p>
          <div className="simple-suite">
            <button type="button" className="bouton" onClick={onAccueil}>
              Retour à l’accueil
            </button>
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => {
                setEnvoyee(false);
                setBien(null);
                setExplication('');
                setLieu('');
              }}
            >
              Faire une autre déclaration
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="simple-page">
      <header className="simple-entete">
        <h1>Signaler une panne ou une perte</h1>
      </header>
      <AlerteFlash message={message} />
      <form className="simple-formulaire" onSubmit={(e) => void envoyer(e)}>
        <fieldset className="simple-choix large">
          <legend className="simple-libelle">Que se passe-t-il ?</legend>
          {choix.map((c) => (
            <label key={c.type} className={type === c.type ? 'actif' : undefined}>
              <input
                type="radio"
                name="type-declaration"
                checked={type === c.type}
                onChange={() => {
                  setType(c.type);
                  // Le bien déjà choisi reste s'il peut être déclaré ainsi.
                  const permis: readonly string[] = c.type === 'PANNE' ? STATUTS_PANNE : STATUTS_PERTE;
                  if (bien && !permis.includes(bien.statut)) setBien(null);
                }}
              />
              <Picto vue={c.picto} />
              <span>
                <strong>{c.titre}</strong>
                <small>{c.sous}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="large">
          <ChoixBien
            entiteId={entiteId}
            statuts={type === 'PANNE' ? STATUTS_PANNE : STATUTS_PERTE}
            bien={bien}
            onChoisir={setBien}
          />
        </div>
        {type !== 'PANNE' && (
          <label className="simple-champ large">
            <span className="simple-libelle">Où était-il ?</span>
            <input
              value={lieu}
              onChange={(e) => setLieu(e.target.value)}
              maxLength={200}
              placeholder="Ex. Bureau 204, siège"
              required
            />
          </label>
        )}
        <label className="simple-champ large">
          <span className="simple-libelle">Expliquez en quelques mots</span>
          <textarea
            value={explication}
            onChange={(e) => setExplication(e.target.value)}
            rows={4}
            maxLength={1000}
            required
          />
        </label>
        <div className="simple-valider large">
          <button type="submit" className="bouton" disabled={enCours || !bien}>
            {enCours ? 'Envoi…' : 'Envoyer la déclaration'}
          </button>
        </div>
      </form>
    </section>
  );
}

const STATUTS_PANNE = ['EN_SERVICE', 'EN_STOCK', 'EN_PRET'] as const;
const STATUTS_PERTE = ['EN_SERVICE'] as const;
