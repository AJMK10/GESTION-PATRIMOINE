import { describe, expect, it } from 'vitest';

import { controlerGabarit, empreinteContenu, rendreGabarit } from './gabarits.js';
import { CHEMINS_VARIABLES, donneesExemple, GABARITS_STANDARD, TYPES_DOCUMENTS } from './types-documents.js';

describe('gabarits de documents (WKF-04)', () => {
  it('échappe les valeurs et parcourt les sections', () => {
    const html = rendreGabarit('<p>{{a.b}}</p>{{#liste}}<i>{{x}}</i>{{/liste}}{{^vide}}rien{{/vide}}', {
      a: { b: '<script>"&' },
      liste: [{ x: 1 }, { x: 2 }],
      vide: [],
    });
    expect(html).toBe('<p>&lt;script&gt;&quot;&amp;</p><i>1</i><i>2</i>rien');
  });

  it('résout les champs de l’objet de section puis ceux des portées englobantes', () => {
    const html = rendreGabarit(
      '{{#d}}{{nom}} / {{piece.numero}}{{#fonction}} ({{fonction}}){{/fonction}}{{/d}}',
      {
        d: { nom: 'Koné', fonction: null },
        piece: { numero: 'PPC-1' },
      },
    );
    expect(html).toBe('Koné / PPC-1');
  });

  it('refuse le contenu actif et les variables inconnues', () => {
    expect(() => controlerGabarit('<img src=x onerror="alert(1)">', CHEMINS_VARIABLES)).toThrow(/événement/);
    expect(() => controlerGabarit('<a href="javascript:alert(1)">x</a>', CHEMINS_VARIABLES)).toThrow(
      /javascript/,
    );
    expect(() => controlerGabarit('<SCRIPT>1</SCRIPT>', CHEMINS_VARIABLES)).toThrow(/balise active/);
    expect(() => controlerGabarit('{{piece.secret}}', CHEMINS_VARIABLES)).toThrow(/piece\.secret/);
    expect(() => controlerGabarit('{{#biens}}{{code}}', CHEMINS_VARIABLES)).toThrow(/non fermée/);
    expect(() => controlerGabarit('{{/biens}}', CHEMINS_VARIABLES)).toThrow(/sans ouverture/);
  });

  it('les gabarits standard sont valides et leur empreinte est stable', () => {
    for (const type of TYPES_DOCUMENTS) {
      expect(() => controlerGabarit(GABARITS_STANDARD[type], CHEMINS_VARIABLES)).not.toThrow();
      const a = rendreGabarit(GABARITS_STANDARD[type], donneesExemple(type));
      const b = rendreGabarit(GABARITS_STANDARD[type], donneesExemple(type));
      expect(empreinteContenu(a)).toBe(empreinteContenu(b));
      expect(a).toContain('INF-000123');
    }
  });
});
