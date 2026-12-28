import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type TypeFlash = 'succes' | 'erreur' | 'info';

type EntreeFlash = {
  id: string;
  message: string;
  type: TypeFlash;
};

type ContexteFlash = {
  signaler: (message: string, type?: TypeFlash) => void;
};

const FlashCtx = createContext<ContexteFlash | null>(null);

const DUREE_MS = 3000;
/** Une erreur explique quoi corriger : le temps de la lire. */
const DUREE_ERREUR_MS = 8000;

function infererType(message: string): TypeFlash {
  const m = message.toLowerCase();
  // « ✓ » en tête : réussite, même si le texte parle de biens manquants ou refusés.
  if (m.startsWith('✓')) return 'succes';
  if (
    /refus|impossible|erreur|interdit|échec|echec|invalide|obligatoire|conflit|manquant|échoué|echoue|déjà utilisé|déjà pris|déjà un compte|existe déjà|plafond|pas pu|doit être|doit la|bloqué|introuvable|indisponible|n’est plus|choisissez|pas encore|ne sont pas|n’est pas|avant d’|d’abord|limite de votre offre|absente?|permission|accès refusé|non autorisé/.test(
      m,
    )
  ) {
    return 'erreur';
  }
  if (/attente|soumis|en cours|info/.test(m)) return 'info';
  return 'succes';
}

/** Provider global des toasts / modales flash (3 s). */
export function FlashProvider({ children }: { children: ReactNode }) {
  const [file, setFile] = useState<EntreeFlash[]>([]);
  const compteur = useRef(0);

  const signaler = useCallback((message: string, type?: TypeFlash) => {
    const texte = message.trim();
    if (!texte) return;
    compteur.current += 1;
    const id = `flash-${compteur.current}-${Date.now()}`;
    setFile((prev) => [...prev.slice(-4), { id, message: texte, type: type ?? infererType(texte) }]);
  }, []);

  const retirer = useCallback((id: string) => {
    setFile((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const valeur = useMemo(() => ({ signaler }), [signaler]);

  return (
    <FlashCtx.Provider value={valeur}>
      {children}
      <div className="flash-pile" aria-live="polite" aria-relevant="additions">
        {file.map((e) => (
          <FlashCarte key={e.id} entree={e} onFin={() => retirer(e.id)} />
        ))}
      </div>
    </FlashCtx.Provider>
  );
}

function FlashCarte({ entree, onFin }: { entree: EntreeFlash; onFin: () => void }) {
  const [sortant, setSortant] = useState(false);
  const titreId = useId();
  const duree = entree.type === 'erreur' ? DUREE_ERREUR_MS : DUREE_MS;

  useEffect(() => {
    const t1 = window.setTimeout(() => setSortant(true), duree - 320);
    const t2 = window.setTimeout(onFin, duree);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [onFin, duree]);

  const titre = entree.type === 'erreur' ? 'Erreur' : entree.type === 'info' ? 'Information' : 'Succès';

  return (
    <div className="flash-backdrop" role="presentation">
      <div
        className={`flash-modal flash-${entree.type}${sortant ? ' flash-sortant' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titreId}
      >
        <div className="flash-icone" aria-hidden>
          {entree.type === 'erreur' ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
          ) : entree.type === 'info' ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          )}
        </div>
        <div className="flash-texte">
          <strong id={titreId}>{titre}</strong>
          <p>{entree.message}</p>
        </div>
        <button type="button" className="flash-fermer" onClick={onFin} aria-label="Fermer">
          ×
        </button>
        <div className="flash-barre" style={{ animationDuration: `${duree}ms` }} />
      </div>
    </div>
  );
}

export function useFlash(): ContexteFlash {
  const ctx = useContext(FlashCtx);
  if (!ctx) throw new Error('useFlash hors FlashProvider');
  return ctx;
}

/** Diffuse un message local (setMessage) vers la modale flash 3 s. */
export function AlerteFlash({ message }: { message: string | null | undefined }) {
  const { signaler } = useFlash();
  const dernier = useRef<string | null>(null);

  useEffect(() => {
    if (!message) {
      dernier.current = null;
      return;
    }
    if (message === dernier.current) return;
    dernier.current = message;
    signaler(message);
  }, [message, signaler]);

  return null;
}
