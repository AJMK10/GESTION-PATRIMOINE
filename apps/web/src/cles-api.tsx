import { useCallback, useEffect, useMemo, useState } from 'react';

import { appeler, type CleApi, type CleApiCreee, type DroitCleApi, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';

const DUREES = [
  { jours: 30, libelle: '30 jours' },
  { jours: 90, libelle: '3 mois (conseillé)' },
  { jours: 180, libelle: '6 mois' },
  { jours: 365, libelle: '1 an (maximum)' },
] as const;

const STATUTS: Record<CleApi['statut'], { libelle: string; ton: string }> = {
  ACTIVE: { libelle: 'Active', ton: 'succes' },
  EXPIREE: { libelle: 'Expirée', ton: 'attente' },
  REVOQUEE: { libelle: 'Révoquée', ton: 'erreur' },
};

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');
const dateHeure = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'Jamais utilisée';

function joursRestants(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

type Formulaire = {
  libelle: string;
  usage: 'LECTURE' | 'ECRITURE';
  permissions: string[];
  dureeJours: number;
  adresses: string;
};

const FORMULAIRE_VIDE: Formulaire = {
  libelle: '',
  usage: 'LECTURE',
  permissions: [],
  dureeJours: 90,
  adresses: '',
};

/**
 * Clés d'accès à l'API (matrice n° 48) : l'administrateur relie un autre logiciel (ERP,
 * comptabilité, tableau de bord) à SIGP. La clé est montrée une seule fois ; elle a ses droits,
 * une date de fin, des adresses IP autorisées, et se révoque en un clic.
 */
export function ClesApi({ entiteId }: { entiteId: string }) {
  const [cles, setCles] = useState<CleApi[]>([]);
  const [droits, setDroits] = useState<DroitCleApi[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [formulaire, setFormulaire] = useState<Formulaire | null>(null);
  const [creee, setCreee] = useState<CleApiCreee | null>(null);
  const [copiee, setCopiee] = useState(false);
  const [aRevoquer, setARevoquer] = useState<{ cle: CleApi; motif: string } | null>(null);

  const charger = useCallback(async () => {
    try {
      const [c, d] = await Promise.all([
        appeler<CleApi[]>('/api/v1/cles-api', { entiteId }),
        appeler<DroitCleApi[]>('/api/v1/cles-api/droits-possibles', { entiteId }),
      ]);
      setCles(c);
      setDroits(d);
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  const proposes = useMemo(
    () => (formulaire?.usage === 'LECTURE' ? droits.filter((d) => d.lecture) : droits),
    [droits, formulaire?.usage],
  );
  const actives = cles.filter((c) => c.statut === 'ACTIVE').length;

  async function creer(f: Formulaire) {
    setEnCours(true);
    setMessage(null);
    try {
      const permissions = f.permissions.filter((p) => proposes.some((d) => d.code === p));
      const adressesAutorisees = f.adresses
        .split(/[\s,;]+/)
        .map((a) => a.trim())
        .filter(Boolean);
      const resultat = await appeler<CleApiCreee>('/api/v1/cles-api', {
        entiteId,
        method: 'POST',
        corps: { libelle: f.libelle.trim(), permissions, dureeJours: f.dureeJours, adressesAutorisees },
      });
      setFormulaire(null);
      setCopiee(false);
      setCreee(resultat);
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Création refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function revoquer(cle: CleApi, motif: string) {
    setEnCours(true);
    setMessage(null);
    try {
      await appeler(`/api/v1/cles-api/${cle.id}/revocation`, {
        entiteId,
        method: 'POST',
        corps: motif.trim() ? { motif: motif.trim() } : {},
      });
      setARevoquer(null);
      setMessage(`✓ Clé « ${cle.libelle} » révoquée : le logiciel est coupé dès son prochain appel.`);
      await charger();
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Révocation refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function copier(texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      setCopiee(true);
    } catch {
      setMessage('Copie impossible : sélectionnez la clé et copiez-la à la main.');
    }
  }

  const origine = typeof window === 'undefined' ? 'https://sigp-web.onrender.com' : window.location.origin;

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Clés d’accès à l’API</h1>
            <p>
              Reliez un autre logiciel (ERP, comptabilité, tableau de bord) à SIGP. Chaque clé n’a que les
              droits cochés, s’arrête à sa date de fin, et se coupe en un clic.
            </p>
          </div>
          <BoutonIcone
            action="cle"
            avecLibelle
            libelle="Créer une clé"
            disabled={droits.length === 0}
            onClick={() => setFormulaire({ ...FORMULAIRE_VIDE })}
          />
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <p className="muted">
            {actives} clé{actives > 1 ? 's' : ''} active{actives > 1 ? 's' : ''} sur 25 au plus.
          </p>
          <div className="table-wrap">
            <table className="tableau tableau-hover org-table" aria-label="Clés d’accès à l’API">
              <thead>
                <tr>
                  <th>Logiciel</th>
                  <th>Clé</th>
                  <th>Droits</th>
                  <th>Valable jusqu’au</th>
                  <th>Dernier appel</th>
                  <th>Statut</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {cles.length === 0 && (
                  <tr>
                    <td colSpan={7}>Aucune clé pour l’instant.</td>
                  </tr>
                )}
                {cles.map((c) => {
                  const reste = joursRestants(c.expireLe);
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.libelle}</strong>
                        <br />
                        <small className="muted">
                          Créée le {date(c.creeLe)} par {c.creePar.nomComplet}
                        </small>
                      </td>
                      <td>
                        <code>{c.apercu}</code>
                        {c.adressesAutorisees.length > 0 && (
                          <>
                            <br />
                            <small className="muted">Depuis : {c.adressesAutorisees.join(', ')}</small>
                          </>
                        )}
                      </td>
                      <td title={c.permissions.join('\n')}>
                        {c.permissions.length} droit{c.permissions.length > 1 ? 's' : ''}
                        <br />
                        <small className="muted">
                          {c.permissions.slice(0, 2).join(', ')}
                          {c.permissions.length > 2 ? '…' : ''}
                        </small>
                      </td>
                      <td>
                        {date(c.expireLe)}
                        {c.statut === 'ACTIVE' && reste <= 15 && (
                          <>
                            <br />
                            <span className="badge-attribution badge-attribution-attente">
                              Expire dans {reste} jour{reste > 1 ? 's' : ''}
                            </span>
                          </>
                        )}
                      </td>
                      <td>
                        {dateHeure(c.derniereUtilisationLe)}
                        {c.derniereAdresseIp && (
                          <>
                            <br />
                            <small className="muted">
                              depuis {c.derniereAdresseIp} · {c.nombreUtilisations} appel
                              {c.nombreUtilisations > 1 ? 's' : ''}
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`badge-attribution badge-attribution-${STATUTS[c.statut].ton}`}>
                          {STATUTS[c.statut].libelle}
                        </span>
                        {c.statut === 'REVOQUEE' && (
                          <>
                            <br />
                            <small className="muted">
                              le {date(c.revoqueeLe)}
                              {c.revoqueePar ? ` par ${c.revoqueePar.nomComplet}` : ''}
                              {c.motifRevocation ? ` : ${c.motifRevocation}` : ''}
                            </small>
                          </>
                        )}
                      </td>
                      <td className="col-actions">
                        {c.statut !== 'REVOQUEE' && (
                          <BoutonIcone
                            action="supprimer"
                            libelle="Révoquer la clé"
                            disabled={enCours}
                            onClick={() => setARevoquer({ cle: c, motif: '' })}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <details className="cles-api-aide">
            <summary>Comment le logiciel se sert de la clé</summary>
            <p>
              Le logiciel envoie la clé dans l’en-tête <code>Authorization</code> de chaque appel, toujours en
              HTTPS :
            </p>
            <pre className="cles-api-exemple">
              {`curl ${origine}/api/v1/biens \\\n  -H "Authorization: Bearer sigp_xxxxxxxxxxxx_…"`}
            </pre>
            <ul>
              <li>Une clé ne sert qu’une organisation : l’en-tête X-Entite-Id est facultatif.</li>
              <li>300 appels par minute au plus, par clé.</li>
              <li>
                Les validations, signatures, clôtures et la gestion des comptes restent réservées aux
                personnes : aucune clé ne peut les faire.
              </li>
              <li>
                Ce que fait la clé est inscrit dans la piste d’audit, au nom de la personne qui l’a créée,
                avec le nom de la clé.
              </li>
              <li>
                Rangez la clé dans le coffre à secrets du logiciel. Ne l’envoyez jamais par e-mail ou par
                message, et ne la mettez jamais dans un fichier partagé ou dans du code.
              </li>
              <li>
                Si une clé a pu être vue par quelqu’un d’autre, révoquez-la tout de suite et créez-en une
                nouvelle.
              </li>
            </ul>
          </details>
        </div>
      </div>

      <Modal
        ouvert={formulaire != null}
        onFermer={() => setFormulaire(null)}
        titre="Créer une clé d’accès"
        sousTitre="Donnez à la clé le moins de droits possible : seulement ce dont le logiciel a besoin."
        largeur="lg"
      >
        {formulaire && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void creer(formulaire);
            }}
          >
            <label>
              Logiciel qui utilisera la clé
              <input
                required
                minLength={3}
                maxLength={80}
                placeholder="Ex. ERP Sage, Power BI de la direction"
                value={formulaire.libelle}
                onChange={(e) => setFormulaire({ ...formulaire, libelle: e.target.value })}
              />
            </label>
            <fieldset className="cles-api-usage">
              <legend>Ce que le logiciel peut faire</legend>
              <label>
                <input
                  type="radio"
                  name="usage"
                  checked={formulaire.usage === 'LECTURE'}
                  onChange={() => setFormulaire({ ...formulaire, usage: 'LECTURE' })}
                />{' '}
                Consulter seulement (conseillé)
              </label>
              <label>
                <input
                  type="radio"
                  name="usage"
                  checked={formulaire.usage === 'ECRITURE'}
                  onChange={() => setFormulaire({ ...formulaire, usage: 'ECRITURE' })}
                />{' '}
                Consulter et modifier
              </label>
            </fieldset>
            <fieldset className="cles-api-droits">
              <legend>
                Droits de la clé{' '}
                <button
                  type="button"
                  className="lien-action"
                  onClick={() =>
                    setFormulaire({
                      ...formulaire,
                      permissions:
                        formulaire.permissions.length === proposes.length ? [] : proposes.map((d) => d.code),
                    })
                  }
                >
                  {formulaire.permissions.length === proposes.length ? 'Tout décocher' : 'Tout cocher'}
                </button>
              </legend>
              <div className="cles-api-liste-droits">
                {proposes.map((d) => (
                  <label key={d.code} title={d.code}>
                    <input
                      type="checkbox"
                      checked={formulaire.permissions.includes(d.code)}
                      onChange={(e) =>
                        setFormulaire({
                          ...formulaire,
                          permissions: e.target.checked
                            ? [...formulaire.permissions, d.code]
                            : formulaire.permissions.filter((p) => p !== d.code),
                        })
                      }
                    />{' '}
                    {d.libelle}
                    {!d.lecture && <small className="muted"> · modifie</small>}
                  </label>
                ))}
              </div>
              <small className="muted">
                Seuls vos propres droits sont proposés, sans les validations, signatures et réglages de
                sécurité, qui restent humains.
              </small>
            </fieldset>
            <label>
              Durée de validité
              <select
                value={formulaire.dureeJours}
                onChange={(e) => setFormulaire({ ...formulaire, dureeJours: Number(e.target.value) })}
              >
                {DUREES.map((d) => (
                  <option key={d.jours} value={d.jours}>
                    {d.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Adresses IP autorisées (facultatif)
              <textarea
                rows={2}
                placeholder="Ex. 41.207.12.5 ou 41.207.12.0/24 — une par ligne. Vide : toutes les adresses."
                value={formulaire.adresses}
                onChange={(e) => setFormulaire({ ...formulaire, adresses: e.target.value })}
              />
            </label>
            <BoutonIcone
              action="cle"
              avecLibelle
              libelle="Créer la clé"
              type="submit"
              disabled={
                enCours ||
                formulaire.permissions.filter((p) => proposes.some((d) => d.code === p)).length === 0
              }
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={creee != null}
        onFermer={() => {
          if (
            copiee ||
            window.confirm(
              'Vous n’avez pas copié la clé. Elle ne sera plus jamais affichée. Fermer quand même ?',
            )
          ) {
            setCreee(null);
          }
        }}
        titre="Copiez la clé maintenant"
        sousTitre={
          creee ? `« ${creee.cleApi.libelle} », valable jusqu’au ${date(creee.cleApi.expireLe)}` : undefined
        }
      >
        {creee && (
          <div className="formulaire">
            <p className="cles-api-alerte">
              Elle ne sera <strong>plus jamais affichée</strong> : SIGP n’en garde qu’une empreinte. Collez-la
              directement dans le logiciel, sans passer par un e-mail ou un message.
            </p>
            <input
              className="cles-api-valeur"
              readOnly
              value={creee.cle}
              aria-label="Clé d’accès"
              onFocus={(e) => e.target.select()}
            />
            <div className="attribution-actions">
              <BoutonIcone
                action="enregistrer"
                avecLibelle
                libelle={copiee ? 'Copiée' : 'Copier la clé'}
                onClick={() => void copier(creee.cle)}
              />
              <BoutonIcone
                action="valider"
                avecLibelle
                libelle="C’est fait"
                disabled={!copiee}
                onClick={() => setCreee(null)}
              />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={aRevoquer != null}
        onFermer={() => setARevoquer(null)}
        titre="Révoquer la clé"
        sousTitre={aRevoquer ? `« ${aRevoquer.cle.libelle} » (${aRevoquer.cle.apercu})` : undefined}
      >
        {aRevoquer && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void revoquer(aRevoquer.cle, aRevoquer.motif);
            }}
          >
            <p>
              Le logiciel qui l’utilise sera refusé dès son prochain appel. C’est définitif : pour le
              reconnecter, il faudra créer une nouvelle clé.
            </p>
            <label>
              Motif (facultatif)
              <input
                maxLength={300}
                placeholder="Ex. clé exposée, prestataire changé"
                value={aRevoquer.motif}
                onChange={(e) => setARevoquer({ ...aRevoquer, motif: e.target.value })}
              />
            </label>
            <BoutonIcone action="supprimer" avecLibelle libelle="Révoquer" type="submit" disabled={enCours} />
          </form>
        )}
      </Modal>
    </div>
  );
}
