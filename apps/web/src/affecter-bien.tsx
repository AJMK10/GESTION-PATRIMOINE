import { useEffect, useState, type FormEvent } from 'react';

import {
  appeler,
  ErreurApi,
  type Agent,
  type Bien,
  type BienResume,
  type EtatDemarrage,
  type Localisation,
  type PageAgent,
  type PageLocalisation,
  type PageStructure,
  type PieceMouvement,
  type Structure,
} from './api.js';
import { ChoixBien } from './choix-bien.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';
import { structureRacine, SuccesMouvement } from './mouvement-simple.js';
import { RemiseSignee } from './remise-signee.js';
import { Trait } from './trait.js';

interface Proprietes {
  entiteId: string;
  bienIdInitial?: string | undefined;
  peutConfirmerEtiquette: boolean;
  peutInviter: boolean;
  peutReglerValidation: boolean;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
}

const STATUTS = ['EN_SERVICE', 'EN_STOCK'] as const;

type Cible = 'PERSONNE' | 'SERVICE' | 'LIEU';

const CIBLES: { cible: Cible; titre: string; sous: string; picto: string }[] = [
  { cible: 'PERSONNE', titre: 'Une personne', sous: 'Elle en est responsable', picto: 'personne' },
  { cible: 'SERVICE', titre: 'Un service', sous: 'Partagé par une équipe', picto: 'organisation' },
  { cible: 'LIEU', titre: 'Un lieu seulement', sous: 'Personne n’est désigné', picto: 'localisations' },
];

/**
 * Affecter un bien à une personne, à un service ou seulement à un lieu. En validation simple, c'est
 * enregistré aussitôt ; sinon la pièce part en validation.
 */
export function AffecterBien({
  entiteId,
  bienIdInitial,
  peutInviter,
  peutReglerValidation,
  onNaviguer,
}: Proprietes) {
  const [bien, setBien] = useState<BienResume | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [lieux, setLieux] = useState<Localisation[]>([]);
  const [demarrage, setDemarrage] = useState<EtatDemarrage | null>(null);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [cible, setCible] = useState<Cible>('PERSONNE');
  const [agentId, setAgentId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [lieuId, setLieuId] = useState('');
  const [date, setDate] = useState(() => new Date().toLocaleDateString('fr-CA'));
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [piece, setPiece] = useState<PieceMouvement | null>(null);
  // Remise en main propre : la personne signe tout de suite à l'écran, avec photos du bien.
  const [signerMaintenant, setSignerMaintenant] = useState(true);
  const [plusTard, setPlusTard] = useState(false);

  useEffect(() => {
    void Promise.all([
      appeler<PageAgent>('/api/v1/referentiels/agents?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
        entiteId,
      }),
      appeler<EtatDemarrage>('/api/v1/demarrage', { entiteId }),
      appeler<PageStructure>('/api/v1/referentiels/structures?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([a, l, d, s]) => {
        setAgents((a.donnees ?? []) as Agent[]);
        setLieux((l.donnees ?? []) as Localisation[]);
        setDemarrage(d);
        setStructures((s.donnees ?? []) as Structure[]);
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

  // Le bien reste par défaut là où il est. Seul un changement de bien réinitialise la saisie,
  // pas la relecture du même bien.
  const bienId = bien?.id;
  const lieuActuelId = bien?.localisation?.id;
  useEffect(() => {
    // Le bien peut finir de charger après le choix du lieu : ce choix est gardé.
    if (lieuActuelId) setLieuId((choisi) => choisi || lieuActuelId);
  }, [bienId, lieuActuelId]);

  const etiquetteManquante =
    bien != null && bien.statutEtiquetage !== 'CONFIRMEE' && bien.statutEtiquetage !== 'SANS_ETIQUETTE';
  const simple = demarrage?.validationSimple === true;
  const personne = agents.find((a) => a.id === agentId);
  const service = structures.find((s) => s.id === serviceId);
  const racine = structureRacine(structures);

  function changerBien(b: BienResume | null) {
    setBien(b);
    setLieuId('');
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!bien) {
      setMessage('Choisissez d’abord un bien.');
      return;
    }
    // Un lieu sans responsable : le bien relève de l'organisation entière.
    const detenteur =
      cible === 'PERSONNE'
        ? { type: 'AGENT', id: agentId }
        : { type: 'STRUCTURE', id: cible === 'SERVICE' ? serviceId : (racine?.id ?? '') };
    setEnCours(true);
    setMessage(null);
    try {
      // Parcours obligatoire : photo, puis étiquette, puis affectation (pas de raccourci).
      if (etiquetteManquante) {
        setMessage('Étiquetez d’abord ce bien : l’affectation vient après.');
        return;
      }
      setPiece(
        await appeler<PieceMouvement>(`/api/v1/biens/${bien.id}/affectations`, {
          entiteId,
          method: 'POST',
          corps: {
            typeAffectation: cible === 'PERSONNE' ? 'INDIVIDUELLE' : 'COLLECTIVE',
            detenteur,
            localisationId: lieuId,
            dateEffet: date,
            etatConstate: 'BON',
            modeSignature: cible === 'PERSONNE' && signerMaintenant ? 'TABLETTE' : 'PAPIER_SCANNE',
            motif: cible === 'LIEU' ? 'Affectation à un lieu' : 'Affectation',
            soumettreDirectement: true,
          },
        }),
      );
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'L’affectation n’a pas pu être envoyée.');
    } finally {
      setEnCours(false);
    }
  }

  if (piece && bien && piece.statut === 'VALIDEE' && piece.modeSignature === 'TABLETTE' && !plusTard) {
    return (
      <RemiseSignee
        entiteId={entiteId}
        piece={piece}
        libelleBien={bien.libelle}
        nomDetenteur={personne ? `${personne.prenoms ?? ''} ${personne.nom}`.trim() : 'le détenteur'}
        onTerminee={setPiece}
        onPlusTard={() => setPlusTard(true)}
      />
    );
  }

  if (piece && bien) {
    const lieu = lieux.find((l) => l.id === lieuId)?.libelle ?? 'ce lieu';
    const aQui =
      cible === 'PERSONNE'
        ? personne
          ? `${personne.prenoms ?? ''} ${personne.nom}`.trim()
          : 'cette personne'
        : cible === 'SERVICE'
          ? (service?.libelle ?? 'ce service')
          : null;
    const enregistre = piece.statut === 'CLOTUREE';
    return (
      <SuccesMouvement
        bienId={bien.id}
        enregistre={enregistre}
        libelleAutre="Affecter un autre bien"
        onAutre={() => {
          setPiece(null);
          setPlusTard(false);
          setBien(null);
          setAgentId('');
          setServiceId('');
        }}
        onNaviguer={onNaviguer}
      >
        {enregistre ? (
          <>
            « {bien.libelle} » est{' '}
            {aQui ? (
              <>
                confié à <strong>{aQui}</strong>,{' '}
              </>
            ) : (
              'placé ici : '
            )}
            {lieu}.
          </>
        ) : (
          <>
            « {bien.libelle} » sera{' '}
            {aQui ? (
              <>
                confié à <strong>{aQui}</strong>
              </>
            ) : (
              <>placé ici : {lieu}</>
            )}{' '}
            {piece.statut === 'VALIDEE'
              ? 'dès que la remise aura été signée : ouvrez le bien pour la faire signer.'
              : 'dès qu’un responsable aura validé et que la remise aura été signée.'}
          </>
        )}
      </SuccesMouvement>
    );
  }

  return (
    <section className="simple-page">
      <header className="simple-entete">
        <h1>Affecter un bien</h1>
        <p>Dites qui l’utilise et où il se trouve.</p>
      </header>
      <AlerteFlash message={message} />
      {demarrage && !simple && demarrage.nbAutresValideurs === 0 && (
        <div className="simple-avis">
          <p>
            <strong>Il vous faut un deuxième responsable.</strong> Une affectation doit être validée par une
            autre personne que vous, et personne d’autre ne peut encore le faire.
            {peutReglerValidation && ' Vous pouvez aussi choisir la validation simple, dans Réglages.'}
          </p>
          {peutInviter && (
            <button type="button" className="bouton" onClick={() => onNaviguer('utilisateurs')}>
              Inviter un administrateur
            </button>
          )}
        </div>
      )}
      <form className="simple-formulaire" onSubmit={(e) => void envoyer(e)}>
        <div className="large" data-visite="affecter-bien">
          <ChoixBien entiteId={entiteId} statuts={STATUTS} bien={bien} onChoisir={changerBien} />
        </div>
        <fieldset className="simple-choix trois large" data-visite="affecter-cible">
          <legend className="simple-libelle">L’affecter à</legend>
          {CIBLES.map((c) => (
            <label key={c.cible} className={cible === c.cible ? 'actif' : undefined}>
              <input
                type="radio"
                name="cible-affectation"
                checked={cible === c.cible}
                onChange={() => setCible(c.cible)}
              />
              <Picto vue={c.picto} />
              <span>
                <strong>{c.titre}</strong>
                <small>{c.sous}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {cible === 'SERVICE' && (
          <label className="simple-champ">
            <span className="simple-libelle">Quel service ?</span>
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} required>
              <option value="">Choisir…</option>
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.libelle}
                </option>
              ))}
            </select>
          </label>
        )}
        {cible === 'PERSONNE' && (
          <label className="simple-champ">
            <span className="simple-libelle">À qui ?</span>
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} required>
              <option value="">Choisir…</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {`${a.prenoms ?? ''} ${a.nom}`.trim()}
                </option>
              ))}
            </select>
          </label>
        )}
        {cible === 'PERSONNE' && (
          <label className="simple-case large">
            <input
              type="checkbox"
              checked={signerMaintenant}
              onChange={(e) => setSignerMaintenant(e.target.checked)}
            />
            <span>
              <strong>La personne est là et signe sur cet écran</strong>
              <small>
                Photo du bien, relecture et signature au doigt : le procès-verbal est prêt aussitôt.
              </small>
            </span>
          </label>
        )}
        <label className="simple-champ" data-visite="affecter-lieu">
          <span className="simple-libelle">Où sera-t-il ?</span>
          <select value={lieuId} onChange={(e) => setLieuId(e.target.value)} required>
            <option value="">Choisir…</option>
            {lieux.map((l) => (
              <option key={l.id} value={l.id}>
                {l.libelle}
              </option>
            ))}
          </select>
        </label>
        <label className="simple-champ">
          <span className="simple-libelle">À partir du</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {etiquetteManquante && bien && (
          <div className="simple-avis large">
            <p>
              <strong>
                <Trait nom="lock" /> Ce bien n’est pas encore étiqueté.
              </strong>{' '}
              Les étapes se suivent : photo du bien, puis étiquette (imprimée, collée et confirmée), puis
              affectation.
            </p>
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => onNaviguer('biens', { bienId: bien.id, onglet: 'etiquetage' })}
            >
              Étiqueter ce bien
            </button>
          </div>
        )}
        <div className="simple-valider large" data-visite="affecter-valider">
          <button
            type="submit"
            className="bouton"
            disabled={enCours || !bien || !demarrage || etiquetteManquante}
          >
            {enCours ? 'Enregistrement…' : simple ? 'Affecter le bien' : 'Envoyer pour validation'}
          </button>
        </div>
      </form>
    </section>
  );
}
