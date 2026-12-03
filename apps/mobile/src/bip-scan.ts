/** Bip court type douchette — Web Audio, sans fichier son. */

let ctx: AudioContext | null = null;

function contexte(): AudioContext | null {
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx || ctx.state === 'closed') {
    ctx = new AC();
  }
  return ctx;
}

function jouerTone(freq: number, dureeMs: number, volume = 0.22): void {
  const audio = contexte();
  if (!audio) return;
  void audio.resume().catch(() => undefined);

  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  gain.gain.value = volume;
  osc.connect(gain);
  gain.connect(audio.destination);

  const t0 = audio.currentTime;
  const t1 = t0 + dureeMs / 1000;
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t1);
  osc.start(t0);
  osc.stop(t1 + 0.02);
}

/** Lecture acceptée (présent / hors fichier). */
export function bipScanOk(): void {
  try {
    jouerTone(1200, 90, 0.2);
  } catch {
    /* silencieux si AudioContext bloqué */
  }
}

/** Doublon / déjà compté. */
export function bipScanDoublon(): void {
  try {
    jouerTone(480, 140, 0.18);
  } catch {
    /* silencieux */
  }
}
