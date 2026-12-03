/** Couleur visuelle d’une notification selon son type / contenu. */
export type CouleurNotif = 'action' | 'succes' | 'alerte' | 'info' | 'neutre';

export function couleurNotification(n: {
  type?: string | null;
  titre?: string | null;
  message?: string | null;
}): CouleurNotif {
  const type = (n.type ?? '').toUpperCase();
  const texte = `${n.titre ?? ''} ${n.message ?? ''}`.toLowerCase();

  if (type === 'PIECE_REJETEE' || /refus|rejet|erreur|échec|echoue/.test(texte)) {
    return 'alerte';
  }
  if (
    type === 'TACHE_A_TRAITER' ||
    /à valider|à traiter|à approuver|à qualifier|à signer|soumis|attente/.test(texte)
  ) {
    return 'action';
  }
  if (
    type === 'PIECE_VALIDEE' ||
    type === 'TRAITEMENT_TERMINE' ||
    /validé|clôturé|enregistré|approuvé|terminé/.test(texte)
  ) {
    return 'succes';
  }
  if (/information|rappel|info/.test(texte)) return 'info';
  return 'neutre';
}

export function libelleCouleurNotif(c: CouleurNotif): string {
  switch (c) {
    case 'action':
      return 'À traiter';
    case 'succes':
      return 'Terminé';
    case 'alerte':
      return 'Alerte';
    case 'info':
      return 'Info';
    default:
      return 'Notif';
  }
}
