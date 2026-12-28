import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  appeler,
  type Bien,
  type BienPositionne,
  type BienResume,
  type CarteBiens,
  ErreurApi,
  type LieuCarte,
  type Localisation,
  type PageBienResume,
} from './api.js';
import { centreDuPays, lieuxAPlacer, type Position, regrouperParPosition } from './carte-points.js';
import { Trait } from './trait.js';

interface Proprietes {
  entiteId: string;
  /** Bien à montrer à l'ouverture (« Voir sur la carte »). */
  bienIdInitial?: string | undefined;
  peutPlacer: boolean;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
}

const TUILES =
  (import.meta.env['VITE_CARTE_TUILES'] as string | undefined) ??
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const MENTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ZOOM_LIEU = 16;

const biens = (n: number) => `${n} bien${n > 1 ? 's' : ''}`;
const texte = (e: unknown, repli: string) => (e instanceof ErreurApi ? e.message : repli);

function icone(nb: number, etat: '' | 'choisi' | 'nouveau') {
  return L.divIcon({
    className: `carte-point ${etat}`,
    html: `<span>${etat === 'nouveau' ? '' : nb}</span>`,
    iconSize: [38, 38],
    iconAnchor: [0, 38],
  });
}

const ZOOM_BIEN = 18;

/** Petit point d'un bien montré à sa propre position GPS. */
function iconeBien(choisi: boolean) {
  return L.divIcon({
    className: `carte-bien${choisi ? ' choisi' : ''}`,
    html: '<span></span>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

const dateCourte = (iso: string) => new Date(iso).toLocaleDateString('fr-FR');

/**
 * Biens sur une carte OpenStreetMap : à leur propre position quand elle a été relevée à
 * l'inventaire, sinon à la position de leur lieu.
 */
export function Carte({ entiteId, bienIdInitial, peutPlacer, onNaviguer }: Proprietes) {
  const zone = useRef<HTMLDivElement>(null);
  const carte = useRef<L.Map | null>(null);
  const calque = useRef<L.LayerGroup | null>(null);
  const cadree = useRef(false);

  const [donnees, setDonnees] = useState<CarteBiens | null>(null);
  const [lieuChoisi, setLieuChoisi] = useState<string | null>(null);
  const [bienChoisi, setBienChoisi] = useState<string | null>(null);
  const [contenu, setContenu] = useState<BienResume[] | null>(null);
  const [placement, setPlacement] = useState<LieuCarte | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [precision, setPrecision] = useState<number | null>(null);
  const [recherche, setRecherche] = useState('');
  const [resultats, setResultats] = useState<BienResume[] | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fondAbsent, setFondAbsent] = useState(false);

  const lieux = useMemo(() => donnees?.lieux ?? [], [donnees]);
  const positionnes = useMemo<BienPositionne[]>(() => donnees?.biensPositionnes ?? [], [donnees]);
  const biensParId = useMemo(() => new Map(positionnes.map((b) => [b.id, b])), [positionnes]);
  const points = useMemo(() => regrouperParPosition(lieux), [lieux]);
  const aPlacer = useMemo(() => lieuxAPlacer(lieux), [lieux]);
  // Placer un site ne sert plus à rien quand tous ses lieux ont leur propre position.
  const sitesUtiles = aPlacer.lieux.length > 0 ? aPlacer.sites : aPlacer.sites.filter((s) => s.nbBiens > 0);
  const point = points.find((p) => p.lieux.some((l) => l.id === lieuChoisi)) ?? null;
  const choisiSansPosition = !point ? (lieux.find((l) => l.id === lieuChoisi) ?? null) : null;

  const charger = useCallback(async () => {
    const d = await appeler<CarteBiens>('/api/v1/biens/carte', { entiteId });
    setDonnees(d);
    return d;
  }, [entiteId]);

  useEffect(() => {
    charger().catch((e: unknown) => setMessage(texte(e, 'Impossible de charger la carte.')));
  }, [charger]);

  useEffect(() => {
    if (!zone.current) return;
    const m = L.map(zone.current).setView([7.54, -5.55], 7);
    L.tileLayer(TUILES, { attribution: MENTION, maxZoom: 19 })
      .on('tileerror', () => setFondAbsent(true))
      .on('tileload', () => setFondAbsent(false))
      .addTo(m);
    L.control.scale({ imperial: false }).addTo(m);
    calque.current = L.layerGroup().addTo(m);
    carte.current = m;
    const taille = new ResizeObserver(() => m.invalidateSize());
    taille.observe(zone.current);
    return () => {
      taille.disconnect();
      m.remove();
      carte.current = null;
      calque.current = null;
      cadree.current = false;
    };
  }, []);

  const montrer = useCallback((p: Position, zoom = ZOOM_LIEU) => {
    const m = carte.current;
    if (m) m.setView([p.latitude, p.longitude], Math.max(m.getZoom(), zoom));
  }, []);

  const choisirBien = useCallback(
    (id: string, lieuId: string | null | undefined, depuis: readonly LieuCarte[]) => {
      setResultats(null);
      setPlacement(null);
      setPosition(null);
      const lieu = depuis.find((l) => l.id === lieuId);
      if (!lieu) {
        setMessage('Ce bien n’a pas de lieu. Indiquez-en un avec « Déplacer » sur sa fiche.');
        return;
      }
      setMessage(null);
      setBienChoisi(id);
      setLieuChoisi(lieu.id);
      const propre = biensParId.get(id);
      if (propre) montrer(propre, ZOOM_BIEN);
      else if (lieu.latitude !== undefined && lieu.longitude !== undefined) {
        montrer({ latitude: lieu.latitude, longitude: lieu.longitude });
      }
    },
    [montrer, biensParId],
  );

  // Premier cadrage : tous les points, sinon le pays.
  useEffect(() => {
    const m = carte.current;
    if (!m || !donnees || cadree.current) return;
    cadree.current = true;
    const tous: [number, number][] = [
      ...points.map((p): [number, number] => [p.latitude, p.longitude]),
      ...positionnes.map((b): [number, number] => [b.latitude, b.longitude]),
    ];
    if (tous.length > 0) {
      m.fitBounds(L.latLngBounds(tous), {
        padding: [50, 50],
        maxZoom: ZOOM_LIEU,
      });
    } else {
      const [lat, lng, zoom] = centreDuPays(donnees.pays);
      m.setView([lat, lng], zoom);
    }
  }, [donnees, points, positionnes]);

  const pret = donnees !== null;
  useEffect(() => {
    if (!bienIdInitial || !pret) return;
    let actif = true;
    appeler<Bien>(`/api/v1/biens/${bienIdInitial}`, { entiteId })
      .then((b) => {
        if (actif) choisirBien(b.id, b.localisationId, lieux);
      })
      .catch((e: unknown) => {
        if (actif) setMessage(texte(e, 'Bien introuvable.'));
      });
    return () => {
      actif = false;
    };
    // Une seule fois par bien demandé : un rechargement des lieux ne doit pas redéplacer la carte.
  }, [bienIdInitial, pret, entiteId]);

  useEffect(() => {
    const c = calque.current;
    if (!c) return;
    c.clearLayers();
    for (const p of points) {
      const titre = `${p.lieux.map((l) => l.libelle).join(', ')} : ${biens(p.nbBiens)}`;
      L.marker([p.latitude, p.longitude], {
        icon: icone(p.nbBiens, p === point ? 'choisi' : ''),
        title: titre,
        alt: titre,
        zIndexOffset: p === point ? 1000 : 0,
        opacity: placement ? 0.5 : 1,
        interactive: !placement,
      })
        .on('click', () => {
          setBienChoisi(null);
          setMessage(null);
          setResultats(null);
          setLieuChoisi((p.lieux.find((l) => l.nbBiens > 0) ?? p.lieux[0]!).id);
        })
        .addTo(c);
    }
    for (const b of positionnes) {
      const choisi = b.id === bienChoisi;
      const titre = `${b.libelle} (${b.codeBien}) : position relevée le ${dateCourte(b.releveLe)}`;
      L.marker([b.latitude, b.longitude], {
        icon: iconeBien(choisi),
        title: titre,
        alt: titre,
        zIndexOffset: choisi ? 1500 : 500,
        opacity: placement ? 0.5 : 1,
        interactive: !placement,
      })
        .on('click', () => {
          setMessage(null);
          setResultats(null);
          setBienChoisi(b.id);
          if (b.localisationId) setLieuChoisi(b.localisationId);
        })
        .addTo(c);
    }
    if (placement && position) {
      L.marker([position.latitude, position.longitude], {
        icon: icone(0, 'nouveau'),
        draggable: true,
        alt: `Nouvelle position de ${placement.libelle}`,
        zIndexOffset: 2000,
      })
        .on('dragend', (e) => {
          const { lat, lng } = (e.target as L.Marker).getLatLng().wrap();
          setPosition({ latitude: lat, longitude: lng });
          setPrecision(null);
        })
        .addTo(c);
    }
  }, [points, point, placement, position, positionnes, bienChoisi]);

  useEffect(() => {
    const m = carte.current;
    if (!m || !placement) return;
    const poser = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng.wrap();
      setPosition({ latitude: lat, longitude: lng });
      setPrecision(null);
    };
    m.on('click', poser);
    m.getContainer().classList.add('carte-viser');
    return () => {
      m.off('click', poser);
      m.getContainer().classList.remove('carte-viser');
    };
  }, [placement]);

  // Biens des lieux du point choisi.
  const cleContenu = (point?.lieux ?? (choisiSansPosition ? [choisiSansPosition] : []))
    .filter((l) => l.nbBiens > 0)
    .map((l) => l.id)
    .join(',');
  useEffect(() => {
    setContenu(null);
    if (!cleContenu) return;
    let actif = true;
    const ids = cleContenu.split(',');
    Promise.all(
      ids.map((id) => appeler<PageBienResume>(`/api/v1/biens?taille=200&localisationId=${id}`, { entiteId })),
    )
      .then((pages) => {
        if (!actif) return;
        // La liste de l'API descend aux sous-lieux : chaque bien ne doit compter que dans le sien.
        const uniques = new Map<string, BienResume>();
        for (const page of pages) {
          for (const b of (page.donnees ?? []) as BienResume[]) {
            if (b.statut !== 'SORTI' && b.localisation?.id && ids.includes(b.localisation.id)) {
              uniques.set(b.id, b);
            }
          }
        }
        setContenu([...uniques.values()]);
      })
      .catch((e: unknown) => {
        if (actif) setMessage(texte(e, 'Impossible de charger les biens de ce lieu.'));
      });
    return () => {
      actif = false;
    };
  }, [cleContenu, entiteId]);

  async function chercher() {
    const q = recherche.trim();
    if (!q) return;
    setMessage(null);
    try {
      const page = await appeler<PageBienResume>(
        `/api/v1/biens?${new URLSearchParams({ q, taille: '20' }).toString()}`,
        { entiteId },
      );
      const trouves = ((page.donnees ?? []) as BienResume[]).filter((b) => b.statut !== 'SORTI');
      if (trouves.length === 1) choisirBien(trouves[0]!.id, trouves[0]!.localisation?.id, lieux);
      else setResultats(trouves);
    } catch (e: unknown) {
      setMessage(texte(e, 'Recherche impossible.'));
    }
  }

  function commencer(lieu: LieuCarte) {
    setMessage(null);
    setResultats(null);
    setPrecision(null);
    setPlacement(lieu);
    const actuelle =
      lieu.latitude !== undefined && lieu.longitude !== undefined
        ? { latitude: lieu.latitude, longitude: lieu.longitude }
        : null;
    setPosition(actuelle);
    if (actuelle) montrer(actuelle);
    zone.current?.scrollIntoView({ block: 'nearest' });
  }

  function arreter() {
    setPlacement(null);
    setPosition(null);
    setPrecision(null);
  }

  function maPosition() {
    if (!('geolocation' in navigator)) {
      setMessage('Cet appareil ne donne pas sa position. Cliquez sur la carte.');
      return;
    }
    setMessage(null);
    setEnCours(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setEnCours(false);
        const ici = { latitude: p.coords.latitude, longitude: p.coords.longitude };
        setPosition(ici);
        setPrecision(Math.round(p.coords.accuracy));
        montrer(ici, 17);
      },
      (e) => {
        setEnCours(false);
        setMessage(
          e.code === e.PERMISSION_DENIED
            ? 'La position est refusée par le navigateur. Autorisez-la, ou cliquez sur la carte.'
            : 'Position introuvable. Cliquez sur la carte.',
        );
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  async function enregistrer() {
    if (!placement || !position) return;
    setEnCours(true);
    setMessage(null);
    const arrondi = (n: number) => Math.round(n * 1e6) / 1e6;
    try {
      await appeler<Localisation>(`/api/v1/referentiels/localisations/${placement.id}`, {
        entiteId,
        method: 'PATCH',
        ifMatch: String(placement.version),
        corps: { latitude: arrondi(position.latitude), longitude: arrondi(position.longitude) },
      });
      setLieuChoisi(placement.id);
      setBienChoisi(null);
      arreter();
      await charger();
    } catch (e: unknown) {
      setMessage(texte(e, 'La position n’a pas pu être enregistrée.'));
      // Lieu modifié entre-temps : la version relue permet de réessayer.
      const relu = await charger().catch(() => null);
      const lieu = relu?.lieux.find((l) => l.id === placement.id);
      if (lieu) setPlacement((p) => (p ? lieu : p));
    } finally {
      setEnCours(false);
    }
  }

  const boutonPlacer = (l: LieuCarte, libelle: string) =>
    peutPlacer && (
      <button
        type="button"
        className="lien"
        onClick={() => commencer(l)}
        aria-label={`${libelle} : ${l.libelle}`}
      >
        {libelle}
      </button>
    );

  const listeBiens = (lieu: LieuCarte) => {
    if (lieu.nbBiens === 0) return null;
    if (!contenu) return <p className="etat">Chargement…</p>;
    const ici = contenu.filter((b) => b.localisation?.id === lieu.id);
    return (
      <>
        <ul className="carte-biens">
          {ici.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className={b.id === bienChoisi ? 'actif' : undefined}
                onClick={() => onNaviguer('biens', { bienId: b.id })}
              >
                <strong>{b.libelle}</strong>
                <small>{b.codeBien}</small>
              </button>
            </li>
          ))}
        </ul>
        {lieu.nbBiens > ici.length && (
          <p className="etat">Et {biens(lieu.nbBiens - ici.length)} de plus dans ce lieu.</p>
        )}
      </>
    );
  };

  return (
    <section className="carte-page">
      <div className="page-header">
        <div>
          <h1>Carte des biens</h1>
          <p className="etat">
            <span className="carte-legende-bien" aria-hidden /> Un bien à la position relevée à l’inventaire ·{' '}
            <span className="carte-legende-lieu" aria-hidden /> un lieu et ses biens pas encore relevés
          </p>
        </div>
        <form
          className="toolbar-inline"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void chercher();
          }}
        >
          <input
            type="search"
            value={recherche}
            onChange={(e) => {
              setRecherche(e.target.value);
              setResultats(null);
            }}
            placeholder="Nom ou code du bien"
            aria-label="Chercher un bien"
          />
          <button type="submit" className="bouton" disabled={!recherche.trim() || !pret}>
            Localiser
          </button>
        </form>
      </div>

      {message && (
        <p className="alerte" role="alert">
          {message}
        </p>
      )}
      {fondAbsent && (
        <p className="alerte" role="status">
          Le fond de carte ne se charge pas. Vérifiez votre connexion internet.
        </p>
      )}

      {placement && (
        <div className="carte-placement" role="status">
          <p>
            <strong>Où se trouve « {placement.libelle} » ?</strong>{' '}
            {position
              ? 'Faites glisser le point pour l’ajuster, puis enregistrez.'
              : 'Déplacez la carte, zoomez, puis cliquez au bon endroit.'}
            {precision !== null && ` Précision de votre appareil : environ ${precision} m.`}
          </p>
          <div>
            <button
              type="button"
              className="bouton bouton-secondaire"
              disabled={enCours}
              onClick={maPosition}
            >
              Utiliser ma position
            </button>
            <button type="button" className="bouton bouton-secondaire" disabled={enCours} onClick={arreter}>
              Annuler
            </button>
            <button
              type="button"
              className="bouton"
              disabled={enCours || !position}
              onClick={() => void enregistrer()}
            >
              Enregistrer ici
            </button>
          </div>
        </div>
      )}

      <div className="carte-corps">
        <div ref={zone} className="carte-zone" role="region" aria-label="Carte" />
        <aside className="carte-panneau">
          {!donnees && !message && <p className="etat">Chargement…</p>}

          {resultats && (
            <div>
              <h2>{resultats.length === 0 ? 'Aucun bien trouvé' : 'Quel bien ?'}</h2>
              <ul className="carte-biens">
                {resultats.map((b) => (
                  <li key={b.id}>
                    <button type="button" onClick={() => choisirBien(b.id, b.localisation?.id, lieux)}>
                      <strong>{b.libelle}</strong>
                      <small>
                        {b.codeBien} · {b.localisation?.libelle ?? 'Sans lieu'}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!resultats && bienChoisi && biensParId.get(bienChoisi) && (
            <p className="carte-position-bien" role="status">
              <Trait nom="map-pin" /> <strong>{biensParId.get(bienChoisi)!.libelle}</strong> : position
              relevée à l’inventaire le {dateCourte(biensParId.get(bienChoisi)!.releveLe)}
              {biensParId.get(bienChoisi)!.precisionMetres != null &&
                ` (± ${Math.round(biensParId.get(bienChoisi)!.precisionMetres!)} m)`}
              .
            </p>
          )}
          {!resultats &&
            point?.lieux.map((l) => (
              <div key={l.id}>
                <div className="carte-titre">
                  <h2>{l.libelle}</h2>
                  {!placement && boutonPlacer(l, 'Changer la position')}
                </div>
                <p className="etat">
                  {biens(l.nbBiens)}
                  {l.positionDe && ` · position de « ${l.positionDe} »`}
                </p>
                {listeBiens(l)}
              </div>
            ))}

          {!resultats && choisiSansPosition && (
            <div>
              <div className="carte-titre">
                <h2>{choisiSansPosition.libelle}</h2>
                {!placement && boutonPlacer(choisiSansPosition, 'Placer')}
              </div>
              <p className="etat">Ce lieu n’est pas encore placé sur la carte.</p>
              {listeBiens(choisiSansPosition)}
            </div>
          )}

          {donnees && points.length === 0 && !choisiSansPosition && !resultats && !placement && (
            <p className="etat">
              {aPlacer.lieux.length + aPlacer.sites.length === 0
                ? 'Aucun lieu enregistré. Ajoutez vos lieux dans Réglages.'
                : 'Aucun lieu n’est encore placé. Placez-les une fois : leurs biens apparaîtront.'}
            </p>
          )}
          {points.length > 0 && !point && !choisiSansPosition && !resultats && (
            <p className="etat">Cliquez sur un point pour voir ses biens.</p>
          )}

          {!placement && !resultats && aPlacer.lieux.length > 0 && (
            <div>
              <h2>À placer ({aPlacer.lieux.length})</h2>
              <ul className="carte-a-placer">
                {aPlacer.lieux.map((l) => (
                  <li key={l.id}>
                    <span>
                      <strong>{l.libelle}</strong>
                      <small>{biens(l.nbBiens)}</small>
                    </span>
                    {boutonPlacer(l, 'Placer')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!placement && !resultats && peutPlacer && sitesUtiles.length > 0 && (
            <details>
              <summary>Placer un site entier</summary>
              <p className="etat">Tous ses lieux sans position propre prendront la sienne.</p>
              <ul className="carte-a-placer">
                {sitesUtiles.map((s) => (
                  <li key={s.id}>
                    <strong>{s.libelle}</strong>
                    {boutonPlacer(s, 'Placer')}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {donnees && donnees.biensSansLieu > 0 && (
            <p className="etat">
              {donnees.biensSansLieu > 1
                ? `${donnees.biensSansLieu} biens n’ont pas de lieu : ils ne sont pas sur la carte.`
                : 'Un bien n’a pas de lieu : il n’est pas sur la carte.'}
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
