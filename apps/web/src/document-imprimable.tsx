import { useRef } from 'react';

import { BoutonIcone } from './icones.js';

/** Document HTML produit par l'API (PV, bordereau) : aperçu isolé, sans script, imprimable. */
export type DocumentGenere = {
  typeDocument: string;
  titre: string;
  modele: string;
  empreinte: string;
  signe: boolean;
  html: string;
};

/**
 * Aperçu d'un document généré. L'iframe est isolée (sandbox sans scripts) : le gabarit est
 * contrôlé côté serveur et le document porte en plus une politique de sécurité stricte.
 */
export function ApercuDocument({
  html,
  titre,
  hauteur = 560,
  imprimable = true,
}: {
  html: string;
  titre: string;
  hauteur?: number;
  imprimable?: boolean;
}) {
  const cadre = useRef<HTMLIFrameElement>(null);
  return (
    <div className="apercu-document">
      {imprimable && (
        <div className="apercu-document-actions">
          <BoutonIcone
            action="imprimer"
            avecLibelle
            libelle="Imprimer / PDF"
            onClick={() => cadre.current?.contentWindow?.print()}
          />
        </div>
      )}
      <iframe
        ref={cadre}
        title={titre}
        srcDoc={html}
        sandbox="allow-same-origin allow-modals"
        style={{
          width: '100%',
          height: hauteur,
          border: '1px solid var(--sigp-border-soft)',
          background: '#fff',
        }}
      />
    </div>
  );
}
