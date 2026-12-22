export type InviteInstallation = {
  disponible: boolean;
  installer: () => Promise<boolean>;
};

type AvantInstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let evenementInstallation: AvantInstallEvent | null = null;
const auditeurs: Array<() => void> = [];

function notifier() {
  for (const fn of auditeurs) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    evenementInstallation = event as AvantInstallEvent;
    notifier();
  });
  window.addEventListener('appinstalled', () => {
    evenementInstallation = null;
    notifier();
  });
}

export function estModeStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const media = window.matchMedia('(display-mode: standalone)').matches;
  const ios =
    'standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return media || ios;
}

export function surInstallationDisponible(cb: () => void): () => void {
  auditeurs.push(cb);
  return () => {
    const i = auditeurs.indexOf(cb);
    if (i >= 0) auditeurs.splice(i, 1);
  };
}

export function obtenirInviteInstallation(): InviteInstallation {
  return {
    disponible: Boolean(evenementInstallation) && !estModeStandalone(),
    installer: async () => {
      if (!evenementInstallation) return false;
      const ev = evenementInstallation;
      evenementInstallation = null;
      await ev.prompt();
      const choix = await ev.userChoice;
      notifier();
      return choix.outcome === 'accepted';
    },
  };
}
