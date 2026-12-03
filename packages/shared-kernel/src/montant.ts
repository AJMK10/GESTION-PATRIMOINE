import { Decimal } from 'decimal.js';

import { ErreurMetier } from './erreurs.js';

/** Décimales de tenue par devise (Q-03) ; une devise absente doit être déclarée avant usage. */
const DECIMALES: Readonly<Record<string, number>> = { XOF: 0, XAF: 0, EUR: 2, USD: 2 };

export type ModeArrondi = 'DEMI_SUPERIEUR';

const MODES: Readonly<Record<ModeArrondi, Decimal.Rounding>> = {
  // ROUND_HALF_UP de decimal.js s'éloigne de zéro : symétrique pour les montants négatifs (D-17)
  DEMI_SUPERIEUR: Decimal.ROUND_HALF_UP,
};

const FORMAT_API = /^-?\d{1,16}(\.\d{1,2})?$/;

/**
 * Montant exact en devise (ADR-010) : jamais de nombre flottant. Les montants circulent dans
 * l'API sous forme de chaînes décimales et sont stockés en NUMERIC(18,2).
 */
export class Montant {
  private constructor(
    private readonly valeur: Decimal,
    readonly devise: string,
  ) {}

  static deChaine(valeur: string, devise: string): Montant {
    if (!FORMAT_API.test(valeur)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Montant mal formé : « ${valeur} » (chaîne décimale attendue).`,
      );
    }
    return new Montant(new Decimal(valeur), Montant.verifierDevise(devise));
  }

  static zero(devise: string): Montant {
    return new Montant(new Decimal(0), Montant.verifierDevise(devise));
  }

  static decimalesDe(devise: string): number {
    return DECIMALES[Montant.verifierDevise(devise)] as number;
  }

  private static verifierDevise(devise: string): string {
    if (!(devise in DECIMALES)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Devise non déclarée : ${devise}.`);
    }
    return devise;
  }

  plus(autre: Montant): Montant {
    this.verifierMemeDevise(autre);
    return new Montant(this.valeur.plus(autre.valeur), this.devise);
  }

  moins(autre: Montant): Montant {
    this.verifierMemeDevise(autre);
    return new Montant(this.valeur.minus(autre.valeur), this.devise);
  }

  /** Produit par un facteur exact (prorata, coefficient), sans arrondi. */
  fois(facteur: Decimal.Value): Montant {
    return new Montant(this.valeur.times(facteur), this.devise);
  }

  /** Quotient exact, sans arrondi. */
  divisePar(diviseur: Decimal.Value): Montant {
    return new Montant(this.valeur.dividedBy(diviseur), this.devise);
  }

  arrondi(mode: ModeArrondi = 'DEMI_SUPERIEUR'): Montant {
    return new Montant(
      this.valeur.toDecimalPlaces(Montant.decimalesDe(this.devise), MODES[mode]),
      this.devise,
    );
  }

  estNegatif(): boolean {
    return this.valeur.isNegative() && !this.valeur.isZero();
  }

  estZero(): boolean {
    return this.valeur.isZero();
  }

  comparer(autre: Montant): -1 | 0 | 1 {
    this.verifierMemeDevise(autre);
    return this.valeur.comparedTo(autre.valeur) as -1 | 0 | 1;
  }

  egal(autre: Montant): boolean {
    return this.devise === autre.devise && this.valeur.equals(autre.valeur);
  }

  /** Chaîne décimale de l'API, au nombre de décimales de la devise. */
  versChaine(): string {
    return this.valeur.toFixed(Montant.decimalesDe(this.devise), Decimal.ROUND_HALF_UP);
  }

  toJSON(): string {
    return this.versChaine();
  }

  private verifierMemeDevise(autre: Montant): void {
    if (autre.devise !== this.devise) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Opération entre devises différentes : ${this.devise} et ${autre.devise}.`,
      );
    }
  }
}
