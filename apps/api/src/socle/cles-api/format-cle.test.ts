import { describe, expect, it } from 'vitest';

import { cleDebit, LIMITES_DEBIT, maxPourRequete } from '../rate-limit.js';
import { droitDeLecture, droitOuvertAuxCles } from './droits-cle.js';
import {
  adresseAutorisee,
  analyserCle,
  empreinteCle,
  estPresentationDeCle,
  genererCle,
  memeEmpreinte,
  normaliserPlage,
} from './format-cle.js';

describe('Format des clés d’accès', () => {
  it('produit une clé reconnaissable, avec son identifiant public et son empreinte', () => {
    const { cle, prefixe, empreinte } = genererCle();
    expect(cle).toMatch(/^sigp_[a-z0-9]{12}_[0-9A-Za-z]{46}$/);
    expect(cle.startsWith(`sigp_${prefixe}_`)).toBe(true);
    expect(analyserCle(cle)).toEqual({ prefixe });
    expect(memeEmpreinte(empreinte, empreinteCle(cle))).toBe(true);
    expect(empreinte).toHaveLength(32);
  });

  it('ne tire jamais deux fois la même clé', () => {
    const cles = new Set(Array.from({ length: 500 }, () => genererCle().cle));
    expect(cles.size).toBe(500);
  });

  it('écarte une clé tronquée, modifiée ou mal recopiée sans consulter la base', () => {
    const { cle } = genererCle();
    const dernier = cle.at(-1)!;
    const modifiee = cle.slice(0, -1) + (dernier === 'a' ? 'b' : 'a');
    const secretModifie = cle.slice(0, 20) + (cle[20] === 'Z' ? 'Y' : 'Z') + cle.slice(21);
    expect(analyserCle(modifiee)).toBeNull();
    expect(analyserCle(secretModifie)).toBeNull();
    expect(analyserCle(cle.slice(0, -2))).toBeNull();
    expect(analyserCle(`${cle} `)).toBeNull();
    expect(analyserCle(cle.toUpperCase())).toBeNull();
    expect(analyserCle('sigp_')).toBeNull();
    expect(analyserCle('')).toBeNull();
  });

  it('compare les empreintes sans se tromper sur la longueur', () => {
    const a = empreinteCle('a');
    expect(memeEmpreinte(a, empreinteCle('b'))).toBe(false);
    expect(memeEmpreinte(a, Buffer.alloc(31))).toBe(false);
  });

  it('distingue une clé d’un jeton de connexion', () => {
    expect(estPresentationDeCle('Bearer sigp_abc')).toBe(true);
    expect(estPresentationDeCle('Bearer eyJhbGciOi')).toBe(false);
    expect(estPresentationDeCle('sigp_abc')).toBe(false);
    expect(estPresentationDeCle(undefined)).toBe(false);
  });
});

describe('Adresses IP autorisées', () => {
  it('ramène une adresse ou une plage à la notation CIDR', () => {
    expect(normaliserPlage('41.207.12.5')).toBe('41.207.12.5/32');
    expect(normaliserPlage(' 41.207.12.0/24 ')).toBe('41.207.12.0/24');
    expect(normaliserPlage('2001:db8::1')).toBe('2001:db8::1/128');
    expect(normaliserPlage('2001:db8::/32')).toBe('2001:db8::/32');
    expect(normaliserPlage('41.207.12.0/33')).toBeNull();
    expect(normaliserPlage('300.1.1.1')).toBeNull();
    expect(normaliserPlage('abidjan')).toBeNull();
    expect(normaliserPlage('10.0.0.0/8/1')).toBeNull();
  });

  it('n’accepte que les adresses de la liste, et tout le monde si la liste est vide', () => {
    const plages = ['41.207.12.0/24', '2001:db8::/32'];
    expect(adresseAutorisee('41.207.12.77', plages)).toBe(true);
    expect(adresseAutorisee('41.207.13.1', plages)).toBe(false);
    expect(adresseAutorisee('2001:db8::5', plages)).toBe(true);
    expect(adresseAutorisee(null, plages)).toBe(false);
    expect(adresseAutorisee('pas-une-ip', plages)).toBe(false);
    expect(adresseAutorisee('8.8.8.8', [])).toBe(true);
  });
});

describe('Droits confiés à une clé', () => {
  it('ouvre la lecture et l’alimentation des données', () => {
    expect(droitOuvertAuxCles('bien:lire')).toBe(true);
    expect(droitOuvertAuxCles('bien:modifier')).toBe(true);
    expect(droitOuvertAuxCles('ecriture:lire')).toBe(true);
    expect(droitOuvertAuxCles('export-comptable:accuser')).toBe(true);
  });

  it('garde humaines les décisions, l’administration et la gestion des clés', () => {
    for (const droit of [
      'piece-entree:valider',
      'pv-reforme:approuver',
      'piece-mouvement:signer',
      'periode:cloturer',
      'utilisateur:creer',
      'attribution:creer',
      'profil:administrer',
      'audit:lire',
      'donnees-personnelles:gerer',
      'export-reversibilite:creer',
      'cle-api:gerer',
      'parametre-technique:modifier',
      'authentifie',
      '',
    ]) {
      expect(droitOuvertAuxCles(droit), droit).toBe(false);
    }
  });

  it('reconnaît les droits de simple consultation', () => {
    expect(droitDeLecture('bien:lire')).toBe(true);
    expect(droitDeLecture('bien:exporter')).toBe(true);
    expect(droitDeLecture('bien:modifier')).toBe(false);
  });
});

describe('Limite d’appels des clés', () => {
  it('compte chaque clé à part, avec sa propre limite', () => {
    const { cle, prefixe } = genererCle();
    const requete = {
      url: '/api/v1/biens',
      ip: '1.2.3.4',
      method: 'GET',
      query: {},
      headers: { authorization: `Bearer ${cle}` },
    };
    expect(cleDebit(requete)).toBe(`cle-api:${prefixe}`);
    expect(maxPourRequete(requete)).toBe(LIMITES_DEBIT.cleApiParMinute);
    // Clé mal formée : compteur de l'adresse IP, comme un inconnu.
    expect(cleDebit({ ...requete, headers: { authorization: 'Bearer sigp_faux' } })).toBe('ip:1.2.3.4');
  });
});
